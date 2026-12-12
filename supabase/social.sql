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
alter table daymark_social.friends add column if not exists sender_share_tasks boolean;
alter table daymark_social.friends add column if not exists sender_share_progress boolean;
alter table daymark_social.friends add column if not exists recipient_share_tasks boolean;
alter table daymark_social.friends add column if not exists recipient_share_progress boolean;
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
  local_day date := coalesce((arg->>'day')::date,current_date);
  task_rows jsonb;
  backup_revision integer;
  avatar_value text;
  publish_tasks boolean;
  publish_progress boolean;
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

  if op in ('profile','state','progress') then
    select p.share_tasks or coalesce(bool_or(case when f.sender=me then f.sender_share_tasks else f.recipient_share_tasks end),false),
           p.share_progress or coalesce(bool_or(case when f.sender=me then f.sender_share_progress else f.recipient_share_progress end),false)
    into publish_tasks,publish_progress
    from daymark_social.profiles p left join daymark_social.friends f on f.accepted and me in (f.sender,f.recipient)
    where p.id=me group by p.id;
  end if;

  if op in ('profile','state') then
    select username into handle from daymark_social.profiles where id=me;
    return jsonb_build_object(
      'username',handle,
      'avatar',case when not compact then (select avatar from daymark_social.profiles where id=me) end,
      'privacy',(select jsonb_build_object('progress',p.share_progress,'tasks',p.share_tasks) from daymark_social.profiles p where id=me),
      'publish',jsonb_build_object('tasks',publish_tasks,'progress',publish_progress),
      'friends',coalesce((
        select jsonb_agg(jsonb_build_object('username',p.username,'id',p.id,'avatar',case when f.accepted then p.avatar end,'accepted',f.accepted,'incoming',f.recipient=me,
          'sharing',case when f.accepted then jsonb_build_object('tasks',(case when f.sender=me then f.sender_share_tasks else f.recipient_share_tasks end),'progress',(case when f.sender=me then f.sender_share_progress else f.recipient_share_progress end)) end,
          'progress',case when f.accepted and coalesce((case when f.sender=me then f.recipient_share_progress else f.sender_share_progress end),p.share_progress) and p.shared_date=local_day then p.shared_pct end,
          'tasks',case when f.accepted and coalesce((case when f.sender=me then f.recipient_share_tasks else f.sender_share_tasks end),p.share_tasks) and p.shared_date=local_day then p.shared_tasks end) order by p.username)
        from daymark_social.friends f join daymark_social.profiles p on p.id=case when f.sender=me then f.recipient else f.sender end
        where not compact and me in (f.sender,f.recipient)
      ),'[]'::jsonb),
      'challenges','[]'::jsonb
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
      share_tasks=coalesce((arg->>'tasks')::boolean,false)
    where id=me;
  elsif op='friend_privacy' then
    target:=(arg->>'id')::uuid;
    if (arg ? 'tasks' and jsonb_typeof(arg->'tasks') not in ('boolean','null'))
      or (arg ? 'progress' and jsonb_typeof(arg->'progress') not in ('boolean','null')) then
      raise exception 'Invalid sharing preference.';
    end if;
    update daymark_social.friends set
      sender_share_tasks=case when sender=me and arg ? 'tasks' then (arg->>'tasks')::boolean else sender_share_tasks end,
      sender_share_progress=case when sender=me and arg ? 'progress' then (arg->>'progress')::boolean else sender_share_progress end,
      recipient_share_tasks=case when recipient=me and arg ? 'tasks' then (arg->>'tasks')::boolean else recipient_share_tasks end,
      recipient_share_progress=case when recipient=me and arg ? 'progress' then (arg->>'progress')::boolean else recipient_share_progress end
    where accepted and ((sender=me and recipient=target) or (recipient=me and sender=target));
    if not found then raise exception 'This person is no longer an accepted friend.'; end if;
  elsif op='progress' then
    task_rows:=arg->'tasks';
    if task_rows is not null and (jsonb_typeof(task_rows)<>'array' or jsonb_array_length(task_rows)>100 or octet_length(task_rows::text)>50000)
      then raise exception 'Invalid task list.'; end if;
    if exists (
      select 1 from jsonb_array_elements(coalesce(task_rows,'[]')) task
      where jsonb_typeof(task) is distinct from 'object'
         or jsonb_typeof(task->'title') is distinct from 'string' or char_length(task->>'title')>140
         or jsonb_typeof(task->'completed') is distinct from 'boolean'
         or (task ? 'status' and coalesce(task->>'status','') not in ('completed','pending','incomplete'))
    ) then raise exception 'Invalid shared task details.'; end if;
    update daymark_social.profiles set shared_date=local_day,
      shared_pct=case when publish_progress then (arg->>'pct')::integer end,
      shared_tasks=case when publish_tasks then task_rows end
    where id=me and (publish_progress or publish_tasks)
      and (shared_date,shared_pct,shared_tasks) is distinct from
          (local_day,case when publish_progress then (arg->>'pct')::integer end,
                     case when publish_tasks then task_rows end);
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
  elsif op in ('create','invite','join','leave','score','share_challenge_tasks') then
    raise exception 'Daymark challenges have been retired.';
  else
    raise exception 'Unknown Daymark operation.';
  end if;
  return 'null'::jsonb;
end;
$$;
revoke all on function public.daymark_social(text,jsonb) from public, anon, authenticated;
grant execute on function public.daymark_social(text,jsonb) to authenticated;
commit;
