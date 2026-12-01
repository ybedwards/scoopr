import { describe, expect, it } from 'vitest';
import { approvalBlocker, checkrEventToUpdate } from './backgroundCheck';

const event = (type: string, object: Record<string, unknown>) => ({ type, data: { object } });

describe('checkrEventToUpdate', () => {
  it('marks a clear report clear', () => {
    expect(checkrEventToUpdate(event('report.completed', { id: 'r1', candidate_id: 'c1', result: 'clear' }))).toEqual({
      candidateId: 'c1',
      status: 'clear',
      reportId: 'r1',
    });
  });

  it('sends a report with findings to review', () => {
    expect(checkrEventToUpdate(event('report.completed', { id: 'r1', candidate_id: 'c1', result: 'consider' }))?.status).toBe(
      'needs_review',
    );
  });

  it('clears a reviewed report the admin engaged in Checkr', () => {
    expect(checkrEventToUpdate(event('report.engaged', { id: 'r1', candidate_id: 'c1', result: 'consider' }))?.status).toBe(
      'clear',
    );
  });

  it('tracks invitation progress without a report id', () => {
    expect(checkrEventToUpdate(event('invitation.completed', { id: 'i1', candidate_id: 'c1' }))).toEqual({
      candidateId: 'c1',
      status: 'in_progress',
      reportId: undefined,
    });
    expect(checkrEventToUpdate(event('invitation.expired', { id: 'i1', candidate_id: 'c1' }))?.status).toBe('canceled');
  });

  it('ignores unrelated or malformed events', () => {
    expect(checkrEventToUpdate(event('candidate.created', { id: 'c1', candidate_id: 'c1' }))).toBeNull();
    expect(checkrEventToUpdate(event('report.completed', { id: 'r1' }))).toBeNull();
    expect(checkrEventToUpdate({})).toBeNull();
  });
});

describe('approvalBlocker', () => {
  const ready = { phone_verified_at: '2026-12-01T00:00:00Z', identity_status: 'verified', background_check_status: 'clear' } as const;
  it('needs a verified phone, then a verified ID, then a clear check', () => {
    expect(approvalBlocker({ ...ready, phone_verified_at: null })).toMatch(/phone/);
    expect(approvalBlocker({ ...ready, identity_status: 'processing' })).toMatch(/ID/);
    expect(approvalBlocker({ ...ready, background_check_status: 'invited' })).toMatch(/background/);
    expect(approvalBlocker(ready)).toBeNull();
  });
});
