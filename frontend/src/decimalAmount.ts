/** Exact decimal multiplication for form display; no Number, rounding or unit conversion. */
export function multiplyAmounts(quantity: string, price: string): string | null {
  const pattern = /^[0-9]{1,24}(\.[0-9]{1,30})?$/;
  const q = quantity.trim(),
    p = price.trim();
  if (!pattern.test(q) || !pattern.test(p)) return null;
  const [qi, qf = ''] = q.split('.'),
    [pi, pf = ''] = p.split('.'),
    scale = qf.length + pf.length;
  const digits = (BigInt(qi! + qf) * BigInt(pi! + pf)).toString().padStart(scale + 1, '0');
  if (!scale) return digits;
  const fraction = digits.slice(-scale).replace(/0+$/, '');
  return digits.slice(0, -scale) + (fraction ? '.' + fraction : '');
}
