// All money is handled as integer cents. Convert only at the edges (input/output).
export const toCents = (amount: number) => Math.round(amount * 100);
export const fromCents = (cents: number) => cents / 100;

export function formatMoney(cents: number, symbol = "$") {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents) / 100;
  return `${sign}${symbol}${abs.toFixed(2)}`;
}

// Split `total` across `weights` so the parts sum exactly to `total`.
// The rounding remainder goes to the first bucket.
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0 || total === 0) return weights.map(() => 0);
  const parts = weights.map((w) => Math.floor((total * w) / sum));
  const remainder = total - parts.reduce((a, b) => a + b, 0);
  parts[0] += remainder;
  return parts;
}
