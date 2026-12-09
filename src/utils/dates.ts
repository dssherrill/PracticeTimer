/** YYYY-MM-DD for a Date in local time. */
export function formatDateKey(d: Date): string {
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

/** Monday = 0 … Sunday = 6 */
export function mondayBasedDay(date: Date): number {
  return (date.getDay() + 6) % 7;
}

/** The Monday on or before the given date (local time). */
export function startOfWeek(date: Date): Date {
  const monday = new Date(date);
  monday.setDate(date.getDate() - mondayBasedDay(date));
  return monday;
}
