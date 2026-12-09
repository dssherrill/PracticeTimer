import AsyncStorage from '@react-native-async-storage/async-storage';
import { DATA_FORMAT_VERSION } from '../../types';
import { createSessionRecord, emptyStats } from '../sessionNormalization';
import {
  backupSessions,
  completePendingWrites,
  createBackup,
  getCumulativeStats,
  getPieceNames,
  getSessions,
  getSessionsBackup,
  replaceAllData,
  restoreSessionsFromBackup,
  saveSessionRecord,
} from '../storage';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const SESSIONS = '@PracticeTimer:sessions';
const STATS = '@PracticeTimer:cumulativeStats';
const NAMES = '@PracticeTimer:pieceNames';
const PENDING = '@PracticeTimer:pendingWrites';
const date = '2026-04-01T12:00:00Z';

function session(id: string, name = 'schantl 1', playDuration = 10) {
  return createSessionRecord(date, [{ pieceName: name, playDuration, restDuration: 2 }], '', id);
}

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  jest.useFakeTimers().setSystemTime(new Date(date));
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('session storage', () => {
  it('inserts and upserts without double-counting stats or resurrecting deleted names', async () => {
    await saveSessionRecord(session('one'));
    await saveSessionRecord(session('two', 'Other', 5));
    const stats = await getCumulativeStats();
    expect(stats).toEqual({
      allTimeTotalDuration: 19,
      allTimePlayTime: 15,
      allTimeRestTime: 4,
      sessionCount: 2,
      dailyTotals: { '2026-04-01': { totalDuration: 19, playTime: 15 } },
    });

    await AsyncStorage.setItem(NAMES, JSON.stringify(['Other']));
    await saveSessionRecord({ ...session('two', 'New name', 5), notes: 'edited' });
    expect((await getSessions()).map((s) => [s.id, s.notes])).toEqual([['two', 'edited'], ['one', '']]);
    expect(await getPieceNames()).toEqual(['New name', 'Other']);
    expect(await getCumulativeStats()).toEqual(stats);
    expect(await AsyncStorage.getItem(PENDING)).toBeNull();
  });

  it('migrates legacy and section-based sessions while preserving the original backup', async () => {
    const raw = JSON.stringify([
      {
        id: 'legacy', date, notes: 'old', intervals: [
          { type: 'play', duration: 10, pieceName: 'kopprasch 2' },
          { type: 'rest', duration: 3 },
          { type: 'play', duration: 4 },
        ], pairBoundaries: [2],
      },
      { id: 'sections', date, sections: [{ pieceName: 'schantl 1', playDuration: 5, restDuration: 1 }] },
    ]);
    await AsyncStorage.setItem(SESSIONS, raw);
    const sessions = await getSessions();
    expect(sessions[0]).toMatchObject({
      formatVersion: DATA_FORMAT_VERSION, id: 'legacy', notes: 'old', playTime: 14, restTime: 3, totalDuration: 17,
      sections: [
        { pieceName: 'Kopprasch 02', playDuration: 10, restDuration: 3 },
        { pieceName: 'Transition', playDuration: 4, restDuration: 0 },
      ],
    });
    expect(sessions[1]).toMatchObject({
      formatVersion: DATA_FORMAT_VERSION,
      sections: [{ pieceName: 'Schantl 01', playDuration: 5, restDuration: 1 }],
    });
    expect(await getSessionsBackup()).toBe(raw);
    expect(JSON.parse((await AsyncStorage.getItem(SESSIONS))!)).toEqual(sessions);
  });

  it('backs up legacy data when saving and leaves malformed data untouched on failure', async () => {
    const raw = JSON.stringify([{ id: 'old', date, intervals: [{ type: 'play', duration: 2 }] }]);
    await AsyncStorage.setItem(SESSIONS, raw);
    await saveSessionRecord(session('new'));
    expect(await getSessionsBackup()).toBe(raw);
    expect((await getSessions()).map((s) => s.id)).toEqual(['new', 'old']);

    await AsyncStorage.setItem(SESSIONS, '{bad');
    const stats = await AsyncStorage.getItem(STATS);
    await expect(saveSessionRecord(session('another'))).rejects.toThrow();
    expect(await AsyncStorage.getItem(SESSIONS)).toBe('{bad');
    expect(await AsyncStorage.getItem(STATS)).toBe(stats);
  });
});

describe('backup and restore', () => {
  it('copies and restores the raw sessions backup', async () => {
    await backupSessions();
    expect(await getSessionsBackup()).toBeNull();
    const raw = JSON.stringify([session('one')]);
    await AsyncStorage.setItem(SESSIONS, raw);
    await backupSessions();
    await AsyncStorage.setItem(SESSIONS, '[]');
    await restoreSessionsFromBackup((await getSessionsBackup())!);
    expect(await AsyncStorage.getItem(SESSIONS)).toBe(raw);
  });

  it('exports stored data and restores normalized sessions with recomputed stats when absent', async () => {
    await saveSessionRecord(session('one'));
    const backup = await createBackup();
    expect(backup).toEqual({
      sessions: [session('one')],
      cumulativeStats: await getCumulativeStats(),
      pieceNames: ['Schantl 01'],
      exportedAt: date.replace('Z', '.000Z'),
    });

    await replaceAllData(backup.sessions, [' kopprasch 02 ', 'Kopprasch 2']);
    expect(await getSessions()).toEqual(backup.sessions);
    expect(await getCumulativeStats()).toEqual(backup.cumulativeStats);
    expect(await getPieceNames()).toEqual(['Kopprasch 02']);
  });

  it('preserves supplied historical stats rather than recomputing from retained sessions', async () => {
    const stats = { ...emptyStats(), allTimePlayTime: 500, allTimeTotalDuration: 500, sessionCount: 20 };
    await replaceAllData([session('one')], [], stats);
    expect(await getCumulativeStats()).toEqual(stats);
    expect(await getPieceNames()).toEqual([]);
  });

  it('rejects invalid restore data before changing stored keys', async () => {
    await saveSessionRecord(session('one'));
    const before = await AsyncStorage.multiGet([SESSIONS, STATS, NAMES, PENDING]);
    await expect(replaceAllData([{ ...session('bad'), date: 'not a date' }], [])).rejects.toThrow('invalid session');
    await expect(replaceAllData([session('valid')], [5])).rejects.toThrow('invalid piece name');
    await expect(replaceAllData([session('valid')], [], { ...emptyStats(), dailyTotals: null }))
      .rejects.toThrow('invalid cumulative statistics');
    expect(await AsyncStorage.multiGet([SESSIONS, STATS, NAMES, PENDING])).toEqual(before);
  });
});

describe('pending writes', () => {
  it('replays a valid journal and removes it', async () => {
    await AsyncStorage.setItem(PENDING, JSON.stringify([[SESSIONS, '[]'], [NAMES, '["Etude"]']]));
    await completePendingWrites();
    expect(await AsyncStorage.getItem(SESSIONS)).toBe('[]');
    expect(await AsyncStorage.getItem(NAMES)).toBe('["Etude"]');
    expect(await AsyncStorage.getItem(PENDING)).toBeNull();
  });

  it.each(['{bad', JSON.stringify([[SESSIONS, 12]])])('discards an invalid journal: %s', async (journal) => {
    await AsyncStorage.setItem(PENDING, journal);
    await completePendingWrites();
    expect(await AsyncStorage.getItem(SESSIONS)).toBeNull();
    expect(await AsyncStorage.getItem(PENDING)).toBeNull();
  });

  it('keeps an interrupted commit for replay on the next operation', async () => {
    const multiSet = jest.mocked(AsyncStorage.multiSet);
    multiSet.mockImplementationOnce(multiSet.getMockImplementation()!);
    multiSet.mockRejectedValueOnce(new Error('interrupted'));
    await expect(saveSessionRecord(session('one'))).rejects.toThrow('interrupted');
    expect(await AsyncStorage.getItem(PENDING)).not.toBeNull();
    await completePendingWrites();
    expect(await getSessions()).toEqual([session('one')]);
    expect((await getCumulativeStats()).sessionCount).toBe(1);
    expect(await getPieceNames()).toEqual(['Schantl 01']);
    expect(await AsyncStorage.getItem(PENDING)).toBeNull();
  });
});
