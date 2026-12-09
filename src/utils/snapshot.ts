import { Section, SessionRecord, SessionStatus } from '../types';
import { createSessionRecord, isValidSection, makeSection } from './sessionNormalization';

export const SNAPSHOT_VERSION = 2;

/** Periodic copy of the live session, used to recover it if the app is terminated. */
export interface SessionSnapshot {
  snapshotVersion: number;
  sessionStartISO: string;
  elapsedAtSnapshot: number;
  playTime: number;
  restTime: number;
  sections: Section[];           // completed sections
  currentSectionPlay: number;
  currentSectionRest: number;
  currentPieceName: string;
  status: SessionStatus;
  currentIntervalStart: number;  // offset in seconds from session start
  lastUpdateEpoch: number;
}

/**
 * Rebuild a session from an orphaned current-format snapshot.
 * Returns null when nothing was played, so there is nothing worth recovering.
 */
export function sessionFromSnapshot(value: unknown): SessionRecord | null {
  if (!value || typeof value !== 'object') throw new Error('Unsupported or invalid session snapshot.');
  const snap = value as Partial<SessionSnapshot>;
  if (typeof snap.snapshotVersion !== 'number' || !Number.isFinite(snap.snapshotVersion) ||
      snap.snapshotVersion < SNAPSHOT_VERSION ||
      !Array.isArray(snap.sections) || !snap.sections.every(isValidSection) ||
      typeof snap.sessionStartISO !== 'string' || Number.isNaN(Date.parse(snap.sessionStartISO)) ||
      typeof snap.currentPieceName !== 'string' ||
      typeof snap.currentSectionPlay !== 'number' || !Number.isFinite(snap.currentSectionPlay) ||
      typeof snap.currentSectionRest !== 'number' || !Number.isFinite(snap.currentSectionRest)) {
    throw new Error('Unsupported or invalid session snapshot.');
  }
  const sections: Section[] = [...snap.sections];
  const currentPlay = Math.round(snap.currentSectionPlay);
  const currentRest = Math.round(snap.currentSectionRest);
  if (currentPlay > 0 || currentRest > 0) {
    sections.push(makeSection(snap.currentPieceName, currentPlay, currentRest));
  }

  if (!sections.some((s) => s.playDuration > 0)) return null;
  // The id comes from the session start so a retried recovery replaces the earlier
  // (possibly partially saved) record instead of adding a duplicate.
  return createSessionRecord(
    snap.sessionStartISO,
    sections,
    '(auto-saved — app was terminated)',
    `recovered-${snap.sessionStartISO}`,
  );
}
