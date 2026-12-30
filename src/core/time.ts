// Every date the user sees is a date in India, whatever the phone is set to.
// India has one timezone and no daylight saving, so a fixed offset is exact.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = (n: number) => String(n).padStart(2, '0');

/** Shifted so that the getUTC* methods read as the Indian wall clock. */
const ist = (ms: number) => new Date(ms + IST_OFFSET_MS);

export const monthKey = (ms: number) => ist(ms).toISOString().slice(0, 7);
export const dayKey = (ms: number) => ist(ms).toISOString().slice(0, 10);

export function monthLabel(key: string): string {
  const [year, month] = key.split('-');
  return `${MONTHS[Number(month) - 1]} ${year}`;
}

export const monthShort = (key: string) =>
  `${MONTHS[Number(key.slice(5)) - 1].slice(0, 3)} ’${key.slice(2, 4)}`;

/** addMonths('2026-12', 1) -> '2027-01' */
export function addMonths(key: string, n: number): string {
  const at = Number(key.slice(0, 4)) * 12 + Number(key.slice(5)) - 1 + n;
  return `${Math.floor(at / 12)}-${pad((at % 12) + 1)}`;
}

export function dayLabel(ms: number): string {
  const d = ist(ms);
  return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)}`;
}

export function timeLabel(ms: number): string {
  const d = ist(ms);
  return `${d.getUTCHours() % 12 || 12}:${pad(d.getUTCMinutes())} ${d.getUTCHours() < 12 ? 'am' : 'pm'}`;
}

export const dateTimeLabel = (ms: number) =>
  `${dayLabel(ms)} ${ist(ms).getUTCFullYear()}, ${timeLabel(ms)}`;

/** Accepts ISO strings and epoch seconds (the older records). Null if unreadable. */
export function parseInstant(value: unknown): number | null {
  if (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value))) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return null;
    return n > 1e11 ? n : n * 1000;
  }
  if (typeof value !== 'string') return null;
  // An ISO time with no zone would be read in the phone's zone. The API speaks UTC.
  const zoned = /(Z|[+-]\d{2}:?\d{2})$/i.test(value) ? value : `${value}Z`;
  const ms = Date.parse(zoned);
  return Number.isNaN(ms) ? null : ms;
}
