import {
  addSessionToStats,
  createSessionRecord,
  emptyStats,
  isValidCumulativeStats,
  normalizePieceName,
  normalizeSessionRecord,
  rebuildPieceNamesFromSessions,
  recomputeCumulativeStatsFromSessions,
  sectionsFromLegacyIntervals,
} from '../sessionNormalization';

describe('session normalization', () => {
  it.each([
    [undefined, 'Transition'],
    ['   ', 'Transition'],
    ['  kopprasch 003  ', 'Kopprasch 03'],
    ['schantl12', 'Schantl 12'],
    ['  My   Piece  ', 'My Piece'],
  ])('normalizes piece name %p', (name, expected) => {
    expect(normalizePieceName(name)).toBe(expected);
  });

  it('converts legacy intervals using sorted boundaries and the first play name', () => {
    const intervals = [
      { type: 'play', duration: 10.4, pieceName: 'First' },
      { type: 'rest', duration: 2.5 },
      { type: 'play', duration: 4.6, pieceName: 'Second' },
      { type: 'other', duration: 1.2 },
    ];
    expect(sectionsFromLegacyIntervals(intervals, [4, 2])).toEqual([
      { pieceName: 'First', playDuration: 10, restDuration: 3 },
      { pieceName: 'Second', playDuration: 5, restDuration: 1 },
    ]);
    expect(sectionsFromLegacyIntervals()).toEqual([]);
  });

  it('normalizes sections and derives totals instead of trusting stored totals', () => {
    const original = createSessionRecord('2026-04-01T12:00:00Z', [], 'notes', 'id');
    const result = normalizeSessionRecord({
      ...original,
      playTime: 999,
      restTime: 999,
      totalDuration: 999,
      sections: [
        { pieceName: ' kopprasch 001 ', playDuration: 10.6, restDuration: -3 },
        { playDuration: Number.NaN, restDuration: 2.5 },
      ],
    });
    expect(result.sections).toEqual([
      { pieceName: 'Kopprasch 01', playDuration: 11, restDuration: 0 },
      { pieceName: 'Transition', playDuration: 0, restDuration: 3 },
    ]);
    expect(result).toMatchObject({ id: 'id', notes: 'notes', playTime: 11, restTime: 3, totalDuration: 14 });
  });

  it('rebuilds a normalized, deduplicated list of piece names', () => {
    const session = createSessionRecord('2026-04-01T12:00:00Z', [
      { pieceName: 'schantl 001', playDuration: 1, restDuration: 0 },
      { playDuration: 2, restDuration: 0 },
    ]);
    expect(rebuildPieceNamesFromSessions([session], ['Schantl 01', '  Another  Piece ']))
      .toEqual(['Another Piece', 'Schantl 01', 'Transition']);
  });
});

describe('cumulative statistics', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-04-01T12:00:00Z'));
  });
  afterEach(() => jest.useRealTimers());

  it('recomputes normalized totals, combines days, and prunes old daily entries only', () => {
    const first = createSessionRecord('2025-12-31T12:00:00Z', [{ playDuration: 10, restDuration: 5 }]);
    const second = createSessionRecord('2026-01-01T12:00:00Z', [{ playDuration: 20, restDuration: 2 }]);
    const third = createSessionRecord('2026-01-01T13:00:00Z', [{ playDuration: 3, restDuration: 1 }]);
    expect(recomputeCumulativeStatsFromSessions([first, second, third])).toEqual({
      allTimeTotalDuration: 41,
      allTimePlayTime: 33,
      allTimeRestTime: 8,
      sessionCount: 3,
      dailyTotals: { '2026-01-01': { totalDuration: 26, playTime: 23 } },
    });
    expect(addSessionToStats(emptyStats(), second).sessionCount).toBe(1);
  });

  it('validates stats and rejects invalid nested or non-finite values', () => {
    expect(isValidCumulativeStats(emptyStats())).toBe(true);
    expect(isValidCumulativeStats(null)).toBe(false);
    expect(isValidCumulativeStats({ ...emptyStats(), allTimePlayTime: Infinity })).toBe(false);
    expect(isValidCumulativeStats({ ...emptyStats(), dailyTotals: { '2026-01-01': { playTime: 3 } } })).toBe(false);
  });
});
