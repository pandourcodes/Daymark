begin;
create schema if not exists daymark_social;
revoke all on schema daymark_social from public, anon, authenticated;

create table if not exists daymark_social.profiles (
  id uuid primary key references auth.users on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,24}$')
);
create table if not exists daymark_social.friends (
  sender uuid references daymark_social.profiles on delete cascade,
  recipient uuid references daymark_social.profiles on delete cascade,
  accepted boolean not null default false,
  primary key (sender, recipient),
  check (sender <> recipient)
);
create unique index if not exists daymark_friend_pair on daymark_social.friends
  (least(sender, recipient), greatest(sender, recipient));
create table if not exists daymark_social.challenges (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references daymark_social.profiles on delete cascade,
  title text not null check (char_length(title) between 1 and 60),
  starts_on date not null default current_date
);
create table if not exists daymark_social.members (
  challenge uuid references daymark_social.challenges on delete cascade,
  player uuid references daymark_social.profiles on delete cascade,
  accepted boolean not null default false,
  score integer not null default 0 check (score between 0 and 7),
  primary key (challenge, player)
);
alter table daymark_social.profiles add column if not exists avatar text;
alter table daymark_social.profiles add column if not exists renamed_at timestamptz;
alter table daymark_social.profiles add column if not exists share_progress boolean not null default false;
alter table daymark_social.profiles add column if not exists share_tasks boolean not null default false;
alter table daymark_social.profiles add column if not exists shared_date date;
alter table daymark_social.profiles add column if not exists shared_pct integer check (shared_pct between 0 and 100);
alter table daymark_social.profiles add column if not exists shared_tasks jsonb;
alter table daymark_social.members add column if not exists share_task_details boolean not null default false;
alter table daymark_social.challenges add column if not exists duration integer not null default 7 check (duration between 1 and 90);
alter table daymark_social.challenges add column if not exists percent_scoring boolean not null default false;
create table if not exists daymark_social.challenge_progress (
  challenge uuid not null,
  player uuid not null,
  day date not null,
  pct integer check (pct between 0 and 100),
  primary key(challenge,player,day),
  foreign key(challenge,player) references daymark_social.members(challenge,player) on delete cascade
);
alter table daymark_social.challenge_progress add column if not exists tasks jsonb;
create table if not exists daymark_social.workspaces (
  owner uuid primary key references auth.users on delete cascade,
  revision integer not null default 1,
  content jsonb not null
);
alter table daymark_social.workspaces enable row level security;
alter table daymark_social.challenge_progress enable row level security;
alter table daymark_social.profiles enable row level security;
alter table daymark_social.friends enable row level security;
alter table daymark_social.challenges enable row level security;
alter table daymark_social.members enable row level security;
revoke all on all tables in schema daymark_social from public, anon, authenticated;

create or replace function public.daymark_social(op text, arg jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  handle text := lower(trim(coalesce(arg->>'username','')));
  target uuid;
  contest uuid;
  title_value text;
  local_day date := coalesce((arg->>'day')::date,current_date);
  duration_value integer;
  task_rows jsonb;
  progress_rows jsonb;
  backup_revision integer;
  avatar_value text;
  next_owner uuid;
  compact boolean := coalesce((arg->>'compact')::boolean,false);
begin
  if me is null then raise exception 'Sign in to continue.'; end if;
  if abs(local_day-current_date)>1 then raise exception 'Check the date on this device.'; end if;

  if op in ('backup_read','backup_head','backup_write') then
    if coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then
      raise exception 'Sign in with an account to back up tasks.';
    end if;
    if op='backup_head' then
      return coalesce((select to_jsonb(revision) from daymark_social.workspaces where owner=me),'null'::jsonb);
    end if;
    if op='backup_read' then
      return coalesce((select jsonb_build_object('revision',revision,'data',content)
        from daymark_social.workspaces where owner=me),'null'::jsonb);
    end if;
    backup_revision:=(arg->>'revision')::integer;
    if backup_revision is null or jsonb_typeof(arg->'data'->'versions') is distinct from 'array'
      or jsonb_typeof(arg->'data'->'records') is distinct from 'array'
      or octet_length((arg->'data')::text)>7000000 then raise exception 'Invalid workspace backup.'; end if;
    if backup_revision=0 then
      insert into daymark_social.workspaces(owner,content) values(me,arg->'data')
        on conflict do nothing returning revision into backup_revision;
    else
      update daymark_social.workspaces set content=arg->'data',revision=revision+1
        where owner=me and revision=backup_revision returning revision into backup_revision;
    end if;
    if backup_revision is null then raise exception 'Your backup was updated on another device. Refresh and try again.'; end if;
    return to_jsonb(backup_revision);
  end if;

  if op = 'profile' then
    if handle !~ '^[a-z0-9_]{3,24}$' or handle ~ '^guest[0-9a-f]{16}$' then
      raise exception 'Use 3–24 letters, numbers, or underscores.';
    end if;
    begin
      insert into daymark_social.profiles as p (id,username) values (me,handle)
      on conflict (id) do update set username=excluded.username, renamed_at=now()
      where p.username<>excluded.username and (p.renamed_at is null or p.renamed_at<=now()-interval '14 days');
      if not found and exists(select 1 from daymark_social.profiles where id=me and username<>handle) then
        raise exception 'You can change your username once every 14 days.';
      end if;
    exception when unique_violation then raise exception 'That username is taken.';
    end;
  elsif op = 'state' and coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then
    insert into daymark_social.profiles (id,username) values (me,'guest'||left(replace(me::text,'-',''),16))
    on conflict (id) do nothing;
  end if;

  if op in ('profile','state') then
    select username into handle from daymark_social.profiles where id=me;
    return jsonb_build_object(
      'username',handle,
      'avatar',case when not compact then (select avatar from daymark_social.profiles where id=me) end,
      'privacy',(select jsonb_build_object('progress',p.share_progress,'tasks',p.share_tasks) from daymark_social.profiles p where id=me),
      'friends',coalesce((
        select jsonb_agg(jsonb_build_object('username',p.username,'id',p.id,'avatar',case when f.accepted then p.avatar end,'accepted',f.accepted,'incoming',f.recipient=me,
          'progress',coalesce(shared.pct,case when f.accepted and p.share_progress and p.shared_date=local_day then p.shared_pct end),
          'tasks',coalesce(shared.tasks,case when f.accepted and p.share_tasks and p.shared_date=local_day then p.shared_tasks end)) order by p.username)
        from daymark_social.friends f join daymark_social.profiles p on p.id=case when f.sender=me then f.recipient else f.sender end
        left join lateral (
          select d.pct,d.tasks
          from daymark_social.challenge_progress d
          join daymark_social.challenges c on c.id=d.challenge
          join daymark_social.members mine on mine.challenge=c.id and mine.player=me and mine.accepted
          join daymark_social.members peer on peer.challenge=c.id and peer.player=p.id and peer.accepted
          where not compact and f.accepted and d.player=p.id and d.day=local_day
            and local_day between c.starts_on and c.starts_on+c.duration-1
          order by (d.tasks is not null) desc,c.starts_on desc,c.id limit 1
        ) shared on true
        where not compact and me in (f.sender,f.recipient)
      ),'[]'::jsonb),
      'challenges',coalesce((
        select jsonb_agg(jsonb_build_object(
          'id',c.id,'title',c.title,'start',c.starts_on,'duration',c.duration,'percentScoring',c.percent_scoring,'owner',c.owner=me,'accepted',m.accepted,'sharesTasks',m.share_task_details,
          'scores',coalesce((
            select jsonb_agg(jsonb_build_object('username',p.username,'score',r.score,'average',stats.average,'today',stats.today,
              'tasks',case when not compact then stats.tasks end,'avatar',case when not compact then p.avatar end)
              order by case when c.percent_scoring then stats.average else r.score end desc nulls last,p.username)
            from daymark_social.members r join daymark_social.profiles p on p.id=r.player
            left join lateral (
              select round(avg(d.pct))::integer as average, max(d.pct) filter(where d.day=local_day) as today,
                (select detail.tasks from daymark_social.challenge_progress detail
                 where detail.challenge=c.id and detail.player=r.player and detail.day=local_day
                   and local_day between c.starts_on and c.starts_on+c.duration-1) as tasks
              from daymark_social.challenge_progress d where d.challenge=c.id and d.player=r.player
            ) stats on true
            where m.accepted and r.accepted and r.challenge=c.id and (not compact or r.player=me)
          ),'[]'::jsonb)
        ) order by c.starts_on desc,c.id)
        from daymark_social.members m join daymark_social.challenges c on c.id=m.challenge
        where m.player=me and (m.accepted or exists (select 1 from daymark_social.members owner_member
          where owner_member.challenge=c.id and owner_member.player=c.owner and owner_member.accepted))
      ),'[]'::jsonb)
    );
  end if;

  if not exists (select 1 from daymark_social.profiles where id=me) then
    raise exception 'Choose a username first.';
  end if;
  if op='avatar' then
    avatar_value:=arg->>'avatar';
    if avatar_value is not null and (length(avatar_value)>86000 or avatar_value !~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$')
      then raise exception 'Choose a smaller profile photo.'; end if;
    update daymark_social.profiles set avatar=avatar_value where id=me;
  elsif op='privacy' then
    update daymark_social.profiles set share_progress=coalesce((arg->>'progress')::boolean,false),
      share_tasks=coalesce((arg->>'tasks')::boolean,false),
      shared_pct=case when (arg->>'progress')::boolean then shared_pct end,
      shared_tasks=case when (arg->>'tasks')::boolean then shared_tasks end
    where id=me;
  elsif op='progress' then
    task_rows:=arg->'tasks';
    progress_rows:=coalesce(arg->'days','[]');
    if jsonb_typeof(progress_rows)<>'array' or jsonb_array_length(progress_rows)>92 then raise exception 'Invalid progress history.'; end if;
    if task_rows is not null and (jsonb_typeof(task_rows)<>'array' or jsonb_array_length(task_rows)>100 or octet_length(task_rows::text)>50000)
      then raise exception 'Invalid task list.'; end if;
    if arg->'challengeTasks' is not null and (jsonb_typeof(arg->'challengeTasks')<>'array'
      or jsonb_array_length(arg->'challengeTasks')>100 or octet_length((arg->'challengeTasks')::text)>50000)
      then raise exception 'Invalid challenge task details.'; end if;
    if exists (
      select 1 from jsonb_array_elements(coalesce(task_rows,'[]')||coalesce(arg->'challengeTasks','[]')) task
      where jsonb_typeof(task) is distinct from 'object'
         or jsonb_typeof(task->'title') is distinct from 'string' or char_length(task->>'title')>140
         or jsonb_typeof(task->'completed') is distinct from 'boolean'
         or (task ? 'status' and coalesce(task->>'status','') not in ('completed','pending','incomplete'))
    ) then raise exception 'Invalid shared task details.'; end if;
    update daymark_social.profiles set shared_date=local_day,
      shared_pct=case when share_progress then (arg->>'pct')::integer end,
      shared_tasks=case when share_tasks then task_rows end
    where id=me and (share_progress or share_tasks);
    insert into daymark_social.challenge_progress(challenge,player,day,pct,tasks)
      select c.id,me,d.day,d.pct,case when d.day=local_day then arg->'challengeTasks' end from daymark_social.members m
      join daymark_social.challenges c on c.id=m.challenge
      cross join jsonb_to_recordset(progress_rows) as d(day date,pct integer)
      where m.player=me and m.accepted and (c.percent_scoring or d.day=local_day)
        and d.day between c.starts_on and c.starts_on+c.duration-1 and d.day<=local_day
        and current_date<=c.starts_on+c.duration+1
    on conflict (challenge,player,day) do update set pct=excluded.pct,tasks=excluded.tasks;
  elsif op in ('search','request') then
    select id into target from daymark_social.profiles where username=handle and id<>me;
    if op='search' then return case when target is null then 'null'::jsonb else to_jsonb(handle) end; end if;
    if target is null then raise exception 'No user found with that username.'; end if;
    insert into daymark_social.friends(sender,recipient) values(me,target) on conflict do nothing;
  elsif op in ('accept','decline','remove') then
    target := (arg->>'id')::uuid;
    if op='accept' then
      update daymark_social.friends set accepted=true where sender=target and recipient=me;
    elsif op='decline' then
      delete from daymark_social.friends where sender=target and recipient=me and not accepted;
    else
      delete from daymark_social.friends where (sender=me and recipient=target) or (sender=target and recipient=me and accepted);
    end if;
  elsif op='create' then
    title_value := trim(coalesce(arg->>'title',''));
    if char_length(title_value) not between 1 and 60 then raise exception 'Enter a challenge name.'; end if;
    duration_value:=coalesce((arg->>'duration')::integer,7);
    if duration_value not between 1 and 90 then raise exception 'Choose between 1 and 90 days.'; end if;
    insert into daymark_social.challenges(owner,title,starts_on,duration,percent_scoring)
      values(me,title_value,local_day,duration_value,arg ? 'duration') returning id into contest;
    insert into daymark_social.members(challenge,player,accepted,share_task_details)
      values(contest,me,true,coalesce((arg->>'shareChallengeTasks')::boolean,false));
  elsif op in ('invite','join','leave','score','share_challenge_tasks') then
    contest := (arg->>'id')::uuid;
    if op in ('invite','join','leave') then
      perform 1 from daymark_social.challenges where id=contest for update;
    end if;
    if op='invite' then
      target := (arg->>'player')::uuid;
      if not exists(select 1 from daymark_social.challenges where id=contest and owner=me and local_day<starts_on+duration
        and exists (select 1 from daymark_social.members where challenge=contest and player=me and accepted))
        or not exists(select 1 from daymark_social.friends where accepted and least(sender,recipient)=least(me,target) and greatest(sender,recipient)=greatest(me,target))
      then raise exception 'Invite an accepted friend to an active challenge you own.'; end if;
      insert into daymark_social.members(challenge,player) values(contest,target) on conflict do nothing;
    elsif op='share_challenge_tasks' then
      update daymark_social.members m set share_task_details=true from daymark_social.challenges c
        where m.challenge=contest and m.player=me and m.accepted and c.id=m.challenge
          and local_day between c.starts_on and c.starts_on+c.duration-1;
    elsif op='join' then
      update daymark_social.members m set accepted=true,share_task_details=m.share_task_details or coalesce((arg->>'shareChallengeTasks')::boolean,false) from daymark_social.challenges c
      where m.challenge=contest and m.player=me and c.id=m.challenge and local_day<c.starts_on+c.duration
        and exists (select 1 from daymark_social.members owner_member where owner_member.challenge=c.id and owner_member.player=c.owner and owner_member.accepted);
      if not found then raise exception 'This invite has expired.'; end if;
    elsif op='leave' then
      if exists(select 1 from daymark_social.challenges where id=contest and owner=me) then
        select player into next_owner from daymark_social.members
          where challenge=contest and player<>me and accepted order by player limit 1;
        if next_owner is not null then
          update daymark_social.challenges set owner=next_owner where id=contest and owner=me;
        end if;
      end if;
      delete from daymark_social.members where challenge=contest and player=me;
    else
      update daymark_social.members m set score=least((arg->>'score')::integer, current_date-c.starts_on+1, 7)
      from daymark_social.challenges c where m.challenge=contest and m.player=me and m.accepted
        and c.id=m.challenge and not c.percent_scoring and current_date between c.starts_on and c.starts_on+7;
    end if;
  else
    raise exception 'Unknown Daymark operation.';
  end if;
  return 'null'::jsonb;
end;
$$;
revoke all on function public.daymark_social(text,jsonb) from public, anon, authenticated;
grant execute on function public.daymark_social(text,jsonb) to authenticated;
commit;
