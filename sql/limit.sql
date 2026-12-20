-- @socialize/team-kit/limit: the count behind every door that may be tried
-- only so often (a password, a two-step code, a reset mail, a public form).
--
-- Paste into the app's own Supabase (SQL editor or a migration). Safe to run
-- again: it makes only what is missing and replaces the functions with the
-- same bodies. Most of the house apps already hold the table and
-- take_attempt; refund_attempt is new in v3.2.0.
--
-- A try is judged and counted in one call under a lock on its bucket, so a
-- burst of parallel tries queues and each sees the ones before it. The count
-- lives in the database because each serverless request may be a different
-- machine. Only the secret key reads, writes or calls any of it.

create table if not exists public.auth_attempts (
  bucket text not null,
  at     timestamptz not null default now()
);
create index if not exists auth_attempts_bucket on public.auth_attempts (bucket, at desc);

alter table public.auth_attempts enable row level security;
revoke all on table public.auth_attempts from anon, authenticated;

-- Returns the seconds to wait; 0 means go ahead, counted. After p_after[i]
-- tries in the window, wait p_wait_seconds[i] from the newest. A refused try
-- is not written, so waiting out the wait works.
create or replace function public.take_attempt(
  p_bucket text,
  p_window_minutes integer,
  p_after integer[],
  p_wait_seconds integer[]
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  prior integer;
  newest timestamptz;
  step integer;
  wait integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('auth_attempts:' || p_bucket));

  select count(*), max(at) into prior, newest
    from public.auth_attempts
   where bucket = p_bucket
     and at >= now() - make_interval(mins => p_window_minutes);

  -- The heaviest step the count has reached decides the wait.
  for step in reverse coalesce(array_upper(p_after, 1), 0) .. 1 loop
    if prior >= p_after[step] then
      wait := ceil(extract(epoch from (newest + make_interval(secs => p_wait_seconds[step]) - now())))::integer;
      exit;
    end if;
  end loop;

  if wait > 0 then
    return wait;
  end if;

  insert into public.auth_attempts (bucket) values (p_bucket);
  return 0;
end;
$$;

revoke all on function public.take_attempt(text, integer, integer[], integer[]) from public, anon, authenticated;
grant execute on function public.take_attempt(text, integer, integer[], integer[]) to service_role;

-- Gives back the bucket's newest try, under the same lock: a sign-in that
-- passed costs its address nothing, while the failures around it keep
-- counting.
create or replace function public.refund_attempt(p_bucket text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtext('auth_attempts:' || p_bucket));

  delete from public.auth_attempts
   where ctid = (
     select ctid
       from public.auth_attempts
      where bucket = p_bucket
      order by at desc
      limit 1
   );
end;
$$;

revoke all on function public.refund_attempt(text) from public, anon, authenticated;
grant execute on function public.refund_attempt(text) to service_role;

notify pgrst, 'reload schema';
