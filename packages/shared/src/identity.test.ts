import { describe, expect, it } from 'vitest';
import { stripeIdentityEventToUpdate } from './identity';

const event = (type: string, object: Record<string, unknown>) => ({ type, data: { object } });
const session = { id: 'vs_1', metadata: { scooper_id: 'u1' } };

describe('stripeIdentityEventToUpdate', () => {
  it('marks a verified session verified', () => {
    expect(stripeIdentityEventToUpdate(event('identity.verification_session.verified', session))).toEqual({
      sessionId: 'vs_1',
      scooperId: 'u1',
      status: 'verified',
      error: null,
    });
  });

  it('asks for another try when Stripe gives a reason', () => {
    const update = stripeIdentityEventToUpdate(
      event('identity.verification_session.requires_input', {
        ...session,
        last_error: { code: 'selfie_face_mismatch', reason: 'The selfie did not match the ID.' },
      }),
    );
    expect(update?.status).toBe('needs_retry');
    expect(update?.error).toBe('The selfie did not match the ID.');
  });

  it('ignores requires_input with no error (scooper not finished yet)', () => {
    expect(stripeIdentityEventToUpdate(event('identity.verification_session.requires_input', session))).toBeNull();
  });

  it('tracks processing and canceled', () => {
    expect(stripeIdentityEventToUpdate(event('identity.verification_session.processing', session))?.status).toBe('processing');
    expect(stripeIdentityEventToUpdate(event('identity.verification_session.canceled', session))?.status).toBe('canceled');
  });

  it('ignores other events', () => {
    expect(stripeIdentityEventToUpdate(event('payment_intent.succeeded', session))).toBeNull();
    expect(stripeIdentityEventToUpdate(event('identity.verification_session.created', session))).toBeNull();
  });
});

import { formatUsPhone, toUsPhone } from './identity';

describe('US phone numbers', () => {
  it('normalizes common formats', () => {
    expect(toUsPhone('(215) 555-0123')).toBe('+12155550123');
    expect(toUsPhone('1-215-555-0123')).toBe('+12155550123');
    expect(toUsPhone('+1 215 555 0123')).toBe('+12155550123');
  });
  it('rejects numbers that are not US numbers', () => {
    expect(toUsPhone('555-0123')).toBeNull();
    expect(toUsPhone('(015) 555-0123')).toBeNull();
  });
  it('formats for display', () => {
    expect(formatUsPhone('+12155550123')).toBe('(215) 555-0123');
    expect(formatUsPhone(null)).toBe('');
  });
});
