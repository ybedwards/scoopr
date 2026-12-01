import type { IdentityStatus } from './types';

export const IDENTITY_LABELS: Record<IdentityStatus, string> = {
  not_started: 'Not started',
  started: 'Started',
  processing: 'Being checked',
  verified: 'Verified',
  needs_retry: 'Needs another try',
  canceled: 'Canceled',
};

/** What a scooper sees about their own ID check. */
export const IDENTITY_SCOOPER_COPY: Record<IdentityStatus, string> = {
  not_started: 'Scan your driver\'s license or state ID and take a quick selfie. It takes about 2 minutes.',
  started: 'You started your ID check. Tap below to finish it.',
  processing: 'We are checking your ID. This usually takes a few minutes.',
  verified: 'Your ID is verified.',
  needs_retry: 'We could not verify your ID. Tap below to try again with a clear, well-lit photo.',
  canceled: 'Your ID check was canceled. Tap below to start again.',
};

/** Statuses where the scooper can start (or restart) a Stripe ID check. */
export const CAN_START_IDENTITY: IdentityStatus[] = ['not_started', 'started', 'needs_retry', 'canceled'];

export interface IdentityUpdate {
  sessionId: string;
  scooperId: string | null;
  status: IdentityStatus;
  error: string | null;
}

/**
 * Turns a Stripe Identity webhook event into a status change for the scooper's application.
 * Returns null for events that don't change anything.
 * See https://docs.stripe.com/identity/handle-verification-outcomes.
 */
export function stripeIdentityEventToUpdate(event: {
  type?: string;
  data?: { object?: Record<string, unknown> };
}): IdentityUpdate | null {
  const object = event.data?.object ?? {};
  const sessionId = typeof object.id === 'string' ? object.id : null;
  if (!sessionId || !event.type?.startsWith('identity.verification_session.')) return null;
  const metadata = (object.metadata ?? {}) as Record<string, unknown>;
  const scooperId = typeof metadata.scooper_id === 'string' ? metadata.scooper_id : null;
  const lastError = (object.last_error ?? null) as { reason?: unknown } | null;
  const reason = typeof lastError?.reason === 'string' ? lastError.reason : null;

  switch (event.type) {
    case 'identity.verification_session.processing':
      return { sessionId, scooperId, status: 'processing', error: null };
    case 'identity.verification_session.verified':
      return { sessionId, scooperId, status: 'verified', error: null };
    case 'identity.verification_session.requires_input':
      // Also sent when the scooper hasn't finished yet; only a reason means it failed.
      return reason ? { sessionId, scooperId, status: 'needs_retry', error: reason } : null;
    case 'identity.verification_session.canceled':
      return { sessionId, scooperId, status: 'canceled', error: null };
    default:
      return null;
  }
}

/** "(215) 555-0123" or "1 215 555 0123" -> "+12155550123"; null if it isn't a US number. */
export function toUsPhone(input: string): string | null {
  let digits = input.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  if (digits.length !== 10 || /^[01]/.test(digits)) return null;
  return `+1${digits}`;
}

/** "+12155550123" -> "(215) 555-0123". */
export function formatUsPhone(e164: string | null | undefined): string {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164 ?? '');
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : (e164 ?? '');
}
