const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);
const pad3 = (n: number) => (n < 10 ? `00${n}` : n < 100 ? `0${n}` : `${n}`);

function format(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}-` +
    `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())}.` +
    pad3(date.getUTCMilliseconds())
  );
}

// Messages sent within the same millisecond share a SendingTime, so cache the last one.
let cachedMs = Number.NaN;
let cachedText = '';

/** Format a date as a FIX UTCTimestamp: YYYYMMDD-HH:MM:SS.sss */
export function toUtcTimestamp(date?: Date): string {
  const ms = date === undefined ? Date.now() : date.getTime();
  if (ms !== cachedMs) {
    cachedText = format(date ?? new Date(ms));
    cachedMs = ms;
  }
  return cachedText;
}
