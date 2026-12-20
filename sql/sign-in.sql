-- @socialize/team-kit/signin: which devices and countries each account has
-- signed in from, so a sign-in from somewhere new can be told to the team.
--
-- Paste into the app's own Supabase (SQL editor or a migration). Safe to run
-- again. Keeps the device's kind and country, never the address. Only the
-- secret key reads, writes or calls any of it.

create table if not exists public.sign_in_sightings (
  user_id    text not null,
  -- "id:" and a hash of the device's own cookie, or "kind:" and its kind.
  device_key text not null,
  device     text,
  -- Two letters, or '' when the request did not say.
  country    text not null default '',
  first_at   timestamptz not null default now(),
  last_at    timestamptz not null default now(),
  seen       integer not null default 1,
  primary key (user_id, device_key, country)
);

alter table public.sign_in_sightings enable row level security;
revoke all on table public.sign_in_sightings from anon, authenticated;

-- Notes one sign-in and says whether it is the account's first, and whether
-- its device or country is new for an account seen before. Under a lock on
-- the user, so two sign-ins at the same moment cannot both be first. A
-- sign-in with no country never counts as a new country.
create or replace function public.note_sign_in(
  p_user text,
  p_device_key text,
  p_device text,
  p_country text
)
returns table (first_seen boolean, new_device boolean, new_country boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key     text := left(p_device_key, 80);
  v_country text := left(coalesce(upper(nullif(btrim(p_country), '')), ''), 8);
  v_known   boolean;
  v_device  boolean;
  v_place   boolean;
begin
  if p_user is null or btrim(p_user) = '' or v_key is null or v_key = '' then
    raise exception 'note_sign_in needs a user and a device';
  end if;

  perform pg_advisory_xact_lock(hashtext('sign_in_sightings:' || p_user));

  select exists (select 1 from public.sign_in_sightings s where s.user_id = p_user) into v_known;
  select exists (select 1 from public.sign_in_sightings s where s.user_id = p_user and s.device_key = v_key) into v_device;
  select v_country = '' or exists (
    select 1 from public.sign_in_sightings s where s.user_id = p_user and s.country = v_country
  ) into v_place;

  insert into public.sign_in_sightings as s (user_id, device_key, device, country)
  values (p_user, v_key, left(p_device, 120), v_country)
  on conflict (user_id, device_key, country) do update
    set last_at = now(), seen = s.seen + 1, device = excluded.device;

  return query select not v_known, v_known and not v_device, v_known and not v_place;
end;
$$;

revoke all on function public.note_sign_in(text, text, text, text) from public, anon, authenticated;
grant execute on function public.note_sign_in(text, text, text, text) to service_role;

notify pgrst, 'reload schema';
