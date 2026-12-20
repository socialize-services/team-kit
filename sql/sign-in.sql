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
  -- 'told': the team knows this device and country.
  -- 'sending': this row's card is on its way, or went out unconfirmed; it is
  -- never sent again. 'owed': its card did not go out, and the next sign-in
  -- from here sends it.
  alert      text not null default 'told' check (alert in ('told', 'sending', 'owed')),
  primary key (user_id, device_key, country)
);

alter table public.sign_in_sightings enable row level security;
revoke all on table public.sign_in_sightings from anon, authenticated;

-- Notes one sign-in and says whether it is the account's first, and whether
-- its device or country is new for an account seen before. New means the
-- team has not been told of it and no card about it is on its way: the
-- sign-in that is told so takes the alert ('sending') and sends the one card.
-- An account's first sign-in takes it too, so a stolen password used before
-- the owner's own first sign-in is still told.
-- Under a lock on the user, so two sign-ins at the same moment cannot both
-- take it. A sign-in with no country never counts as a new country.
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
  -- Told of this device (this country), or told or a card on its way.
  v_device  boolean;
  v_device_held boolean;
  v_place   boolean;
  v_place_held  boolean;
  v_alert   text;
begin
  if p_user is null or btrim(p_user) = '' or v_key is null or v_key = '' then
    raise exception 'note_sign_in needs a user and a device';
  end if;

  perform pg_advisory_xact_lock(hashtext('sign_in_sightings:' || p_user));

  select exists (select 1 from public.sign_in_sightings s where s.user_id = p_user) into v_known;
  select coalesce(bool_or(s.alert = 'told'), false), coalesce(bool_or(s.alert <> 'owed'), false)
    into v_device, v_device_held
    from public.sign_in_sightings s where s.user_id = p_user and s.device_key = v_key;
  select coalesce(bool_or(s.alert = 'told'), false), coalesce(bool_or(s.alert <> 'owed'), false)
    into v_place, v_place_held
    from public.sign_in_sightings s where s.user_id = p_user and s.country = v_country;
  if v_country = '' then
    v_place := true;
    v_place_held := true;
  end if;

  v_alert := case
    when v_device and v_place then 'told'
    when not (v_device_held and v_place_held) then 'sending'
    else 'owed' -- another sign-in's card is on its way
  end;

  -- A row keeps its own card on its way, unless both are now told elsewhere.
  insert into public.sign_in_sightings as s (user_id, device_key, device, country, alert)
  values (p_user, v_key, left(p_device, 120), v_country, v_alert)
  on conflict (user_id, device_key, country) do update
    set last_at = now(), seen = s.seen + 1, device = excluded.device,
        alert = case when s.alert = 'sending' and excluded.alert <> 'told' then 'sending' else excluded.alert end;

  return query select not v_known, v_known and not v_device_held, v_known and not v_place_held;
end;
$$;

revoke all on function public.note_sign_in(text, text, text, text) from public, anon, authenticated;
grant execute on function public.note_sign_in(text, text, text, text) to service_role;

-- The card reached the team. Says whether it found the sighting.
create or replace function public.told_sign_in(
  p_user text,
  p_device_key text,
  p_country text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtext('sign_in_sightings:' || p_user));
  update public.sign_in_sightings s
     set alert = 'told'
   where s.user_id = p_user
     and s.device_key = left(p_device_key, 80)
     and s.country = left(coalesce(upper(nullif(btrim(p_country), '')), ''), 8);
  return found;
end;
$$;

revoke all on function public.told_sign_in(text, text, text) from public, anon, authenticated;
grant execute on function public.told_sign_in(text, text, text) to service_role;

-- The card did not go out: the alert is owed again, so the next sign-in from
-- this device or country sends it. Says whether it found the sighting.
create or replace function public.missed_sign_in(
  p_user text,
  p_device_key text,
  p_country text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtext('sign_in_sightings:' || p_user));
  update public.sign_in_sightings s
     set alert = case when s.alert = 'sending' then 'owed' else s.alert end
   where s.user_id = p_user
     and s.device_key = left(p_device_key, 80)
     and s.country = left(coalesce(upper(nullif(btrim(p_country), '')), ''), 8);
  return found;
end;
$$;

revoke all on function public.missed_sign_in(text, text, text) from public, anon, authenticated;
grant execute on function public.missed_sign_in(text, text, text) to service_role;

notify pgrst, 'reload schema';
