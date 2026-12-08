const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** Format a date as a FIX UTCTimestamp: YYYYMMDD-HH:MM:SS.sss */
export function toUtcTimestamp(date: Date = new Date()): string {
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}.` +
    pad(date.getUTCMilliseconds(), 3)
  );
}
