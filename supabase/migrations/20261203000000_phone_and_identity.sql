-- Verified cell phones and ID verification for scoopers.
--
-- Phone: the app sends a text code through Supabase phone auth (Twilio Verify). When the
-- scooper types the code back, Supabase confirms the number on their login, and the trigger
-- below copies it to their profile. Nobody can type a "verified" phone into a profile.
--
-- ID: Stripe Identity checks the scooper's driver's license or state ID and a live selfie.
-- The admin site starts a Stripe session, and Stripe's webhook reports the result. Scoopr
-- stores only the status and the Stripe session id, never the ID images.
--
-- A scooper needs a verified phone to apply, and an admin can approve them only once their
-- phone is verified, their ID is verified and their background check is clear.

-- Phone ------------------------------------------------------------------------

alter table public.profiles add column phone_verified_at timestamptz;

-- Mark phones already confirmed on a login as verified. Other profile phones stay, but
-- show as unverified until the person confirms them by text.
update public.profiles p
set phone = '+' || u.phone, phone_verified_at = u.phone_confirmed_at
from auth.users u
where u.id = p.id and u.phone is not null and u.phone <> '' and u.phone_confirmed_at is not null;

create or replace function public.sync_verified_phone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles
  set phone = case when new.phone is null or new.phone = '' or new.phone_confirmed_at is null then null
                   else '+' || new.phone end,
      phone_verified_at = case when new.phone is null or new.phone = '' then null else new.phone_confirmed_at end
  where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_phone_changed
  after update of phone, phone_confirmed_at on auth.users
  for each row execute function public.sync_verified_phone();

-- Replaces the phase 1 guard: people still can't make themselves admin, and now can't set
-- their own phone either (only a confirmed text code does that).
create or replace function public.guard_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if new.role is distinct from old.role and not public.is_admin()
     and (new.role = 'admin' or old.role = 'admin') then
    raise exception 'only admins can change admin roles';
  end if;
  if not public.is_admin() then
    new.phone := old.phone;
    new.phone_verified_at := old.phone_verified_at;
  end if;
  return new;
end;
$$;

-- ID verification --------------------------------------------------------------

create type public.identity_status as enum (
  'not_started',  -- scooper hasn't opened the Stripe check yet
  'started',      -- Stripe session created; scooper is scanning their ID
  'processing',   -- Stripe is checking the ID and selfie
  'verified',     -- passed
  'needs_retry',  -- Stripe couldn't verify (blurry photo, mismatch, expired ID); try again
  'canceled'      -- session canceled; start a new one
);

alter table public.scooper_applications
  add column identity_status public.identity_status not null default 'not_started',
  -- 'stripe', or 'manual' when an admin checked the ID in person.
  add column identity_source text check (identity_source in ('stripe', 'manual')),
  add column identity_updated_at timestamptz,
  add column identity_error text,
  add column stripe_verification_session_id text unique;

-- Replaces the background check guard, adding phone and ID rules.
create or replace function public.guard_application_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  trusted boolean := auth.uid() is null or public.is_admin();
  phone_ok boolean;
begin
  if not trusted then
    if tg_op = 'INSERT' then
      select phone_verified_at is not null into phone_ok from public.profiles where id = new.scooper_id;
      if not coalesce(phone_ok, false) then
        raise exception 'Verify your cell phone number first';
      end if;
      new.status := 'pending';
      new.reviewed_at := null;
      new.reviewed_by := null;
      new.review_note := null;
      new.background_check_status := 'not_started';
      new.background_check_source := null;
      new.background_check_updated_at := null;
      new.checkr_candidate_id := null;
      new.checkr_invitation_url := null;
      new.checkr_report_id := null;
      new.identity_status := 'not_started';
      new.identity_source := null;
      new.identity_updated_at := null;
      new.identity_error := null;
      new.stripe_verification_session_id := null;
    else
      new.status := old.status;
      new.reviewed_at := old.reviewed_at;
      new.reviewed_by := old.reviewed_by;
      new.review_note := old.review_note;
      new.background_check_status := old.background_check_status;
      new.background_check_source := old.background_check_source;
      new.background_check_updated_at := old.background_check_updated_at;
      new.checkr_candidate_id := old.checkr_candidate_id;
      new.checkr_invitation_url := old.checkr_invitation_url;
      new.checkr_report_id := old.checkr_report_id;
      new.identity_status := old.identity_status;
      new.identity_source := old.identity_source;
      new.identity_updated_at := old.identity_updated_at;
      new.identity_error := old.identity_error;
      new.stripe_verification_session_id := old.stripe_verification_session_id;
    end if;
    -- An uploaded ID photo (optional now) must be in the scooper's own folder.
    if new.id_document_path is distinct from (case when tg_op = 'INSERT' then null else old.id_document_path end) then
      if new.id_document_path is null or new.id_document_path not like new.scooper_id::text || '/%' then
        raise exception 'Upload your ID again';
      end if;
      new.id_uploaded_at := now();
    elsif tg_op = 'UPDATE' then
      new.id_uploaded_at := old.id_uploaded_at;
    end if;
    return new;
  end if;

  -- Admins and the server from here on.
  if tg_op = 'UPDATE' and new.identity_status is distinct from old.identity_status then
    new.identity_updated_at := now();
  end if;
  if tg_op = 'UPDATE' and new.background_check_status is distinct from old.background_check_status then
    new.background_check_updated_at := now();
    -- A check that stops being clear pauses an approved scooper.
    if new.status = 'approved' and new.background_check_status <> 'clear' then
      new.status := 'deactivated';
      new.review_note := coalesce(new.review_note, 'Paused: background check needs attention');
    end if;
  end if;

  if new.status = 'approved' and (tg_op = 'INSERT' or old.status is distinct from 'approved') then
    select phone_verified_at is not null into phone_ok from public.profiles where id = new.scooper_id;
    if not coalesce(phone_ok, false) then
      raise exception 'Approve only after the scooper verifies their cell phone';
    end if;
    if new.identity_status <> 'verified' then
      raise exception 'Approve only after the scooper''s ID is verified';
    end if;
    if new.background_check_status <> 'clear' then
      raise exception 'Approve only after the background check is clear';
    end if;
  end if;

  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    new.reviewed_at := now();
    new.reviewed_by := auth.uid();
  end if;
  return new;
end;
$$;

-- The admin view gains the new columns and the phone's verified time.
drop view public.scooper_applications_admin;
create view public.scooper_applications_admin
with (security_invoker = true) as
  select a.*, p.full_name, p.email, p.phone, p.phone_verified_at
  from public.scooper_applications a
  join public.profiles p on p.id = a.scooper_id;
