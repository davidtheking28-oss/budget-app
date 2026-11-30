export const fmt = n => '₪' + (Math.round(n) + 0).toLocaleString('he-IL');
export const fmtExact = n => '₪' + (Number(n) || 0).toLocaleString('he-IL', { maximumFractionDigits: 2 });
export function parseAmount(value) {
  let text = String(value ?? '').replace(/[₪\s\u200e\u200f]/g, '');
  text = /^-?\d+,\d{1,2}$/.test(text) ? text.replace(',', '.') : text.replace(/,/g, '');
  return /^-?(\d+(\.\d*)?|\.\d+)$/.test(text) ? Number(text) : NaN;
}
