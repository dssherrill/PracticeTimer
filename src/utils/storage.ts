import AsyncStorage from '@react-native-async-storage/async-storage';
import { SessionRecord, CumulativeStats, DATA_FORMAT_VERSION } from '../types';
import {
  addSessionToStats,
  emptyStats,
  isValidCumulativeStats,
  isValidSection,
  normalizePieceName,
  normalizeSessionRecord,
  rebuildPieceNamesFromSessions,
  recomputeCumulativeStatsFromSessions,
} from './sessionNormalization';

export const SNAPSHOT_KEY = '@PracticeTimer:sessionSnapshot';
const SESSIONS_KEY = '@PracticeTimer:sessions';
const STATS_KEY = '@PracticeTimer:cumulativeStats';
const PIECE_NAMES_KEY = '@PracticeTimer:pieceNames';
const DELETED_PIECE_NAMES_KEY = '@PracticeTimer:deletedPieceNames';
const SESSIONS_BACKUP_KEY = '@PracticeTimer:sessionsBackup';
const PENDING_WRITES_KEY = '@PracticeTimer:pendingWrites';

// ── Multi-key commits ───────────────────────────────────────

type KeyValuePair = [string, string];

let storageOperation: Promise<void> = Promise.resolve();

function withStorageLock<T>(operation: () => Promise<T>): Promise<T> {
  const result = storageOperation.then(operation);
  storageOperation = result.then(() => undefined, () => undefined);
  return result;
}

/**
 * Write several keys so that either all of them or none end up changed, even if the app
 * dies mid-write: the complete set is first saved under one key (a single write), then
 * applied, then the journal is removed. `completePendingWrites` finishes an interrupted commit.
 */
async function commitWrites(pairs: KeyValuePair[]): Promise<void> {
  await AsyncStorage.setItem(PENDING_WRITES_KEY, JSON.stringify(pairs));
  await AsyncStorage.multiSet(pairs);
  await AsyncStorage.removeItem(PENDING_WRITES_KEY);
}

/** Apply a commit that was interrupted before it finished. Call once at startup. */
export async function completePendingWrites(): Promise<void> {
  return withStorageLock(replayPendingWrites);
}

async function replayPendingWrites(): Promise<void> {
  const json = await AsyncStorage.getItem(PENDING_WRITES_KEY);
  if (!json) return;

  let pairs: unknown;
  try {
    pairs = JSON.parse(json);
  } catch {
    pairs = null; // The journal itself was not fully written, so nothing was applied yet.
  }
  const isPairs =
    Array.isArray(pairs) &&
    pairs.every((p) => Array.isArray(p) && p.length === 2 && typeof p[0] === 'string' && typeof p[1] === 'string');
  if (isPairs) await AsyncStorage.multiSet(pairs as KeyValuePair[]);
  await AsyncStorage.removeItem(PENDING_WRITES_KEY);
}

// ── Sessions ────────────────────────────────────────────────

function normalizeStoredSessions(raw: unknown[]): SessionRecord[] {
  if (!raw.every(isValidSessionRecord)) {
    throw new Error('Sessions contain an unsupported or invalid session record.');
  }
  return raw.map(normalizeSessionRecord);
}

export async function getSessions(): Promise<SessionRecord[]> {
  const json = await AsyncStorage.getItem(SESSIONS_KEY);
  if (!json) return [];

  let raw: any[];
  try {
    raw = JSON.parse(json);
  } catch (e) {
    console.error('Failed to parse sessions, returning empty:', e);
    return [];
  }

  if (!Array.isArray(raw)) {
    console.error('Sessions data is not an array, returning empty');
    return [];
  }

  return normalizeStoredSessions(raw);
}

/**
 * Insert a session (or replace the one with the same id) and add its piece names to the
 * saved list. A session that is new to history is also added to the cumulative statistics.
 *
 * Statistics are a running baseline independent of the retained history, so they are only
 * ever incremented here. A session's durations never change after it is created, so
 * re-saving an existing id (renamed sections, notes, a retried recovery) leaves them alone.
 * Only this session's names are added, excluding names the user deleted from the saved list.
 * Throws if the stored sessions or stats cannot be parsed, leaving them untouched.
 */
export async function saveSessionRecord(session: SessionRecord): Promise<void> {
  return withStorageLock(async () => {
    await replayPendingWrites();
    const json = await AsyncStorage.getItem(SESSIONS_KEY);
    const existing: unknown = json ? JSON.parse(json) : [];
    if (!Array.isArray(existing)) {
      throw new Error('Sessions data is not an array.');
    }
    const sessions = normalizeStoredSessions(existing);

    const normalized = normalizeSessionRecord(session);
    const idx = sessions.findIndex((s) => s.id === normalized.id);
    const isNew = idx < 0;
    if (isNew) {
      sessions.unshift(normalized);
    } else {
      sessions[idx] = normalized;
    }

    const deletedNames = await getDeletedPieceNames();
    const names = rebuildPieceNamesFromSessions([normalized], await getPieceNames())
      .filter((name) => !deletedNames.includes(name));
    const pairs: KeyValuePair[] = [
      [SESSIONS_KEY, JSON.stringify(sessions)],
      [PIECE_NAMES_KEY, JSON.stringify(names)],
    ];
    if (isNew) {
      pairs.push([STATS_KEY, JSON.stringify(addSessionToStats(await getCumulativeStats(), normalized))]);
    }
    await commitWrites(pairs);
  });
}

/** Copy the stored sessions to the backup slot (no-op when there are none). */
export async function backupSessions(): Promise<void> {
  return withStorageLock(async () => {
    await replayPendingWrites();
    const json = await AsyncStorage.getItem(SESSIONS_KEY);
    if (json) await AsyncStorage.setItem(SESSIONS_BACKUP_KEY, json);
  });
}

export async function getSessionsBackup(): Promise<string | null> {
  return AsyncStorage.getItem(SESSIONS_BACKUP_KEY);
}

export async function restoreSessionsFromBackup(backupJson: string): Promise<void> {
  const sessions: unknown = JSON.parse(backupJson);
  if (!Array.isArray(sessions)) throw new Error('Backup sessions data is not an array.');
  normalizeStoredSessions(sessions);
  return withStorageLock(async () => {
    await replayPendingWrites();
    await AsyncStorage.setItem(SESSIONS_KEY, backupJson);
  });
}

export async function deleteSession(id: string): Promise<void> {
  return withStorageLock(async () => {
    await replayPendingWrites();
    const sessions = await getSessions();
    const filtered = sessions.filter((s) => s.id !== id);
    await AsyncStorage.setItem(SESSIONS_KEY, JSON.stringify(filtered));
  });
}

export async function deleteAllSessions(): Promise<void> {
  return withStorageLock(async () => {
    await replayPendingWrites();
    await AsyncStorage.setItem(SESSIONS_KEY, JSON.stringify([]));
  });
}

export async function updateSession(updated: SessionRecord): Promise<void> {
  return withStorageLock(async () => {
    await replayPendingWrites();
    const sessions = await getSessions();
    const idx = sessions.findIndex((s) => s.id === updated.id);
    if (idx >= 0) {
      sessions[idx] = updated;
      await AsyncStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
    }
  });
}

// ── Backup file ─────────────────────────────────────────────

export interface BackupData {
  sessions: SessionRecord[];
  cumulativeStats: CumulativeStats;
  pieceNames: string[];
  deletedPieceNames: string[];
  exportedAt: string;
}

export async function createBackup(): Promise<BackupData> {
  return withStorageLock(async () => {
    await replayPendingWrites();
    return {
      sessions: await getSessions(),
      cumulativeStats: await getCumulativeStats(),
      pieceNames: rebuildPieceNamesFromSessions([], await getPieceNames()),
      deletedPieceNames: await getDeletedPieceNames(),
      exportedAt: new Date().toISOString(),
    };
  });
}

function isValidSessionRecord(value: unknown): value is SessionRecord {
  if (value === null || typeof value !== 'object') return false;
  const session = value as Partial<SessionRecord>;
  return (
    typeof session.formatVersion === 'number' &&
    Number.isFinite(session.formatVersion) &&
    session.formatVersion >= DATA_FORMAT_VERSION &&
    typeof session.id === 'string' &&
    typeof session.date === 'string' &&
    !Number.isNaN(Date.parse(session.date)) &&
    typeof session.totalDuration === 'number' &&
    typeof session.playTime === 'number' &&
    typeof session.restTime === 'number' &&
    typeof session.notes === 'string' &&
    Array.isArray(session.sections) &&
    session.sections.every(isValidSection)
  );
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

/**
 * Replace all sessions, stats and piece names with the given data.
 * The saved piece names are normalized and deduplicated but not merged with names found in
 * the sessions or names deleted locally or in the backup. `cumulativeStats` is restored as given;
 * only a backup that carries none gets stats computed from its sessions. Everything is
 * validated and prepared before the first write, and written with `commitWrites`, so invalid
 * input or an interrupted write can't leave storage half-replaced.
 */
export async function replaceAllData(
  rawSessions: unknown[],
  pieceNames: unknown,
  cumulativeStats?: unknown,
  deletedPieceNames: unknown = [],
): Promise<void> {
  if (!rawSessions.every(isValidSessionRecord)) {
    throw new Error('The backup contains an invalid session record.');
  }
  if (!isStringArray(pieceNames)) {
    throw new Error('The backup contains an invalid piece name list.');
  }
  if (cumulativeStats !== undefined && !isValidCumulativeStats(cumulativeStats)) {
    throw new Error('The backup contains invalid cumulative statistics.');
  }
  if (!isStringArray(deletedPieceNames)) {
    throw new Error('The backup contains an invalid deleted piece name list.');
  }
  const sessions = rawSessions.map(normalizeSessionRecord);
  const stats = cumulativeStats ?? recomputeCumulativeStatsFromSessions(sessions);
  return withStorageLock(async () => {
    await replayPendingWrites();
    const deletedNames = rebuildPieceNamesFromSessions([], [...await getDeletedPieceNames(), ...deletedPieceNames]);
    const names = rebuildPieceNamesFromSessions([], pieceNames)
      .filter((name) => !deletedNames.includes(name));
    await commitWrites([
      [SESSIONS_KEY, JSON.stringify(sessions)],
      [STATS_KEY, JSON.stringify(stats)],
      [PIECE_NAMES_KEY, JSON.stringify(names)],
      [DELETED_PIECE_NAMES_KEY, JSON.stringify(deletedNames)],
    ]);
  });
}

// ── Cumulative Stats ────────────────────────────────────────

export async function getCumulativeStats(): Promise<CumulativeStats> {
  const json = await AsyncStorage.getItem(STATS_KEY);
  return json ? JSON.parse(json) : emptyStats();
}

export async function resetCumulativeStats(): Promise<void> {
  return withStorageLock(async () => {
    await replayPendingWrites();
    await AsyncStorage.setItem(STATS_KEY, JSON.stringify(emptyStats()));
  });
}

// ── Piece Names ─────────────────────────────────────────────

async function getNameList(key: string): Promise<string[]> {
  const json = await AsyncStorage.getItem(key);
  if (!json) return [];
  try {
    const parsed: unknown = JSON.parse(json);
    return isStringArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to parse piece names, returning empty:', e);
    return [];
  }
}

export async function getPieceNames(): Promise<string[]> {
  return getNameList(PIECE_NAMES_KEY);
}

async function getDeletedPieceNames(): Promise<string[]> {
  return getNameList(DELETED_PIECE_NAMES_KEY);
}

export async function addPieceName(name: string): Promise<void> {
  const normalized = normalizePieceName(name);
  if (!normalized) return;
  return withStorageLock(async () => {
    await replayPendingWrites();
    const names = await getPieceNames();
    const rebuilt = rebuildPieceNamesFromSessions([], [...names, normalized]);
    const deletedNames = await getDeletedPieceNames();
    const remainingDeletedNames = deletedNames.filter((n) => n !== normalized);
    if (rebuilt.length !== names.length || rebuilt.some((n, i) => names[i] !== n) ||
        remainingDeletedNames.length !== deletedNames.length) {
      await commitWrites([
        [PIECE_NAMES_KEY, JSON.stringify(rebuilt)],
        [DELETED_PIECE_NAMES_KEY, JSON.stringify(remainingDeletedNames)],
      ]);
    }
  });
}

export async function removePieceName(name: string): Promise<void> {
  return withStorageLock(async () => {
    await replayPendingWrites();
    const names = await getPieceNames();
    const filtered = names.filter((n) => n !== name);
    const deletedNames = rebuildPieceNamesFromSessions([], [...await getDeletedPieceNames(), name]);
    await commitWrites([
      [PIECE_NAMES_KEY, JSON.stringify(filtered)],
      [DELETED_PIECE_NAMES_KEY, JSON.stringify(deletedNames)],
    ]);
  });
}
