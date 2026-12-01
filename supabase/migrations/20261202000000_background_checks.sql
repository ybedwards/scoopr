-- Scooper ID upload and background checks. A scooper can only be approved (and so take
-- jobs) once they have uploaded a driver's license or state ID and their background
-- check has come back clear.
--
-- Checks run through Checkr: the admin site sends the scooper a Checkr invitation, Checkr
-- collects their consent and personal details on its own site, and Checkr's webhook
-- reports the result back. Scoopr never stores Social Security numbers.

create type public.background_check_status as enum (
  'not_started',   -- nothing sent yet
  'invited',       -- Checkr invitation emailed to the scooper
  'in_progress',   -- scooper filled in Checkr's form; report running
  'clear',         -- passed
  'needs_review',  -- Checkr found something; decide in the Checkr dashboard
  'canceled'       -- invitation expired or report canceled; send a new one
);

alter table public.scooper_applications
  add column id_document_path text,
  add column id_uploaded_at timestamptz,
  add column background_check_status public.background_check_status not null default 'not_started',
  -- 'checkr', or 'manual' when an admin records a check done outside Checkr.
  add column background_check_source text check (background_check_source in ('checkr', 'manual')),
  add column background_check_updated_at timestamptz,
  add column checkr_candidate_id text unique,
  add column checkr_invitation_url text,
  add column checkr_report_id text;

-- Replaces the phase 1 guard. Scoopers still can't review themselves, and now also can't
-- touch their background check. Nobody can approve a scooper without an ID and a clear check.
create or replace function public.guard_application_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  trusted boolean := auth.uid() is null or public.is_admin();
begin
  if not trusted then
    if tg_op = 'INSERT' then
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
    end if;
    -- A scooper's ID must be in their own folder of the scooper-ids bucket.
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
  if tg_op = 'UPDATE' and new.background_check_status is distinct from old.background_check_status then
    new.background_check_updated_at := now();
    -- A check that stops being clear pauses an approved scooper.
    if new.status = 'approved' and new.background_check_status <> 'clear' then
      new.status := 'deactivated';
      new.review_note := coalesce(new.review_note, 'Paused: background check needs attention');
    end if;
  end if;

  if new.status = 'approved' and (tg_op = 'INSERT' or old.status is distinct from 'approved') then
    if new.id_document_path is null then
      raise exception 'Approve only after the scooper uploads their ID';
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

-- The admin view gains the new columns (select a.* is fixed when a view is created).
drop view public.scooper_applications_admin;
create view public.scooper_applications_admin
with (security_invoker = true) as
  select a.*, p.full_name, p.email, p.phone
  from public.scooper_applications a
  join public.profiles p on p.id = a.scooper_id;

-- ID photos -----------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('scooper-ids', 'scooper-ids', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;

-- Files live at <scooper id>/<file>. Only that scooper and admins can see them.
create policy "scoopers upload own id" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'scooper-ids' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "scoopers and admins view ids" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'scooper-ids'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );
