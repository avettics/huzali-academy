/*
 * Money is held as integer minor units (cents) and parsed from strings, so no
 * binary floating point is ever involved.
 */
const HUNDRED = BigInt(100);
const AMOUNT = /^(\d{1,3}(,\d{3})*|\d+)(\.(\d{1,2}))?$/;

/* "9,999", "9999" or "9999.50" -> 999900 / 999950. */
export function parseAmountToMinor(input: string): number {
  const text = input.trim();
  const match = AMOUNT.exec(text);
  if (!match) throw new RangeError(`"${input}" is not a valid amount.`);
  const whole = match[1].replaceAll(",", "");
  const fraction = (match[4] ?? "").padEnd(2, "0");
  const minor = BigInt(whole) * HUNDRED + BigInt(fraction);
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError("Amount is too large.");
  return Number(minor);
}

/* 999900 -> "9999.00" (no grouping, for storage and exchange). */
export function formatMinor(minor: number): string {
  if (!Number.isSafeInteger(minor) || minor < 0) throw new RangeError("Invalid minor amount.");
  const value = BigInt(minor);
  return `${value / HUNDRED}.${(value % HUNDRED).toString().padStart(2, "0")}`;
}

export function sumMinor(amounts: readonly number[]): number {
  const total = amounts.reduce((sum, amount) => sum + BigInt(amount), BigInt(0));
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError("Total is too large.");
  return Number(total);
}
