-- Phase 2: customers book service, approved scoopers take jobs, scoopers complete
-- visits with a photo. Payments come in phase 3, so nothing here charges anyone.
--
-- Every change to bookings and visits goes through the functions below rather than
-- direct table writes, so prices, job claiming and visit status can't be forged.

create type public.service_frequency as enum ('twice_weekly', 'weekly', 'biweekly', 'one_time');
-- open = waiting for a scooper, active = a scooper has it, completed = one-time visit done.
create type public.plan_status as enum ('open', 'active', 'cancelled', 'completed');
create type public.visit_status as enum ('scheduled', 'completed', 'skipped', 'cancelled');

-- Prices --------------------------------------------------------------------

-- Same formula as quote() in packages/shared/src/pricing.ts, read from the admin's pricing.
create or replace function public.quote_visit_cents(
  p_dogs integer,
  p_yard public.yard_size,
  p_frequency public.service_frequency,
  out per_visit_cents integer,
  out scooper_payout_cents integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r public.pricing_rules;
  yard numeric;
  raw numeric;
begin
  select * into r from public.pricing_rules where id = 1;
  yard := case p_yard
    when 'small' then r.yard_small
    when 'medium' then r.yard_medium
    else r.yard_large
  end;
  if p_frequency = 'one_time' then
    raw := (r.one_time_base_cents + (p_dogs - 1) * r.extra_dog_cents) * yard;
  else
    raw := (r.base_visit_cents + (p_dogs - 1) * r.extra_dog_cents) * yard * case p_frequency
      when 'twice_weekly' then r.freq_twice_weekly
      when 'weekly' then r.freq_weekly
      else r.freq_biweekly
    end;
  end if;
  per_visit_cents := (round(raw / 50) * 50)::integer;
  scooper_payout_cents := per_visit_cents - round(per_visit_cents * r.commission_rate)::integer;
end;
$$;

-- Bookings ------------------------------------------------------------------

create table public.service_plans (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  frequency public.service_frequency not null,
  -- 0 = Sunday ... 6 = Saturday. Twice weekly also visits 3 days later.
  preferred_day smallint not null check (preferred_day between 0 and 6),
  -- First visit date; always falls on preferred_day.
  start_date date not null,
  -- Price is locked when the customer books.
  per_visit_cents integer not null check (per_visit_cents > 0),
  scooper_payout_cents integer not null check (scooper_payout_cents >= 0),
  scooper_id uuid references public.profiles (id) on delete set null,
  status public.plan_status not null default 'open',
  customer_note text,
  claimed_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now()
);

create index service_plans_customer_id_idx on public.service_plans (customer_id);
create index service_plans_scooper_id_idx on public.service_plans (scooper_id);
create index service_plans_status_idx on public.service_plans (status);
-- One live booking per yard.
create unique index service_plans_one_live_per_property
  on public.service_plans (property_id)
  where status in ('open', 'active');

alter table public.service_plans enable row level security;

create policy "plan members read plans" on public.service_plans
  for select using (customer_id = auth.uid() or scooper_id = auth.uid() or public.is_admin());

-- Visits --------------------------------------------------------------------

create table public.visits (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.service_plans (id) on delete cascade,
  scheduled_date date not null,
  status public.visit_status not null default 'scheduled',
  completed_at timestamptz,
  completed_by uuid references public.profiles (id) on delete set null,
  scooper_note text,
  -- Path inside the visit-photos storage bucket: <plan id>/<file>.
  photo_path text,
  created_at timestamptz not null default now(),
  unique (plan_id, scheduled_date)
);

create index visits_scheduled_date_idx on public.visits (scheduled_date);

alter table public.visits enable row level security;

create policy "plan members read visits" on public.visits
  for select using (
    public.is_admin()
    or exists (
      select 1 from public.service_plans sp
      where sp.id = visits.plan_id
        and (sp.customer_id = auth.uid() or sp.scooper_id = auth.uid())
    )
  );

-- Who can see whom ----------------------------------------------------------

-- A customer and their scooper can see each other's name and phone.
create policy "plan members read each other" on public.profiles
  for select using (
    exists (
      select 1 from public.service_plans sp
      where sp.status in ('open', 'active', 'completed')
        and (
          (sp.customer_id = auth.uid() and sp.scooper_id = profiles.id)
          or (sp.scooper_id = auth.uid() and sp.customer_id = profiles.id)
        )
    )
  );

-- A scooper sees the address and gate notes only once they have the job.
create policy "scoopers read assigned properties" on public.properties
  for select using (
    exists (
      select 1 from public.service_plans sp
      where sp.property_id = properties.id
        and sp.scooper_id = auth.uid()
        and sp.status in ('active', 'completed')
    )
  );

-- Scheduling (internal) -----------------------------------------------------

-- Creates scheduled visits for an active plan from today through p_through.
-- Existing visits on a date (even cancelled or skipped ones) are left alone.
create or replace function public.schedule_visits(p_plan_id uuid, p_through date)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.service_plans;
  d date;
  step integer;
begin
  select * into p from public.service_plans where id = p_plan_id;
  if not found or p.status <> 'active' then
    return;
  end if;

  if p.frequency = 'one_time' then
    insert into public.visits (plan_id, scheduled_date)
    values (p.id, p.start_date)
    on conflict (plan_id, scheduled_date) do nothing;
    return;
  end if;

  step := case p.frequency when 'biweekly' then 14 else 7 end;
  d := p.start_date;
  while d <= p_through loop
    if d >= current_date then
      insert into public.visits (plan_id, scheduled_date)
      values (p.id, d)
      on conflict (plan_id, scheduled_date) do nothing;
    end if;
    if p.frequency = 'twice_weekly' and d + 3 >= current_date and d + 3 <= p_through then
      insert into public.visits (plan_id, scheduled_date)
      values (p.id, d + 3)
      on conflict (plan_id, scheduled_date) do nothing;
    end if;
    d := d + step;
  end loop;
end;
$$;

revoke execute on function public.schedule_visits(uuid, date) from public, anon, authenticated;

-- Customer actions ----------------------------------------------------------

create or replace function public.book_service(
  p_property_id uuid,
  p_frequency public.service_frequency,
  p_preferred_day smallint,
  p_start_date date,
  p_note text default null
)
returns public.service_plans
language plpgsql
security definer
set search_path = public
as $$
declare
  prop public.properties;
  price record;
  first_visit date;
  day smallint;
  result public.service_plans;
begin
  select * into prop from public.properties where id = p_property_id and customer_id = auth.uid();
  if not found then
    raise exception 'Yard not found';
  end if;
  if not exists (select 1 from public.service_zips where zip = prop.zip and active) then
    raise exception 'We don''t serve ZIP code % yet', prop.zip;
  end if;
  if p_start_date is null or p_start_date < current_date + 1 or p_start_date > current_date + 60 then
    raise exception 'Pick a start date between tomorrow and 60 days from now';
  end if;

  if p_frequency = 'one_time' then
    first_visit := p_start_date;
    day := extract(dow from p_start_date)::smallint;
  else
    if p_preferred_day is null or p_preferred_day not between 0 and 6 then
      raise exception 'Pick a day of the week';
    end if;
    day := p_preferred_day;
    -- First date on or after the start date that falls on the chosen day.
    first_visit := p_start_date + ((day - extract(dow from p_start_date)::integer + 7) % 7);
  end if;

  if exists (
    select 1 from public.service_plans
    where property_id = prop.id and status in ('open', 'active')
  ) then
    raise exception 'This yard already has service booked';
  end if;

  select * into price from public.quote_visit_cents(prop.dogs, prop.yard_size, p_frequency);

  insert into public.service_plans (
    customer_id, property_id, frequency, preferred_day, start_date,
    per_visit_cents, scooper_payout_cents, customer_note
  )
  values (
    auth.uid(), prop.id, p_frequency, day, first_visit,
    price.per_visit_cents, price.scooper_payout_cents, nullif(trim(p_note), '')
  )
  returning * into result;
  return result;
end;
$$;

-- Customers cancel their own booking; admins can cancel any.
create or replace function public.cancel_plan(p_plan_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.service_plans
  set status = 'cancelled', cancelled_at = now()
  where id = p_plan_id
    and status in ('open', 'active')
    and (customer_id = auth.uid() or public.is_admin());
  if not found then
    raise exception 'Booking not found or already ended';
  end if;
  update public.visits
  set status = 'cancelled'
  where plan_id = p_plan_id and status = 'scheduled';
end;
$$;

-- Scooper actions -----------------------------------------------------------

-- Open jobs in the signed-in scooper's ZIP codes. Shows the area, not the address.
create or replace function public.open_jobs()
returns table (
  plan_id uuid,
  area text,
  zip text,
  dogs smallint,
  yard_size public.yard_size,
  dog_outside boolean,
  frequency public.service_frequency,
  preferred_day smallint,
  start_date date,
  scooper_payout_cents integer,
  customer_note text,
  fits_my_days boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    sp.id,
    sz.area,
    pr.zip,
    pr.dogs,
    pr.yard_size,
    pr.dog_outside,
    sp.frequency,
    sp.preferred_day,
    sp.start_date,
    sp.scooper_payout_cents,
    sp.customer_note,
    sp.preferred_day = any (a.available_days)
      and (sp.frequency <> 'twice_weekly' or ((sp.preferred_day + 3) % 7)::smallint = any (a.available_days))
  from public.service_plans sp
  join public.properties pr on pr.id = sp.property_id
  join public.service_zips sz on sz.zip = pr.zip
  join public.scooper_applications a on a.scooper_id = auth.uid() and a.status = 'approved'
  where sp.status = 'open'
    and pr.zip = any (a.service_zips)
    and (sp.frequency <> 'one_time' or sp.start_date >= current_date)
  order by 12 desc, sp.start_date, sp.created_at;
$$;

create or replace function public.claim_job(p_plan_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  app public.scooper_applications;
  p public.service_plans;
  plan_zip text;
begin
  select * into app from public.scooper_applications where scooper_id = auth.uid();
  if not found or app.status <> 'approved' then
    raise exception 'Only approved scoopers can take jobs';
  end if;

  select * into p from public.service_plans where id = p_plan_id for update;
  if not found or p.status <> 'open' then
    raise exception 'Someone already took this job';
  end if;
  if p.frequency = 'one_time' and p.start_date < current_date then
    raise exception 'This job''s date has passed';
  end if;

  select zip into plan_zip from public.properties where id = p.property_id;
  if not (plan_zip = any (app.service_zips)) then
    raise exception 'This job is outside your ZIP codes';
  end if;

  update public.service_plans
  set scooper_id = auth.uid(), status = 'active', claimed_at = now()
  where id = p.id;
  perform public.schedule_visits(p.id, current_date + 28);
end;
$$;

-- Tops up the next four weeks of visits for the signed-in user's active bookings.
-- The apps call this when they open, so schedules never run dry.
create or replace function public.refresh_my_schedule()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  plan_id uuid;
begin
  for plan_id in
    select id from public.service_plans
    where status = 'active' and (scooper_id = auth.uid() or customer_id = auth.uid())
  loop
    perform public.schedule_visits(plan_id, current_date + 28);
  end loop;
end;
$$;

create or replace function public.complete_visit(
  p_visit_id uuid,
  p_photo_path text,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.visits;
  p public.service_plans;
begin
  select * into v from public.visits where id = p_visit_id for update;
  if not found then
    raise exception 'Visit not found';
  end if;
  select * into p from public.service_plans where id = v.plan_id;
  if p.scooper_id is distinct from auth.uid() or p.status <> 'active' then
    raise exception 'This visit is not yours';
  end if;
  if v.status <> 'scheduled' then
    raise exception 'This visit is already marked';
  end if;
  if v.scheduled_date > current_date then
    raise exception 'You can mark this visit done on the day';
  end if;
  if p_photo_path is null or p_photo_path not like p.id::text || '/%' then
    raise exception 'Add a photo of the cleaned yard';
  end if;

  update public.visits
  set status = 'completed',
      completed_at = now(),
      completed_by = auth.uid(),
      photo_path = p_photo_path,
      scooper_note = nullif(trim(p_note), '')
  where id = v.id;

  if p.frequency = 'one_time' then
    update public.service_plans set status = 'completed' where id = p.id;
  end if;
end;
$$;

create or replace function public.skip_visit(p_visit_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.visits;
  p public.service_plans;
begin
  if nullif(trim(p_note), '') is null then
    raise exception 'Say why the visit could not be done';
  end if;
  select * into v from public.visits where id = p_visit_id for update;
  if not found then
    raise exception 'Visit not found';
  end if;
  select * into p from public.service_plans where id = v.plan_id;
  if p.scooper_id is distinct from auth.uid() or p.status <> 'active' then
    raise exception 'This visit is not yours';
  end if;
  if v.status <> 'scheduled' then
    raise exception 'This visit is already marked';
  end if;

  update public.visits
  set status = 'skipped', completed_by = auth.uid(), scooper_note = trim(p_note)
  where id = v.id;
end;
$$;

-- Admin actions -------------------------------------------------------------

-- Takes a booking off its scooper and puts it back in open jobs.
create or replace function public.release_plan(p_plan_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can release bookings';
  end if;
  update public.service_plans
  set status = 'open', scooper_id = null, claimed_at = null
  where id = p_plan_id and status = 'active';
  if not found then
    raise exception 'Only active bookings can be released';
  end if;
  delete from public.visits
  where plan_id = p_plan_id and status = 'scheduled';
end;
$$;

-- Read views ----------------------------------------------------------------

-- Each person sees only the rows the table rules above allow.
create or replace view public.plan_details
with (security_invoker = true) as
  select
    sp.*,
    pr.address_line1,
    pr.address_line2,
    pr.city,
    pr.zip,
    pr.dogs,
    pr.yard_size,
    c.full_name as customer_name,
    c.email as customer_email,
    s.full_name as scooper_name,
    s.phone as scooper_phone
  from public.service_plans sp
  left join public.properties pr on pr.id = sp.property_id
  left join public.profiles c on c.id = sp.customer_id
  left join public.profiles s on s.id = sp.scooper_id;

create or replace view public.visit_details
with (security_invoker = true) as
  select
    v.*,
    sp.customer_id,
    sp.scooper_id,
    sp.frequency,
    sp.status as plan_status,
    pr.address_line1,
    pr.address_line2,
    pr.city,
    pr.state,
    pr.zip,
    pr.dogs,
    pr.yard_size,
    pr.gate_notes,
    pr.dog_outside,
    c.full_name as customer_name,
    c.phone as customer_phone,
    s.full_name as scooper_name
  from public.visits v
  join public.service_plans sp on sp.id = v.plan_id
  left join public.properties pr on pr.id = sp.property_id
  left join public.profiles c on c.id = sp.customer_id
  left join public.profiles s on s.id = coalesce(v.completed_by, sp.scooper_id);

-- Visit photos --------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('visit-photos', 'visit-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;

-- Files live at <plan id>/<file>. The plan's scooper uploads; the customer, the
-- scooper and admins can view.
create policy "scoopers upload visit photos" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'visit-photos'
    and exists (
      select 1 from public.service_plans sp
      where sp.id::text = (storage.foldername(name))[1]
        and sp.scooper_id = auth.uid()
        and sp.status = 'active'
    )
  );

create policy "plan members view visit photos" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'visit-photos'
    and (
      public.is_admin()
      or exists (
        select 1 from public.service_plans sp
        where sp.id::text = (storage.foldername(name))[1]
          and (sp.scooper_id = auth.uid() or sp.customer_id = auth.uid())
      )
    )
  );
