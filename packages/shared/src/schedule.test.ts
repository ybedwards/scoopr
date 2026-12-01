import { describe, expect, it } from 'vitest';
import { addDays, describeSchedule, firstVisitDate, formatVisitDate } from './schedule';

describe('schedule dates', () => {
  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  });

  it('finds the first visit on the chosen weekday', () => {
    // 2026-12-02 is a Wednesday.
    expect(firstVisitDate('2026-12-02', 3)).toBe('2026-12-02');
    expect(firstVisitDate('2026-12-02', 2)).toBe('2026-12-08');
    expect(firstVisitDate('2026-12-02', 6)).toBe('2026-12-05');
  });

  it('labels nearby dates in plain words', () => {
    expect(formatVisitDate('2026-12-01', '2026-12-01')).toBe('Today');
    expect(formatVisitDate('2026-12-02', '2026-12-01')).toBe('Tomorrow');
    expect(formatVisitDate('2026-12-08', '2026-12-01')).toBe('Tue, Dec 8');
  });

  it('describes each schedule', () => {
    expect(describeSchedule('weekly', 2, '2026-12-08')).toBe('Every Tuesday');
    expect(describeSchedule('twice_weekly', 1, '2026-12-07')).toBe('Mondays and Thursdays');
    expect(describeSchedule('biweekly', 5, '2026-12-04')).toBe('Every other Friday');
    expect(describeSchedule('one_time', 6, '2026-12-12')).toBe('One time on Sat, Dec 12');
  });
});
