import { CumulativeStats, DATA_FORMAT_VERSION, Section, SessionRecord } from '../types';

const DEFAULT_SECTION_PIECE_NAME = 'Transition';

export function normalizePieceName(name?: string): string {
  const trimmed = (name ?? '').trim();
  if (!trimmed) return DEFAULT_SECTION_PIECE_NAME;

  const compact = trimmed.replace(/\s+/g, ' ');
  const exerciseMatch = compact.match(/^(Schantl|Kopprasch)\s*0*(\d+)$/i);
  if (exerciseMatch) {
    const method = exerciseMatch[1].toLowerCase() === 'schantl' ? 'Schantl' : 'Kopprasch';
    const num = String(parseInt(exerciseMatch[2], 10)).padStart(2, '0');
    return `${method} ${num}`;
  }

  return compact;
}

/** Build a section, omitting `pieceName` when it is empty. */
export function makeSection(pieceName: string | undefined, playDuration: number, restDuration: number): Section {
  return {
    ...(pieceName ? { pieceName } : {}),
    playDuration,
    restDuration,
  };
}

/**
 * Convert legacy `intervals[]` + `pairBoundaries[]` data into sections.
 * Each boundary is the index of the first interval of a section; any interval
 * that is not a 'play' interval counts as rest.
 */
export function sectionsFromLegacyIntervals(intervals: any[] = [], pairBoundaries: number[] = []): Section[] {
  const bounds = [...pairBoundaries].sort((a, b) => a - b);
  if (bounds[0] !== 0) bounds.unshift(0);

  const sections: Section[] = [];
  for (let i = 0; i < bounds.length; i++) {
    const start = bounds[i];
    const end = i + 1 < bounds.length ? bounds[i + 1] : intervals.length;
    if (start >= intervals.length) break;

    let playDuration = 0;
    let restDuration = 0;
    let pieceName: string | undefined;
    for (const interval of intervals.slice(start, end)) {
      if (interval.type === 'play') {
        playDuration += interval.duration;
        if (!pieceName && interval.pieceName) pieceName = interval.pieceName;
      } else {
        restDuration += interval.duration;
      }
    }
    sections.push(makeSection(pieceName, Math.round(playDuration), Math.round(restDuration)));
  }
  return sections;
}

function toWholeSeconds(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.round(num));
}

function normalizeSection(section: Section): Section {
  return {
    pieceName: normalizePieceName(section.pieceName),
    playDuration: toWholeSeconds(section.playDuration),
    restDuration: toWholeSeconds(section.restDuration),
  };
}

function normalizeSections(sections: Section[]): Section[] {
  return sections.map(normalizeSection);
}

function deriveTotalsFromSections(sections: Section[]): {
  playTime: number;
  restTime: number;
  totalDuration: number;
} {
  let playTime = 0;
  let restTime = 0;
  for (const section of sections) {
    playTime += toWholeSeconds(section.playDuration);
    restTime += toWholeSeconds(section.restDuration);
  }

  return {
    playTime,
    restTime,
    totalDuration: playTime + restTime,
  };
}

export function normalizeSessionRecord(session: SessionRecord): SessionRecord {
  const normalizedSections = normalizeSections(session.sections ?? []);
  const totals = deriveTotalsFromSections(normalizedSections);

  return {
    ...session,
    sections: normalizedSections,
    playTime: totals.playTime,
    restTime: totals.restTime,
    totalDuration: totals.totalDuration,
  };
}

/** Create a normalized record (with a fresh id and derived totals) for a finished session. */
export function createSessionRecord(
  date: string,
  sections: Section[],
  notes = '',
  id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
): SessionRecord {
  return normalizeSessionRecord({
    formatVersion: DATA_FORMAT_VERSION,
    id,
    date,
    totalDuration: 0,
    playTime: 0,
    restTime: 0,
    sections,
    notes,
  });
}

export function rebuildPieceNamesFromSessions(
  sessions: SessionRecord[],
  existingPieceNames: string[] = [],
): string[] {
  const names = new Set<string>();

  for (const name of existingPieceNames) {
    names.add(normalizePieceName(name));
  }

  for (const session of sessions) {
    for (const section of (session.sections ?? [])) {
      names.add(normalizePieceName(section.pieceName));
    }
  }

  return [...names].sort((a, b) => a.localeCompare(b));
}

export function emptyStats(): CumulativeStats {
  return {
    allTimeTotalDuration: 0,
    allTimePlayTime: 0,
    allTimeRestTime: 0,
    sessionCount: 0,
    dailyTotals: {},
  };
}

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function isValidCumulativeStats(value: any): value is CumulativeStats {
  return (
    value !== null &&
    typeof value === 'object' &&
    isFiniteNumber(value.allTimeTotalDuration) &&
    isFiniteNumber(value.allTimePlayTime) &&
    isFiniteNumber(value.allTimeRestTime) &&
    isFiniteNumber(value.sessionCount) &&
    value.dailyTotals !== null &&
    typeof value.dailyTotals === 'object' &&
    Object.values(value.dailyTotals).every(
      (d: any) => d !== null && typeof d === 'object' && isFiniteNumber(d.totalDuration) && isFiniteNumber(d.playTime),
    )
  );
}

/**
 * Return the stats with one more session added. Daily totals older than 90 days are dropped.
 * Callers must add each session only once: the stats are a running baseline that is
 * independent of the sessions currently kept in history.
 */
export function addSessionToStats(stats: CumulativeStats, session: SessionRecord): CumulativeStats {
  const normalized = normalizeSessionRecord(session);
  const dayKey = normalized.date.slice(0, 10);
  const day = stats.dailyTotals[dayKey] ?? { totalDuration: 0, playTime: 0 };

  const dailyTotals = {
    ...stats.dailyTotals,
    [dayKey]: {
      totalDuration: day.totalDuration + normalized.totalDuration,
      playTime: day.playTime + normalized.playTime,
    },
  };
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 90);
  const cutoffKey = cutoff.toISOString().slice(0, 10);
  for (const key of Object.keys(dailyTotals)) {
    if (key < cutoffKey) delete dailyTotals[key];
  }

  return {
    allTimeTotalDuration: stats.allTimeTotalDuration + normalized.totalDuration,
    allTimePlayTime: stats.allTimePlayTime + normalized.playTime,
    allTimeRestTime: stats.allTimeRestTime + normalized.restTime,
    sessionCount: stats.sessionCount + 1,
    dailyTotals,
  };
}

/** Build stats from scratch for a set of sessions (e.g. a backup file that carries no stats). */
export function recomputeCumulativeStatsFromSessions(sessions: SessionRecord[]): CumulativeStats {
  return sessions.reduce(addSessionToStats, emptyStats());
}