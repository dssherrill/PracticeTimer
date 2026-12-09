/** Format seconds as HH:MM:SS */
export function formatHMS(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
}

/** Whole-number percentage of play time out of play + rest time (0 when there is no time). */
export function playPercent(playTime: number, restTime: number): number {
  const total = playTime + restTime;
  return total > 0 ? Math.round((playTime / total) * 100) : 0;
}

/** Format seconds as a human-readable string e.g. "1h 23m" or "45m" or "30s" */
export function formatHuman(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  if (s < 60) return `${s}s`;
  const totalMinutes = Math.round(s / 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m}m`;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}
