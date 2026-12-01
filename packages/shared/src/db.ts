import type {
  ApplicationStatus,
  BackgroundCheckStatus,
  IdentityStatus,
  Frequency,
  PlanStatus,
  PricingRules,
  UserRole,
  VisitStatus,
  YardSize,
} from './types';

/** Row shapes for the tables in supabase/migrations. Keep in sync with the SQL. */

export interface ProfileRow {
  id: string;
  role: UserRole;
  full_name: string | null;
  email: string | null;
  /** Only set from a confirmed text code; see the phone_and_identity migration. */
  phone: string | null;
  phone_verified_at: string | null;
  created_at: string;
}

export interface ServiceZipRow {
  zip: string;
  area: string;
  active: boolean;
}

export interface PricingRulesRow {
  id: 1;
  base_visit_cents: number;
  extra_dog_cents: number;
  yard_small: number | string;
  yard_medium: number | string;
  yard_large: number | string;
  freq_twice_weekly: number | string;
  freq_weekly: number | string;
  freq_biweekly: number | string;
  one_time_base_cents: number;
  commission_rate: number | string;
  updated_at: string;
}

export interface PropertyRow {
  id: string;
  customer_id: string;
  address_line1: string;
  address_line2: string | null;
  city: string;
  state: string;
  zip: string;
  dogs: number;
  yard_size: YardSize;
  gate_notes: string | null;
  dog_outside: boolean;
  created_at: string;
}

export interface ScooperApplicationRow {
  scooper_id: string;
  status: ApplicationStatus;
  service_zips: string[];
  has_tools: boolean;
  has_vehicle: boolean;
  available_days: number[];
  max_visits_per_day: number;
  submitted_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  review_note: string | null;
  id_document_path: string | null;
  id_uploaded_at: string | null;
  background_check_status: BackgroundCheckStatus;
  background_check_source: 'checkr' | 'manual' | null;
  background_check_updated_at: string | null;
  checkr_candidate_id: string | null;
  checkr_invitation_url: string | null;
  checkr_report_id: string | null;
  identity_status: IdentityStatus;
  identity_source: 'stripe' | 'manual' | null;
  identity_updated_at: string | null;
  identity_error: string | null;
  stripe_verification_session_id: string | null;
}

export interface ScooperApplicationAdminRow extends ScooperApplicationRow {
  full_name: string | null;
  email: string | null;
  phone: string | null;
  phone_verified_at: string | null;
}

export interface ServicePlanRow {
  id: string;
  customer_id: string;
  property_id: string;
  frequency: Frequency;
  /** 0 = Sunday ... 6 = Saturday. */
  preferred_day: number;
  /** First visit, YYYY-MM-DD. */
  start_date: string;
  per_visit_cents: number;
  scooper_payout_cents: number;
  scooper_id: string | null;
  status: PlanStatus;
  customer_note: string | null;
  claimed_at: string | null;
  cancelled_at: string | null;
  created_at: string;
}

/** The plan_details view. Address and names are null where the viewer can't see them. */
export interface PlanDetailsRow extends ServicePlanRow {
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  zip: string | null;
  dogs: number | null;
  yard_size: YardSize | null;
  customer_name: string | null;
  customer_email: string | null;
  scooper_name: string | null;
  scooper_phone: string | null;
}

export interface VisitRow {
  id: string;
  plan_id: string;
  /** YYYY-MM-DD. */
  scheduled_date: string;
  status: VisitStatus;
  completed_at: string | null;
  completed_by: string | null;
  scooper_note: string | null;
  photo_path: string | null;
  created_at: string;
}

/** The visit_details view. */
export interface VisitDetailsRow extends VisitRow {
  customer_id: string;
  scooper_id: string | null;
  frequency: Frequency;
  plan_status: PlanStatus;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  dogs: number | null;
  yard_size: YardSize | null;
  gate_notes: string | null;
  dog_outside: boolean | null;
  customer_name: string | null;
  customer_phone: string | null;
  scooper_name: string | null;
}

/** A row from the open_jobs() function: the area, never the address. */
export interface OpenJobRow {
  plan_id: string;
  area: string;
  zip: string;
  dogs: number;
  yard_size: YardSize;
  dog_outside: boolean;
  frequency: Frequency;
  preferred_day: number;
  start_date: string;
  scooper_payout_cents: number;
  customer_note: string | null;
  fits_my_days: boolean;
}

/** Bucket for scooper ID photos. Files live at <scooper id>/<file>; only that scooper and admins can view. */
export const SCOOPER_IDS_BUCKET = 'scooper-ids';

/** Bucket for visit photos. Files live at <plan id>/<file>. */
export const VISIT_PHOTOS_BUCKET = 'visit-photos';

// Postgres numeric columns arrive as strings from PostgREST.
const num = (v: number | string) => (typeof v === 'number' ? v : Number(v));

export function pricingFromRow(row: PricingRulesRow): PricingRules {
  return {
    baseVisitCents: row.base_visit_cents,
    extraDogCents: row.extra_dog_cents,
    yardMultiplier: {
      small: num(row.yard_small),
      medium: num(row.yard_medium),
      large: num(row.yard_large),
    },
    frequencyMultiplier: {
      twice_weekly: num(row.freq_twice_weekly),
      weekly: num(row.freq_weekly),
      biweekly: num(row.freq_biweekly),
    },
    oneTimeBaseCents: row.one_time_base_cents,
    commissionRate: num(row.commission_rate),
  };
}

export const FREQUENCY_LABELS = {
  twice_weekly: 'Twice a week',
  weekly: 'Weekly',
  biweekly: 'Every 2 weeks',
  one_time: 'One-time cleanup',
} as const;

export const YARD_SIZE_LABELS = {
  small: 'Small',
  medium: 'Medium',
  large: 'Large',
} as const;

export const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export const PLAN_STATUS_LABELS = {
  open: 'Finding a scooper',
  active: 'Active',
  cancelled: 'Cancelled',
  completed: 'Done',
} as const;
