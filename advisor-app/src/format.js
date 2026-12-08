const shekel = (n, options) => (n < 0 ? '‎-₪' : '₪') + Math.abs(n).toLocaleString('he-IL', options);
export const fmt = n => shekel(Math.round(n) + 0);
export const fmtExact = n => shekel(Number(n) || 0, { maximumFractionDigits: 2 });
export function parseAmount(value) {
  let text = String(value ?? '').replace(/[₪\s\u200e\u200f]/g, '');
  text = /^-?\d+,\d{1,2}$/.test(text) ? text.replace(',', '.') : text.replace(/,/g, '');
  return /^-?(\d+(\.\d*)?|\.\d+)$/.test(text) ? Number(text) : NaN;
}
