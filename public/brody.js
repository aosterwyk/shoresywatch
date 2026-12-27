/** A small, well-mixed number from a string (FNV-1a with an extra shuffle). */
function hash(text) {
  let h = 2166136261;
  for (const char of text) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

const SECOND_DAY_PERCENT = 15;

/**
 * Brody Watch comes round one random-looking day a month, and now and then a
 * second. Worked out from the date, so every screen agrees and nothing is saved.
 */
export function isBrodyDay(date) {
  const month = `${date.getFullYear()}-${date.getMonth() + 1}`;
  const days = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const first = 1 + (hash(`${month}:first`) % days);
  if (date.getDate() === first) return true;
  if (hash(`${month}:twice`) % 100 >= SECOND_DAY_PERCENT) return false;
  // Picked from the other days, so it never lands on the first one.
  const second = 1 + ((first - 1 + 1 + (hash(`${month}:second`) % (days - 1))) % days);
  return date.getDate() === second;
}
