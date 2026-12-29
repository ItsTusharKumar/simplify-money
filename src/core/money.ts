// Money is held as integer minor units (paise, cents) from the moment it is
// read until the moment it is drawn. No floating point rupees anywhere.

const EXPONENT: Record<string, number> = { JPY: 0, KRW: 0, VND: 0, KWD: 3, BHD: 3, OMR: 3 };
const SYMBOL: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£', JPY: '¥' };

export const exponentOf = (currency: string) => EXPONENT[currency] ?? 2;

/** "5464.24" -> 546424, by moving digits rather than multiplying. Null if it is not exact. */
export function decimalToMinor(text: string, exponent = 2): number | null {
  const m = /^\+?(\d+)(?:\.(\d*))?$/.exec(text.trim().replace(/,/g, ''));
  if (!m) return null;
  const fraction = m[2] ?? '';
  if (/[1-9]/.test(fraction.slice(exponent))) return null;
  const minor = Number(m[1] + fraction.slice(0, exponent).padEnd(exponent, '0'));
  return Number.isSafeInteger(minor) ? minor : null;
}

/** 123456789 -> "12,34,56,789": last three digits, then pairs. */
function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const head = digits.slice(0, -3).replace(/\B(?=(\d{2})+$)/g, ',');
  return `${head},${digits.slice(-3)}`;
}

const groupWestern = (digits: string) => digits.replace(/\B(?=(\d{3})+$)/g, ',');

// Written by hand instead of using Intl: grouping then does not depend on which
// locales a particular phone's JS engine was built with.
export function formatMoney(minor: number, currency = 'INR'): string {
  const exponent = exponentOf(currency);
  const digits = String(Math.abs(minor)).padStart(exponent + 1, '0');
  const whole = exponent ? digits.slice(0, -exponent) : digits;
  const fraction = exponent ? `.${digits.slice(-exponent)}` : '';
  const grouped = currency === 'INR' ? groupIndian(whole) : groupWestern(whole);
  return `${minor < 0 ? '−' : ''}${SYMBOL[currency] ?? `${currency} `}${grouped}${fraction}`;
}
