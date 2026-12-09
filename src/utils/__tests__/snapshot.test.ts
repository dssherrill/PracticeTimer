import { sessionFromSnapshot, SNAPSHOT_VERSION } from '../snapshot';

describe('sessionFromSnapshot', () => {
  const sessionStartISO = '2026-04-01T12:00:00Z';

  it('recovers completed and current sections with stable identity and derived totals', () => {
    const snapshot = {
      snapshotVersion: SNAPSHOT_VERSION,
      sessionStartISO,
      sections: [{ pieceName: 'schantl 1', playDuration: 10, restDuration: 2 }],
      currentSectionPlay: 5.6,
      currentSectionRest: 2.2,
      currentPieceName: '  Etude  ',
    };
    const recovered = sessionFromSnapshot(snapshot);
    expect(recovered).toMatchObject({
      id: `recovered-${sessionStartISO}`,
      date: sessionStartISO,
      notes: '(auto-saved — app was terminated)',
      playTime: 16,
      restTime: 4,
      totalDuration: 20,
      sections: [
        { pieceName: 'Schantl 01', playDuration: 10, restDuration: 2 },
        { pieceName: 'Etude', playDuration: 6, restDuration: 2 },
      ],
    });
    expect(sessionFromSnapshot(snapshot)).toEqual(recovered);
    expect(snapshot.sections).toHaveLength(1);
  });

  it.each([
    ['playing', { playDuration: 13, restDuration: 2 }],
    ['resting', { playDuration: 10, restDuration: 5 }],
    ['waiting', { playDuration: 10, restDuration: 2 }],
  ])('recovers legacy intervals with status %s', (status, totals) => {
    const recovered = sessionFromSnapshot({
      sessionStartISO,
      intervals: [{ type: 'play', duration: 10 }, { type: 'rest', duration: 2 }],
      elapsedAtSnapshot: 15,
      currentIntervalStart: 12,
      status,
    });
    expect(recovered?.sections).toEqual([{ pieceName: 'Transition', ...totals }]);
  });

  it('does not recover snapshots without any play time', () => {
    expect(sessionFromSnapshot({ snapshotVersion: SNAPSHOT_VERSION, sessionStartISO, currentSectionRest: 5 })).toBeNull();
    expect(sessionFromSnapshot({ sessionStartISO, status: 'resting', elapsedAtSnapshot: 3 })).toBeNull();
  });
});
