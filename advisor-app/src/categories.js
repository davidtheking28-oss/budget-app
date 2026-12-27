export const EXPENSE_CATS = ['מזון לבית','אוכל בחוץ ובילויים','פארם','דלק וחניה','מתנות לאירועים ולשמחות','ביגוד והנעלה','תחב״צ','כבישי אגרה','תספורת וקוסמטיקה','תחביבים','סיגריות','חופשה/טיול','עזרת/שמרטף','תיקוני רכב','בריאות','בעלי חיים','דמי כיס/ילדים','יהדות/חגים','ביטוח לאומי','ליווי פיננסי','שונות'];
export const FIXED_CATS = ['דיור','ועד בית','גז','ארנונה','מים וביוב','חשמל','תרומות בהוראת קבע','חינוך, חוגים וקייטנות','ביטוחים','הוראת קבע לחסכון','ריבית על המינוס','עמלת פעולות בערוץ ישיר','עמלת SMS','דמי כרטיס אשראי','החזר הלוואות + חיוב קבוע','עסקאות בתשלומים','מנויים ושירותים'];
export const BUDGET_CATS = [...EXPENSE_CATS, ...FIXED_CATS.filter(c => !EXPENSE_CATS.includes(c))];
export const INCOME_CATS = ['שכר','שכר בן/בת זוג','פרילנס','קצבת ילדים','קצבאות','הכנסה מנכס','מזונות','מתנות','השקעות','אחר'];
// business mode uses its own taxonomy in the client app (EXPENSE_CATS_BUSINESS /
// INCOME_CATS_BUSINESS in index.html) — keep these in step with it
export const EXPENSE_CATS_BUSINESS = ['סחורה','קידום ממומן','צרכי משרד','קמפיינים','שיווק','ספקים','משכורות עובדים','פרילנסרים','צילום','עריכה','ביטוח לאומי עובדים','מזומן ללא מעקב','ביט ללא מעקב','קורסים מקצועיים','רכב ונסיעות','אירוח ופגישות','ייעוץ משפטי','קידום ממומן - חשבון בית','סחורה - חשבון בית','פרילנסרים - חשבון בית','שונות עסק - חשבון בית','ליווי פיננסי','שונות'];
export const INCOME_CATS_BUSINESS = ['סליקה','העברות','ביט','הפקדות מזומן','אחר'];
export const FIXED_CATS_BUSINESS = ['משכורת לחשבון הבית','שכירות','ועד בית','חשמל','מים וביוב','ארנונה','גז','עמלות וריביות בנקים','ביטוחים','מנויים ושירותים','הוצאות שנתיות (חלק חודשי)','רואה חשבון','מקדמות ביטוח לאומי','מקדמות מס הכנסה','מע״מ','החזר הלוואות + חיוב קבוע','עסקאות בתשלומים','הוראת קבע לחסכון','ליווי פיננסי'];
export const HOME_CATS_BUSINESS = ['קידום ממומן - חשבון בית','סחורה - חשבון בית','פרילנסרים - חשבון בית','שונות עסק - חשבון בית'];
export const fixedBaseFor = mode => (mode === 'business' ? FIXED_CATS_BUSINESS : FIXED_CATS);

export const catLabel = c => c === 'הוראת קבע לחסכון' ? 'חיסכון והשקעות' : c;
export function withCustomCats(list, settings) {
  const custom = [...new Set((settings?.customCats || []).filter(c => typeof c === 'string' && c && !list.includes(c)))];
  return custom.length ? [...list.slice(0, -1), ...custom, list[list.length - 1]] : list;
}
export function fixedCatsFor(data) {
  return [...new Set([...fixedBaseFor(data?.businessMode ? 'business' : 'personal'), ...(data?.settings?.customFixedCats || []), ...(data?.fixed_expenses || []).map(row => row.id)])].filter(category => typeof category === 'string' && category);
}
export function expenseCatsFor(mode, data) {
  const fixed = new Set(fixedCatsFor(data));
  const base = mode === 'business' ? EXPENSE_CATS_BUSINESS : EXPENSE_CATS;
  const customCats = [...(data?.settings?.customCats || []), ...Object.keys(data?.budgets || {}), ...(data?.transactions || []).filter(row => row.type === 'expense').map(row => row.cat)].filter(category => !fixed.has(category));
  return withCustomCats(base, { customCats }).filter(category => !fixed.has(category));
}
export function transactionCatsFor(mode, data, type) {
  if (type !== 'income') return [...new Set([...expenseCatsFor(mode, data), ...fixedCatsFor(data)])];
  return withCustomCats(incomeCatsFor(mode), { customCats: [...(data?.settings?.customCats || []), ...(data?.transactions || []).filter(row => row.type === 'income').map(row => row.cat)] });
}
export function incomeCatsFor(mode) { return mode === 'business' ? INCOME_CATS_BUSINESS : INCOME_CATS; }
export function budgetCatsFor(mode) { return mode === 'business' ? EXPENSE_CATS_BUSINESS : BUDGET_CATS; }
// Category slices/bars. Kept to the brand's teal-slate family plus two muted
// warm stops so a single large category (housing at 50%+ is typical) never
// shouts over the rest of the dashboard the way the old orange did.
export const CHART_PALETTE = ['#0f766e', '#4fb3a1', '#2a5d8f', '#7aa7d9', '#8a7a4e', '#6b7a83', '#5e6bb3', '#9bb56a'];

// Free-text keys (subscription names, custom asset labels) have no canonical
// position, so they hash into a slot. Eight slots collided constantly — the four
// seeded subscriptions produced only two distinct colours. These sixteen are
// spaced at least 23 ΔE apart, clear at least 4:1 against both the light and the
// dark card surface, and stay at least 20 ΔE away from the green/red status
// colours so a chip never reads as a verdict.
export const HASH_PALETTE = [
  '#777c86', '#d74f26', '#b7674e', '#b16d1f', '#8a7c38', '#668718', '#1a8a92', '#2084b6',
  '#6b77c3', '#6d6de5', '#a853e1', '#ad5dbd', '#d326d9', '#db34a4', '#bd5d86', '#dd3d7d'
];

// A category's colour must be stable everywhere — filtering or re-sorting a list
// must never repaint it. Key the palette on the category's position in the
// canonical arrays, not on its rank in whatever list is being rendered.

export function stableColor(key, order) {
  const k = String(key);
  const i = order ? order.indexOf(k) : -1;
  if (i >= 0) return CHART_PALETTE[i % CHART_PALETTE.length];
  let h = 0;
  for (let j = 0; j < k.length; j++) h = (h * 31 + k.charCodeAt(j)) >>> 0;
  return HASH_PALETTE[h % HASH_PALETTE.length];
}

// Chart.js takes plain colour strings, so it cannot follow CSS variables.
// Read the live computed values instead, and re-read them whenever the theme
// changes (callers key their charts on the theme so this re-runs).
function cssVar(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export function chartTheme() {
  return {
    font: cssVar('--font-body', 'Assistant').split(',')[0].replace(/['"]/g, '').trim(),
    bg: cssVar('--bg', '#eef3f1'),
    surface: cssVar('--surface', '#ffffff'),
    text: cssVar('--text', '#0f231e'),
    text2: cssVar('--text2', '#566963'),
    border: cssVar('--border', 'rgba(15, 35, 30, 0.12)'),
    green: cssVar('--green', '#046b4d'),
    greenHover: cssVar('--green-hover', '#068b62'),
    red: cssVar('--red', '#b02631'),
    redHover: cssVar('--red-hover', '#cd2f3c')
  };
}
