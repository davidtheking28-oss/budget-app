import { FIXED_CATS } from '../categories.js';

export const SAVINGS_CATEGORY = 'הוראת קבע לחסכון';
export const ANNUAL_CATEGORY = 'הוצאות שנתיות (חלק חודשי)';
export const GUIDANCE_CATEGORY = 'ליווי פיננסי';

const entry = (key, label = key) => ({ key, label });

export const INCOME_TEMPLATE = [
  entry('שכר', 'עבודה גבר'),
  entry('עבודה גבר 2'),
  entry('שכר בן/בת זוג', 'עבודה אישה'),
  entry('עבודה אישה 2'),
  entry('קצבת ילדים'),
  entry('קצבאות', 'קצבאות נוספות'),
  entry('מזונות', 'דמי מזונות'),
  entry('הכנסה מנכס', 'שכר דירה'),
  entry('פרילנס', 'הכנסה מעסק'),
  entry('סיוע מההורים')
];

export const SAVINGS_TEMPLATE = [
  entry(SAVINGS_CATEGORY, 'חיסכון והשקעות')
];

export const FIXED_TEMPLATE = [
  entry('דיור', 'שכר דירה'),
  entry('משכנתא'),
  entry('החזר הלוואות + חיוב קבוע', 'החזר הלוואות'),
  entry('עסקאות בתשלומים', 'תשלומים'),
  entry('ועד בית'),
  entry('גז'),
  entry('ארנונה'),
  entry('מים וביוב'),
  entry('חשמל'),
  entry('חינוך, חוגים וקייטנות', 'חינוך'),
  entry('ביטוחים'),
  entry('מנויים ושירותים', 'מנויים'),
  entry(ANNUAL_CATEGORY),
  entry(GUIDANCE_CATEGORY)
];

export const VARIABLE_TEMPLATE = [
  entry('מזון לבית'),
  entry('אוכל בחוץ ובילויים'),
  entry('תחביבים'),
  entry('פארם'),
  entry('תספורת וקוסמטיקה', 'קוסמטיקה'),
  entry('דלק וחניה'),
  entry('מתנות לאירועים ולשמחות', 'מתנות לאירועים ושוטפות'),
  entry('ביגוד והנעלה'),
  entry('תחב״צ', 'תחבורה'),
  entry('כבישי אגרה'),
  entry('חופשה/טיול', 'חופשות'),
  entry('סיגריות'),
  entry('עזרת/שמרטף', 'עזרה/מטפלת'),
  entry('תיקוני רכב'),
  entry('בריאות'),
  entry('בעלי חיים'),
  entry('דמי כיס/ילדים'),
  entry('עמלות'),
  entry('שונות'),
  entry('ביט ללא מעקב'),
  entry('מזומן ללא מעקב')
];

export const SAVINGS_KEYS = SAVINGS_TEMPLATE.map(t => t.key);
export const FIXED_KEYS = [...new Set([...FIXED_CATS.filter(c => c !== SAVINGS_CATEGORY), ANNUAL_CATEGORY, 'משכנתא', GUIDANCE_CATEGORY])];

const LABELS = Object.fromEntries([...INCOME_TEMPLATE, ...SAVINGS_TEMPLATE, ...FIXED_TEMPLATE, ...VARIABLE_TEMPLATE].map(t => [t.key, t.label]));

export function labelOf(key) { return LABELS[key] || key; }

const LOAN_KEY = 'החזר הלוואות + חיוב קבוע';

export const BUSINESS_INCOME_TEMPLATE = ['סליקה', 'העברות', 'ביט', 'הפקדות מזומן'].map(key => entry(key));

export const BUSINESS_SAVINGS_TEMPLATE = [
  entry(SAVINGS_CATEGORY, 'הוראות קבע לחיסכון')
];

export const SIMULATION_KEYS = ['סימולציה 1 לסגירת הלוואות', 'סימולציה 2 לסגירת הלוואות'];

export const BUSINESS_FIXED_TEMPLATE = [
  entry('משכורת לחשבון הבית'),
  entry('שכירות'),
  entry('ועד בית', 'ועד בית/דמי ניהול'),
  entry('חשמל'),
  entry('מים וביוב', 'מים'),
  entry('ארנונה'),
  entry('גז'),
  entry('עמלות וריביות בנקים'),
  entry('ביטוחים'),
  entry('מנויים ושירותים', 'מנויים'),
  entry(ANNUAL_CATEGORY, 'הוצאות שנתיות'),
  entry('רואה חשבון'),
  entry('מקדמות ביטוח לאומי'),
  entry('מקדמות מס הכנסה'),
  entry('מע״מ'),
  entry(LOAN_KEY, 'החזר הלוואות'),
  entry('עסקאות בתשלומים', 'עסקאות תשלומים'),
  entry(GUIDANCE_CATEGORY),
  ...SIMULATION_KEYS.map(key => entry(key))
];

export const BUSINESS_VARIABLE_TEMPLATE = ['סחורה', 'קידום ממומן', 'צרכי משרד', 'שונות', 'קמפיינים', 'שיווק', 'ספקים', 'משכורות עובדים', 'פרילנסרים', 'צילום', 'עריכה', 'ביטוח לאומי עובדים', 'מזומן ללא מעקב', 'ביט ללא מעקב', 'קורסים מקצועיים', 'רכב ונסיעות', 'אירוח ופגישות', 'ייעוץ משפטי'].map(key => entry(key));

export const BUSINESS_HOME_TEMPLATE = ['קידום ממומן', 'סחורה', 'פרילנסרים', 'שונות עסק'].map(name => entry(name + ' - חשבון בית'));

export const BUSINESS_FIXED_KEYS = BUSINESS_FIXED_TEMPLATE.map(t => t.key);
export const BUSINESS_HOME_KEYS = BUSINESS_HOME_TEMPLATE.map(t => t.key);

const BUSINESS_LABELS = Object.fromEntries([...BUSINESS_SAVINGS_TEMPLATE, ...BUSINESS_FIXED_TEMPLATE].map(t => [t.key, t.label]));

export function businessLabelOf(key) { return BUSINESS_LABELS[key] || key; }
