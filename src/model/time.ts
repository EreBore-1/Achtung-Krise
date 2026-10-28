export const HOURS_PER_DAY = 24;

/** Uhrzeit in 10-Minuten-Schritten, z. B. "06:30 Uhr" */
export function formatClock(hours: number): string {
  const inDay = ((hours % HOURS_PER_DAY) + HOURS_PER_DAY) % HOURS_PER_DAY;
  const h = Math.floor(inDay);
  const m = Math.floor(((inDay - h) * 60) / 10) * 10;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')} Uhr`;
}

/** Tag und Uhrzeit, z. B. "Tag 2, 06:30 Uhr" */
export function formatGameTime(hours: number): string {
  return `Tag ${Math.floor(hours / HOURS_PER_DAY) + 1}, ${formatClock(hours)}`;
}