import AsyncStorage from '@react-native-async-storage/async-storage';
import { createSessionRecord, emptyStats } from '../sessionNormalization';
import {
  addPieceName,
  backupSessions,
  completePendingWrites,
  createBackup,
  deleteAllSessions,
  deleteSession,
  getCumulativeStats,
  getPieceNames,
  getSessions,
  getSessionsBackup,
  removePieceName,
  replaceAllData,
  resetCumulativeStats,
  restoreSessionsFromBackup,
  saveSessionRecord,
  updateSession,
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

  it('rejects legacy sessions without overwriting stored data on read or save', async () => {
    const raw = JSON.stringify([{ id: 'old', date, intervals: [{ type: 'play', duration: 2 }] }]);
    await AsyncStorage.setItem(SESSIONS, raw);
    await expect(getSessions()).rejects.toThrow('unsupported or invalid session');
    await expect(saveSessionRecord(session('new'))).rejects.toThrow('unsupported or invalid session');
    expect(await AsyncStorage.getItem(SESSIONS)).toBe(raw);
    expect(await AsyncStorage.getItem(STATS)).toBeNull();
    expect(await AsyncStorage.getItem(NAMES)).toBeNull();
  });

  it('rejects unstamped section records instead of converting them', async () => {
    const { formatVersion, ...unstamped } = session('old');
    await AsyncStorage.setItem(SESSIONS, JSON.stringify([unstamped]));
    await expect(getSessions()).rejects.toThrow('unsupported or invalid session');
  });

  it('leaves malformed data untouched when saving fails', async () => {
    await AsyncStorage.setItem(SESSIONS, '{bad');
    const stats = await AsyncStorage.getItem(STATS);
    await expect(saveSessionRecord(session('another'))).rejects.toThrow();
    expect(await AsyncStorage.getItem(SESSIONS)).toBe('{bad');
    expect(await AsyncStorage.getItem(STATS)).toBe(stats);
  });
});

describe('backup and restore', () => {
  it('does not restore deleted names from an older file backup or session history', async () => {
    await saveSessionRecord(session('one'));
    await addPieceName('Other');
    const backup = await createBackup();
    await removePieceName('Schantl 01');

    await replaceAllData(backup.sessions, backup.pieceNames, backup.cumulativeStats);
    expect(await getPieceNames()).toEqual(['Other']);
    expect((await getSessions())[0].sections[0].pieceName).toBe('Schantl 01');

    await backupSessions();
    await restoreSessionsFromBackup((await getSessionsBackup())!);
    await saveSessionRecord(session('one'));
    expect(await getPieceNames()).toEqual(['Other']);
  });

  it('allows a deleted name to be deliberately added again', async () => {
    await addPieceName('schantl 1');
    const backup = await createBackup();
    await removePieceName('Schantl 01');
    await addPieceName('schantl 1');

    await replaceAllData(backup.sessions, backup.pieceNames, backup.cumulativeStats);
    expect(await getPieceNames()).toEqual(['Schantl 01']);
  });

  it('carries deleted names to a fresh installation', async () => {
    await saveSessionRecord(session('one'));
    await removePieceName('Schantl 01');
    const backup = await createBackup();
    await AsyncStorage.clear();

    await replaceAllData(backup.sessions, backup.pieceNames, backup.cumulativeStats, backup.deletedPieceNames);
    await saveSessionRecord(backup.sessions[0]);
    expect(await getPieceNames()).toEqual([]);
    await addPieceName('Schantl 01');
    expect(await getPieceNames()).toEqual(['Schantl 01']);
  });

  it('serializes overlapping name and session writes', async () => {
    await Promise.all([addPieceName('Other'), saveSessionRecord(session('one'))]);
    expect(await getPieceNames()).toEqual(['Other', 'Schantl 01']);
    expect(await getSessions()).toEqual([session('one')]);
    expect(await AsyncStorage.getItem(PENDING)).toBeNull();
  });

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
      deletedPieceNames: [],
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
    await expect(replaceAllData([session('valid')], [], undefined, [5]))
      .rejects.toThrow('invalid deleted piece name');
    await expect(replaceAllData([session('valid')], [], { ...emptyStats(), dailyTotals: null }))
      .rejects.toThrow('invalid cumulative statistics');
    const legacy = [{ id: 'old', date, intervals: [{ type: 'play', duration: 2 }] }];
    await expect(replaceAllData(legacy, [])).rejects.toThrow('invalid session');
    await expect(restoreSessionsFromBackup(JSON.stringify(legacy))).rejects.toThrow('unsupported or invalid session');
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

  it('replays an interrupted deletion before the next name change', async () => {
    await addPieceName('Schantl 01');
    const multiSet = jest.mocked(AsyncStorage.multiSet);
    multiSet.mockImplementationOnce(multiSet.getMockImplementation()!);
    multiSet.mockRejectedValueOnce(new Error('interrupted'));
    await expect(removePieceName('Schantl 01')).rejects.toThrow('interrupted');
    await addPieceName('Other');
    expect(await getPieceNames()).toEqual(['Other']);
    await replaceAllData([session('one')], ['Schantl 01', 'Other']);
    expect(await getPieceNames()).toEqual(['Other']);
    expect(await AsyncStorage.getItem(PENDING)).toBeNull();
  });

  it('replays a pending session before editing it and adding its new name', async () => {
    const original = session('one');
    const edited = session('one', 'Other');
    await AsyncStorage.setItem(PENDING, JSON.stringify([[SESSIONS, JSON.stringify([original])]]));

    await updateSession(edited);
    await addPieceName('Other');

    expect(await getSessions()).toEqual([edited]);
    expect(await getPieceNames()).toEqual(['Other']);
    expect(await AsyncStorage.getItem(PENDING)).toBeNull();
  });

  it.each([
    ['delete one', async () => deleteSession('one'), []],
    ['delete all', deleteAllSessions, []],
    ['restore', async () => restoreSessionsFromBackup(JSON.stringify([session('restored')])), [session('restored')]],
  ])('replays pending sessions before %s', async (_label, mutate, expected) => {
    await AsyncStorage.setItem(PENDING, JSON.stringify([[SESSIONS, JSON.stringify([session('one')])]]));
    await mutate();
    await completePendingWrites();
    expect(await getSessions()).toEqual(expected);
    expect(await AsyncStorage.getItem(PENDING)).toBeNull();
  });

  it('backs up recovered sessions and resets recovered statistics', async () => {
    const stats = { ...emptyStats(), sessionCount: 1 };
    await AsyncStorage.setItem(PENDING, JSON.stringify([
      [SESSIONS, JSON.stringify([session('one')])],
      [STATS, JSON.stringify(stats)],
    ]));
    await backupSessions();
    expect(await getSessionsBackup()).toBe(JSON.stringify([session('one')]));

    await AsyncStorage.setItem(PENDING, JSON.stringify([[STATS, JSON.stringify(stats)]]));
    await resetCumulativeStats();
    await completePendingWrites();
    expect(await getCumulativeStats()).toEqual(emptyStats());
  });

  it('serializes session and stats mutators with a session save', async () => {
    await Promise.all([saveSessionRecord(session('one')), updateSession(session('one', 'Other'))]);
    expect(await getSessions()).toEqual([session('one', 'Other')]);
    await Promise.all([saveSessionRecord(session('two')), deleteSession('one'), resetCumulativeStats()]);
    expect(await getSessions()).toEqual([session('two')]);
    expect(await getCumulativeStats()).toEqual(emptyStats());
  });

  it('does not mutate sessions when pending-write replay fails', async () => {
    const journal = JSON.stringify([[SESSIONS, JSON.stringify([session('one')])]]);
    await AsyncStorage.setItem(PENDING, journal);
    jest.mocked(AsyncStorage.multiSet).mockRejectedValueOnce(new Error('interrupted'));
    await expect(deleteAllSessions()).rejects.toThrow('interrupted');
    expect(await AsyncStorage.getItem(SESSIONS)).toBeNull();
    expect(await AsyncStorage.getItem(PENDING)).toBe(journal);
    await completePendingWrites();
    expect(await getSessions()).toEqual([session('one')]);
  });
});
