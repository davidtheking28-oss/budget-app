import { categorizeByDictionary } from './categorizeDict.js';
import { lookupLearnedCategory, normalizeDescription } from './learnedCategories.js';
import { CARD_CATEGORY, looksLikeCardCharge } from './mappingMath.js';
import { merchantNorm } from './merchants.js';
import { SAVINGS_CATEGORY } from './mappingTemplates.js';

export { CARD_CATEGORY };
export const NOT_COUNTED = 'לא לחשב';

const LOAN = 'החזר הלוואות + חיוב קבוע';
const GENERIC = /(^| )(מ|ל|ב)?(העברה|העברת|הע|העב|ביט|bit|paybox|פייבוקס|משיכה|משיכת|הפקדה|הפקדת|הפק|שיק|שיקימ|זיכוי|החזר)( |$)/;

export const isGenericLine = desc => GENERIC.test(merchantNorm(desc));

export function learnScope(type, business) {
  return (business ? 'b' : '') + (type === 'income' ? 'i' : '');
}

const EXPENSE_LINES = [
  [/ביטוח.*(משכנתא|הלוו?אה)/, 'ביטוחים', 'ביטוחים'],
  [/^(?!.*(sms|הקצאת|כרטיס)).*(^| )(עמ|עמל(ה|ת))( |$)|דמי (ניהול|משמרת) (ניע|ניירות)|שיק חוזר|פנקסי? שיק/, 'עמלת פעולות בערוץ ישיר', 'עמלות וריביות בנקים'],
  [/שכר דירה|(^| )שכד( |$)/, 'דיור', 'שכירות'],
  [/ועד בית/, 'ועד בית', 'ועד בית'],
  [/(^| )ל?(פי?קדונ|פקמ|פתמ|חי?סכונ)( |$)/, SAVINGS_CATEGORY, SAVINGS_CATEGORY],
  [/משכנתא|למשכנתאות/, 'משכנתא', LOAN],
  [/(^| )(ה)?הלוו?א(ה|ת|ות)( |$)/, LOAN, LOAN],
  [/ניירות ערכ|ניע( |$)|קנ[יי]*ת אש |כספית|(^| )קופג( |$)|קופת גמל|השתלמות/, SAVINGS_CATEGORY, SAVINGS_CATEGORY],
  [/המרת .*(מטח|קנ)/, 'הזמנות מחו״ל', 'שונות'],
  [/(^| )(ב|ל|מ)?(ביט|bit|paybox|פייבוקס)( |$)/, 'ביט ללא מעקב', 'ביט ללא מעקב'],
  [/משיכ.*(מזומנ|בנקט|כספומט)|(^| )כספומט( |$)/, 'מזומן ללא מעקב', 'מזומן ללא מעקב'],
  [/(^| )(הע|העב|העברה|העברת)( |$)/, 'שונות', 'שונות']
];
const WALLET_CATS = ['ביט ללא מעקב', 'מזומן ללא מעקב'];
const BRANCHES = [
  [/מכולת|סופר|מזונ|מאפי|קצב|ירקות|משקאות/, 'מזון לבית', 'אירוח ופגישות'],
  [/מסעד|קפה|בילוי|פנאי ובידור/, 'אוכל בחוץ ובילויים', 'אירוח ופגישות'],
  [/פארמ|בית מרקחת|בתי מרקחת/, 'פארם', null],
  [/רפוא|בריאות|אופטיק|שיניימ/, 'בריאות', null],
  [/דלק|אנרגיה|חני/, 'דלק וחניה', 'רכב ונסיעות'],
  [/תחבורה|מונית|מוניות/, 'תחב״צ', 'רכב ונסיעות'],
  [/מוסכ|רכב|צמיגימ/, 'תיקוני רכב', 'רכב ונסיעות'],
  [/ביגוד|הלבשה|אופנה|הנעלה|נעליימ/, 'ביגוד והנעלה', null],
  [/ביטוח/, 'ביטוחים', 'ביטוחים'],
  [/תקשורת|מחשוב/, 'מנויים ושירותים', 'מנויים ושירותים'],
  [/חינוכ|לימוד/, 'חינוך, חוגים וקייטנות', 'קורסים מקצועיים'],
  [/תיירות|נסיעות|תעופה|מלונ/, 'חופשה/טיול', 'רכב ונסיעות'],
  [/קוסמטיק|טיפוח|מספר/, 'תספורת וקוסמטיקה', null],
  [/ספורט|ספרימ|צעצוע/, 'תחביבים', null],
  [/חיות|וטרינר/, 'בעלי חיים', null]
];

export function branchCategory(branch, business) {
  const text = merchantNorm(branch);
  const hit = text && BRANCHES.find(([pattern]) => pattern.test(text));
  return hit ? hit[business ? 2 : 1] : null;
}

const NOT_INCOME = /^(?!.*(ריבית|דיבידנד|פדיונ יומי)).*(הלוו?א(ה|ת|ות)|פי?דיונ|מכיר(ת|ה) (אש( |$)|אגח|ניע|ניירות|מניות|קרנ)|ניע( |$)|כספית|העמדת אשראי|אשראי העמדה|(^| )מ?(פי?קדונ|פקמ|פתמ|חי?סכונ)( |$))/;
const BENEFITS = /בי?טוח לאומי|(^| )ב לאומי|המלל|קצבת|דמי אבטלה/;

export function bankLineCategory(desc, type, business) {
  const text = merchantNorm(desc);
  if (type === 'income') {
    if (NOT_INCOME.test(text)) return NOT_COUNTED;
    if (!business && BENEFITS.test(text)) return /ילדימ/.test(text) ? 'קצבת ילדים' : 'קצבאות';
    return null;
  }
  const hit = EXPENSE_LINES.find(([pattern]) => pattern.test(text));
  return hit ? hit[business ? 2 : 1] : null;
}

const choiceKey = (desc, type) => (type === 'income' ? 'i|' : 'e|') + normalizeDescription(desc);

export function clientChoices(lists) {
  const choices = {};
  for (const t of lists.flat()) {
    if (t?.picked && !t.manual) choices[choiceKey(t.desc, t.type)] = t.excluded ? NOT_COUNTED : t.category;
  }
  return choices;
}

export function pickCategory(t, type, business, doc, choices = {}) {
  const fallback = type === 'income' ? 'אחר' : 'שונות';
  const chosen = choices[choiceKey(t.desc, type)];
  if (chosen) return { category: chosen, picked: true };
  if (doc === 'bank' && looksLikeCardCharge({ desc: t.desc, type })) return { category: CARD_CATEGORY };
  const learned = isGenericLine(t.desc) ? null : lookupLearnedCategory(t.desc, undefined, learnScope(type, business));
  if (learned) return { category: learned };
  const line = bankLineCategory(t.desc, type, business);
  if (line && (doc === 'bank' || WALLET_CATS.includes(line))) return { category: line };
  const fromModel = branchCategory(t.branch, business) || t.category || null;
  const known = categorizeByDictionary(t.desc, type, business);
  if (!business && fromModel === SAVINGS_CATEGORY) return { category: fromModel };
  if (!business && type === 'income') return { category: fromModel || known || fallback };
  return { category: (known !== 'שונות' && known) || fromModel || known || fallback };
}

export function applyCategory(tx, { category, picked }) {
  const out = { ...tx, category: category === NOT_COUNTED ? (tx.type === 'income' ? 'אחר' : 'שונות') : category };
  if (category === NOT_COUNTED) out.excluded = true;
  else delete out.excluded;
  if (picked) out.picked = true;
  return out;
}
