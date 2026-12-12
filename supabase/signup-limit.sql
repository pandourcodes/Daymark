-- Optional Daymark beta capacity. Apply as the project database administrator.
begin;
set local lock_timeout = '5s';

-- Keep the starting count consistent with the triggers, including on reapply.
lock table auth.users in share row exclusive mode;
create schema if not exists daymark_social;
revoke all on schema daymark_social from public, anon, authenticated;

create table if not exists daymark_social.signup_capacity (
  singleton boolean primary key default true check (singleton),
  account_count bigint not null check (account_count >= 0)
);
alter table daymark_social.signup_capacity enable row level security;
revoke all on daymark_social.signup_capacity from public, anon, authenticated;

insert into daymark_social.signup_capacity (singleton, account_count)
select true, count(*) from auth.users
on conflict (singleton) do update set account_count = excluded.account_count;

create or replace function daymark_social.track_auth_capacity()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    -- Updating a single row serializes concurrent signups. A failed signup rolls back its slot.
    update daymark_social.signup_capacity set account_count = account_count + 1
    where singleton and account_count < 500 and pg_database_size(current_database()) < 350000000;
    if not found then
      raise exception using message = 'Daymark online signup limit reached', errcode = 'P0001';
    end if;
  else
    update daymark_social.signup_capacity set account_count = account_count - 1 where singleton;
  end if;
  return null;
end;
$$;
revoke all on function daymark_social.track_auth_capacity() from public, anon, authenticated;

create or replace trigger daymark_auth_capacity after insert or delete on auth.users
for each row execute function daymark_social.track_auth_capacity();

-- The UI can distinguish an exhausted signup limit without exposing user data.
create or replace function public.daymark_signup_open()
returns boolean language sql stable security definer set search_path = '' as $$
  select account_count < 500 and pg_database_size(current_database()) < 350000000 from daymark_social.signup_capacity where singleton;
$$;
revoke all on function public.daymark_signup_open() from public, anon, authenticated;
grant execute on function public.daymark_signup_open() to anon, authenticated;
commit;
