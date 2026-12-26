import MonthNav from '../components/MonthNav.jsx';

const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

export const monthName = index => MONTHS[index];
export const MONTH_NAMES = MONTHS;

export function yearOptions(center = new Date().getFullYear()) {
  return Array.from({ length: 7 }, (_, i) => center - 4 + i);
}

export default function MonthPicker({ year, month, onChange, withMonth = true }) {
  function step(delta) {
    if (!withMonth) { onChange(year + delta, month); return; }
    const total = year * 12 + month + delta;
    onChange(Math.floor(total / 12), ((total % 12) + 12) % 12);
  }
  function reset() {
    const now = new Date();
    onChange(now.getFullYear(), withMonth ? now.getMonth() : month);
  }
  return <MonthNav year={year} month={month} withMonth={withMonth} onChange={step} onReset={reset} />;
}
