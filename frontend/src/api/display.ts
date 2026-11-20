export const displayValue = (value: unknown): string =>
  value === null || value === undefined || value === '' ? '—' : String(value);
// Add grouping to the displayed decimal string without floating-point conversion or rounding.
export function formatAmount(value: unknown): string {
  const text = displayValue(value);
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) return text;
  const [integer, fraction] = text.split('.');
  return integer!.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction !== undefined ? '.' + fraction : '');
}
