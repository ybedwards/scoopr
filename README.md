# Scoopr

An Uber-style marketplace for pet waste removal, launching in Philadelphia and its suburbs.
Customers book yard cleanups; independent scoopers sign up, get approved, and take the jobs.

| Folder | What it is |
| --- | --- |
| `apps/mobile` | Customer and scooper app for iPhone, Android and web (Expo / React Native) |
| `apps/admin` | Admin website for approving scoopers, setting prices and service area (Next.js) |
| `packages/shared` | Pricing rules, launch ZIP codes and database types used by both apps |
| `supabase` | Database schema, security rules and starter data |

## What works today

Phase 1:

- Create an account with email and password, choosing "get my yard cleaned" or "work as a scooper".
- Customers add their yard (address, dogs, yard size, gate notes) and see live prices for
  twice weekly, weekly, every 2 weeks and one-time service. Addresses outside open ZIP codes are refused.
- Scoopers apply with their days, visits per day, tools, transport and ZIP codes, and see their status.
- Admins approve, reject or deactivate scoopers, edit every price and the commission, and open or
  close ZIP codes.

Phase 2:

- Customers book service: pick how often, the day, and an optional note. The price is locked when
  they book, using the admin's pricing at that moment.
- Approved scoopers see open jobs in their ZIP codes (area only, never the address) and take one.
  The address, gate notes and customer contact appear once the job is theirs.
- Scoopers see their next two weeks of visits, open the address in Maps, and mark each visit done
  with a photo of the cleaned yard, or say why they couldn't do it.
- Customers see their scooper, upcoming visits, and past visits with photos, and can cancel.
- Admins see every booking on the Bookings page, take a booking off a scooper (it goes back to open
  jobs) or cancel it.

Scooper safety checks:

- Scoopers must verify a US cell phone with a texted code before they can apply (Supabase phone
  auth through Twilio Verify). Profile phones can only be set this way.
- After applying, scoopers scan their driver's license or state ID and take a live selfie through
  [Stripe Identity](https://stripe.com/identity). Stripe confirms the ID is genuine and the face
  matches; Scoopr stores only the result.
- From the admin site, an admin sends the scooper a background check through
  [Checkr](https://checkr.com), the service Uber uses. Checkr collects the scooper's consent and
  personal details on its own site and reports the result back automatically.
- Nobody can approve a scooper until their phone is verified, their ID is verified and their check
  is clear. If a check
  later needs review, an approved scooper is paused automatically.

Payments and payouts are phase 3; nobody is charged in the app yet.

## Setup

The apps are already connected to the Scoopr Supabase project through `apps/mobile/.env`
and `apps/admin/.env`. Both values there are public by design. To use a different
project:

1. Create a free project at [supabase.com](https://supabase.com).
2. In the Supabase SQL editor, run `supabase/migrations/20261008000000_init.sql`, then `supabase/seed.sql`,
   then `supabase/migrations/20261201000000_booking.sql` and
   `supabase/migrations/20261202000000_background_checks.sql` and
   `supabase/migrations/20261203000000_phone_and_identity.sql`.
3. Put its project URL and publishable key (Settings > API Keys) in the two `.env` files.

Sign-in uses email and password, so Supabase's default emails work without custom SMTP. New
accounts get a confirmation link by email before they can sign in.

### Connecting Checkr

In the `scoopr-admin` Vercel project (Settings > Environment Variables), add:

| Name | Where it comes from |
| --- | --- |
| `CHECKR_API_KEY` | Checkr dashboard > Account settings > Developer settings |
| `CHECKR_PACKAGE` | The slug of the Checkr package to run (Checkr dashboard > Packages) |
| `SUPABASE_SECRET_KEY` | Supabase > Project Settings > API Keys > Secret key |

Then in Checkr, add a webhook pointing at `https://scoopr-admin.vercel.app/api/checkr/webhook`.
Until this is done, admins can record a check run elsewhere from the Applications page.

### Connecting Stripe Identity

Add to the `scoopr-admin` Vercel project:

| Name | Where it comes from |
| --- | --- |
| `STRIPE_SECRET_KEY` | Stripe dashboard > Developers > API keys > Secret key |
| `STRIPE_IDENTITY_WEBHOOK_SECRET` | The signing secret of the webhook below |

In Stripe (Developers > Webhooks), add an endpoint at `https://scoopr-admin.vercel.app/api/stripe/webhook`
for the `identity.verification_session.processing`, `.verified`, `.requires_input` and `.canceled`
events. Until this is done, admins can mark an ID checked in person from the Applications page.

### Connecting Twilio Verify (phone codes)

In Supabase, go to Authentication > Sign In / Providers > Phone, turn it on, pick
**Twilio Verify**, and enter the Twilio Account SID, Auth Token and Verify Service SID.

Then install and run:

```sh
npm install
npm run mobile   # Expo dev server; scan the QR code with Expo Go
npm run admin    # admin site on http://localhost:3000
```

To make yourself an admin, create an account in the app, then run this in the SQL editor:

```sql
update public.profiles set role = 'admin' where email = 'you@example.com';
```

## Checks

```sh
npm test            # pricing and service area tests
npm run typecheck   # all packages
```

## Notes

- Prices are stored in cents. Default launch prices live in `packages/shared/src/pricing.ts`; after
  setup, change them on the admin Pricing page. If you edit the defaults or the ZIP list, regenerate
  `supabase/seed.sql` to match.
- Security is enforced in the database: users can only see their own data, scoopers cannot approve
  themselves, and only admins can change prices, the service area or admin roles. Bookings and visits
  change only through database functions (`book_service`, `claim_job`, `complete_visit` and others in
  the phase 2 migration), so prices and job claims can't be forged from the app.
- Visits are created four weeks ahead whenever a customer or scooper opens the app, so schedules keep
  rolling without a background job.
- `quote_visit_cents()` in the database repeats the formula in `packages/shared/src/pricing.ts`.
  Change both together.
