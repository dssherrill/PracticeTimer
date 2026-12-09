import { Section, SessionRecord, SessionStatus } from '../types';
import { createSessionRecord, makeSection, sectionsFromLegacyIntervals } from './sessionNormalization';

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
 * Rebuild a session from an orphaned snapshot (current or legacy format).
 * Returns null when nothing was played, so there is nothing worth recovering.
 */
export function sessionFromSnapshot(snap: any): SessionRecord | null {
  let sections: Section[];

  if (snap.snapshotVersion >= SNAPSHOT_VERSION) {
    sections = [...(snap.sections || [])];
    const currentPlay = Math.round(snap.currentSectionPlay || 0);
    const currentRest = Math.round(snap.currentSectionRest || 0);
    if (currentPlay > 0 || currentRest > 0) {
      sections.push(makeSection(snap.currentPieceName, currentPlay, currentRest));
    }
  } else {
    // The legacy writer kept only finished intervals in `intervals`; the interval in
    // progress (if any) is implied by the status and how far into the session it started.
    const intervals = [...(snap.intervals || [])];
    const activeSeconds = Math.round((snap.elapsedAtSnapshot || 0) - (snap.currentIntervalStart || 0));
    if ((snap.status === 'playing' || snap.status === 'resting') && activeSeconds > 0) {
      intervals.push({ type: snap.status === 'playing' ? 'play' : 'rest', duration: activeSeconds });
    }
    sections = sectionsFromLegacyIntervals(intervals, snap.pairBoundaries);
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
