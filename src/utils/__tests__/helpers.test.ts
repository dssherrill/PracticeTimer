import { formatDateKey, mondayBasedDay, startOfWeek } from '../dates';
import { formatHMS, formatHuman, playPercent } from '../format';

describe('date helpers', () => {
  it('uses local calendar dates and starts the week on Monday without mutating its input', () => {
    const sunday = new Date(2026, 0, 4, 15, 30);
    expect(formatDateKey(sunday)).toBe('2026-01-04');
    expect(mondayBasedDay(sunday)).toBe(6);
    expect(mondayBasedDay(new Date(2025, 11, 29))).toBe(0);
    expect(formatDateKey(startOfWeek(sunday))).toBe('2025-12-29');
    expect(formatDateKey(sunday)).toBe('2026-01-04');
    expect(startOfWeek(sunday).getHours()).toBe(15);
  });
});

describe('format helpers', () => {
  it('formats and clamps elapsed seconds', () => {
    expect(formatHMS(-2)).toBe('00:00:00');
    expect(formatHMS(3661.9)).toBe('01:01:01');
    expect(formatHMS(360000)).toBe('100:00:00');
    expect(formatHuman(59)).toBe('59s');
    expect(formatHuman(3599)).toBe('1h');
    expect(formatHuman(3660)).toBe('1h 1m');
  });

  it('calculates rounded play percentage and handles an empty session', () => {
    expect(playPercent(0, 0)).toBe(0);
    expect(playPercent(1, 2)).toBe(33);
    expect(playPercent(1, 0)).toBe(100);
  });
});
