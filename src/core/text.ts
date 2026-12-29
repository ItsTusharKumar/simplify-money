/** "UPI/CHAI POINT" -> "CHAI POINT". The bank's own text stays on the detail screen. */
export function merchantName(raw: string): string {
  return raw.replace(/^(UPI|IMPS|NEFT|RTGS)\/(P2A\/|P2M\/)?/i, '').trim() || raw;
}

/** DINING_OUT -> "Dining out". Works for categories we have never seen. */
export function humanize(code: string | null): string {
  if (!code) return 'Uncategorised';
  const words = code.replace(/_/g, ' ').toLowerCase().trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Ignores case, spacing and punctuation, so "third wave", "h&m" and "राम" all find their rows. */
export const searchKey = (text: string) =>
  text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
