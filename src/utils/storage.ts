import AsyncStorage from '@react-native-async-storage/async-storage';
import { SessionRecord, CumulativeStats, DATA_FORMAT_VERSION } from '../types';
import {
  addSessionToStats,
  emptyStats,
  isValidCumulativeStats,
  normalizePieceName,
  normalizeSessionRecord,
  rebuildPieceNamesFromSessions,
  recomputeCumulativeStatsFromSessions,
  sectionsFromLegacyIntervals,
} from './sessionNormalization';

export const SNAPSHOT_KEY = '@PracticeTimer:sessionSnapshot';
const SESSIONS_KEY = '@PracticeTimer:sessions';
const STATS_KEY = '@PracticeTimer:cumulativeStats';
const PIECE_NAMES_KEY = '@PracticeTimer:pieceNames';
const SESSIONS_BACKUP_KEY = '@PracticeTimer:sessionsBackup';
const PENDING_WRITES_KEY = '@PracticeTimer:pendingWrites';

// ── Multi-key commits ───────────────────────────────────────

type KeyValuePair = [string, string];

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

// ── Migration ───────────────────────────────────────────────

/**
 * Bring a stored session up to the current format. Legacy sessions (intervals/pairBoundaries)
 * are converted to sections; anything that already has sections is only normalized and
 * stamped with the current version, so it is never mistaken for a legacy session.
 */
function migrateSession(raw: any): SessionRecord {
  if (raw.formatVersion >= DATA_FORMAT_VERSION || Array.isArray(raw.sections)) {
    const formatVersion = raw.formatVersion >= DATA_FORMAT_VERSION ? raw.formatVersion : DATA_FORMAT_VERSION;
    return normalizeSessionRecord({ ...raw, formatVersion } as SessionRecord);
  }

  return normalizeSessionRecord({
    formatVersion: DATA_FORMAT_VERSION,
    id: raw.id,
    date: raw.date,
    // Totals are derived from the sections by normalizeSessionRecord.
    totalDuration: 0,
    playTime: 0,
    restTime: 0,
    sections: sectionsFromLegacyIntervals(raw.intervals, raw.pairBoundaries),
    notes: raw.notes ?? '',
  });
}

// ── Sessions ────────────────────────────────────────────────

/** True if any stored session lacks a format version or predates the current one. */
function needsMigration(raw: any[]): boolean {
  return raw.some((s) => !s.formatVersion || s.formatVersion < DATA_FORMAT_VERSION);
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

  // Migrate if any session lacks formatVersion
  const sessions = raw.map(migrateSession);
  if (needsMigration(raw)) {
    // Back up before overwriting
    await AsyncStorage.setItem(SESSIONS_BACKUP_KEY, json);
    await AsyncStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
  }

  return sessions;
}

/**
 * Insert a session (or replace the one with the same id) and add its piece names to the
 * saved list. A session that is new to history is also added to the cumulative statistics.
 *
 * Statistics are a running baseline independent of the retained history, so they are only
 * ever incremented here. A session's durations never change after it is created, so
 * re-saving an existing id (renamed sections, notes, a retried recovery) leaves them alone.
 * Only this session's names are added, so names the user deleted from the saved list are
 * not resurrected from historical sessions.
 * Throws if the stored sessions or stats cannot be parsed, leaving them untouched.
 */
export async function saveSessionRecord(session: SessionRecord): Promise<void> {
  await completePendingWrites();
  const json = await AsyncStorage.getItem(SESSIONS_KEY);
  const existing: any[] = json ? JSON.parse(json) : [];
  if (json && needsMigration(existing)) {
    // Back up before the migrated data overwrites the original
    await AsyncStorage.setItem(SESSIONS_BACKUP_KEY, json);
  }
  const sessions = existing.map(migrateSession);

  const normalized = normalizeSessionRecord(session);
  const idx = sessions.findIndex((s) => s.id === normalized.id);
  const isNew = idx < 0;
  if (isNew) {
    sessions.unshift(normalized);
  } else {
    sessions[idx] = normalized;
  }

  const names = rebuildPieceNamesFromSessions([normalized], await getPieceNames());
  const pairs: KeyValuePair[] = [
    [SESSIONS_KEY, JSON.stringify(sessions)],
    [PIECE_NAMES_KEY, JSON.stringify(names)],
  ];
  if (isNew) {
    pairs.push([STATS_KEY, JSON.stringify(addSessionToStats(await getCumulativeStats(), normalized))]);
  }
  await commitWrites(pairs);
}

/** Copy the stored sessions to the backup slot (no-op when there are none). */
export async function backupSessions(): Promise<void> {
  const json = await AsyncStorage.getItem(SESSIONS_KEY);
  if (json) await AsyncStorage.setItem(SESSIONS_BACKUP_KEY, json);
}

export async function getSessionsBackup(): Promise<string | null> {
  return AsyncStorage.getItem(SESSIONS_BACKUP_KEY);
}

export async function restoreSessionsFromBackup(backupJson: string): Promise<void> {
  await AsyncStorage.setItem(SESSIONS_KEY, backupJson);
}

export async function deleteSession(id: string): Promise<void> {
  const sessions = await getSessions();
  const filtered = sessions.filter((s) => s.id !== id);
  await AsyncStorage.setItem(SESSIONS_KEY, JSON.stringify(filtered));
}

export async function deleteAllSessions(): Promise<void> {
  await AsyncStorage.setItem(SESSIONS_KEY, JSON.stringify([]));
}

export async function updateSession(updated: SessionRecord): Promise<void> {
  const sessions = await getSessions();
  const idx = sessions.findIndex((s) => s.id === updated.id);
  if (idx >= 0) {
    sessions[idx] = updated;
    await AsyncStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
  }
}

// ── Backup file ─────────────────────────────────────────────

export interface BackupData {
  sessions: SessionRecord[];
  cumulativeStats: CumulativeStats;
  pieceNames: string[];
  exportedAt: string;
}

export async function createBackup(): Promise<BackupData> {
  await completePendingWrites();
  return {
    sessions: await getSessions(),
    cumulativeStats: await getCumulativeStats(),
    pieceNames: rebuildPieceNamesFromSessions([], await getPieceNames()),
    exportedAt: new Date().toISOString(),
  };
}

function isValidSessionRecord(value: any): boolean {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof value.id === 'string' &&
    typeof value.date === 'string' &&
    !Number.isNaN(Date.parse(value.date)) &&
    Array.isArray(value.sections) &&
    value.sections.every((s: any) => s !== null && typeof s === 'object')
  );
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

/**
 * Replace all sessions, stats and piece names with the given data.
 * The saved piece names are normalized and deduplicated but not merged with names found in
 * the sessions. `cumulativeStats` is restored as given (it is independent of the sessions);
 * only a backup that carries none gets stats computed from its sessions. Everything is
 * validated and prepared before the first write, and written with `commitWrites`, so invalid
 * input or an interrupted write can't leave storage half-replaced.
 */
export async function replaceAllData(
  rawSessions: unknown[],
  pieceNames: unknown,
  cumulativeStats?: unknown,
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
  const sessions = rawSessions.map(migrateSession);
  const stats = cumulativeStats ?? recomputeCumulativeStatsFromSessions(sessions);
  const names = rebuildPieceNamesFromSessions([], pieceNames);

  await completePendingWrites();
  await commitWrites([
    [SESSIONS_KEY, JSON.stringify(sessions)],
    [STATS_KEY, JSON.stringify(stats)],
    [PIECE_NAMES_KEY, JSON.stringify(names)],
  ]);
}

// ── Cumulative Stats ────────────────────────────────────────

export async function getCumulativeStats(): Promise<CumulativeStats> {
  const json = await AsyncStorage.getItem(STATS_KEY);
  return json ? JSON.parse(json) : emptyStats();
}

export async function resetCumulativeStats(): Promise<void> {
  await AsyncStorage.setItem(STATS_KEY, JSON.stringify(emptyStats()));
}

// ── Piece Names ─────────────────────────────────────────────

export async function getPieceNames(): Promise<string[]> {
  const json = await AsyncStorage.getItem(PIECE_NAMES_KEY);
  if (!json) return [];
  try {
    const parsed: unknown = JSON.parse(json);
    return isStringArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to parse piece names, returning empty:', e);
    return [];
  }
}

export async function addPieceName(name: string): Promise<void> {
  const normalized = normalizePieceName(name);
  const names = await getPieceNames();
  const rebuilt = rebuildPieceNamesFromSessions([], [...names, normalized]);
  if (rebuilt.length !== names.length || rebuilt.some((n, i) => names[i] !== n)) {
    await AsyncStorage.setItem(PIECE_NAMES_KEY, JSON.stringify(rebuilt));
  }
}

export async function removePieceName(name: string): Promise<void> {
  const names = await getPieceNames();
  const filtered = names.filter((n) => n !== name);
  await AsyncStorage.setItem(PIECE_NAMES_KEY, JSON.stringify(filtered));
}
