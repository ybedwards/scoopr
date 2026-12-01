import type { BackgroundCheckStatus, IdentityStatus } from './types';

export const BACKGROUND_CHECK_LABELS: Record<BackgroundCheckStatus, string> = {
  not_started: 'Not started',
  invited: 'Invitation sent',
  in_progress: 'In progress',
  clear: 'Clear',
  needs_review: 'Needs review',
  canceled: 'Canceled or expired',
};

/** What a scooper sees about their own check. */
export const BACKGROUND_CHECK_SCOOPER_COPY: Record<BackgroundCheckStatus, string> = {
  not_started: 'We will email you a background check link from our partner Checkr after you apply.',
  invited: 'Check your email for a link from Checkr and fill in the form. It takes about 5 minutes.',
  in_progress: 'Your background check is running. Most finish within a few days.',
  clear: 'Your background check is complete.',
  needs_review: 'Checkr is reviewing your background check. They will contact you by email.',
  canceled: 'Your background check link expired. We will send you a new one.',
};

/** Statuses that let an admin send a (new) Checkr invitation. */
export const CAN_SEND_CHECK: BackgroundCheckStatus[] = ['not_started', 'canceled'];

/** Why a scooper can't be approved yet, or null if they can. */
export function approvalBlocker(app: {
  phone_verified_at: string | null;
  identity_status: IdentityStatus;
  background_check_status: BackgroundCheckStatus;
}): string | null {
  if (!app.phone_verified_at) return 'Waiting for them to verify their cell phone';
  if (app.identity_status !== 'verified') return 'Waiting for their ID to be verified';
  if (app.background_check_status !== 'clear') return 'Waiting for a clear background check';
  return null;
}

export interface CheckrUpdate {
  candidateId: string;
  status: BackgroundCheckStatus;
  reportId?: string;
}

/**
 * Turns a Checkr webhook event into a status change for the candidate's application.
 * Returns null for events that don't change anything.
 * See https://docs.checkr.com/#tag/Webhooks for event shapes.
 */
export function checkrEventToUpdate(event: {
  type?: string;
  data?: { object?: Record<string, unknown> };
}): CheckrUpdate | null {
  const object = event.data?.object ?? {};
  const candidateId = typeof object.candidate_id === 'string' ? object.candidate_id : null;
  if (!candidateId || !event.type) return null;
  const reportId = event.type.startsWith('report.') && typeof object.id === 'string' ? object.id : undefined;

  switch (event.type) {
    case 'invitation.completed':
    case 'report.created':
      return { candidateId, status: 'in_progress', reportId };
    case 'invitation.expired':
    case 'invitation.deleted':
    case 'report.canceled':
      return { candidateId, status: 'canceled', reportId };
    case 'report.completed':
    case 'report.engaged': {
      // "engaged" means the admin cleared a report in Checkr after reviewing it.
      const ok = event.type === 'report.engaged' || object.result === 'clear' || object.adjudication === 'engaged';
      return { candidateId, status: ok ? 'clear' : 'needs_review', reportId };
    }
    case 'report.suspended':
    case 'report.pre_adverse_action':
    case 'report.post_adverse_action':
    case 'report.disputed':
      return { candidateId, status: 'needs_review', reportId };
    default:
      return null;
  }
}
