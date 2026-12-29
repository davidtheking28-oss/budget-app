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

const NO_NAME = new RegExp(`^([א-ת]|\\d+|[ומלבה]{0,2}(${merchantNorm('העברה העברת העברות הע העב ביט bit paybox פייבוקס משיכה משיכת הפקדה הפקדת הפק שיק שיקים זיכוי החזר אינטרנט אפליקציה אפליקציית סלולר סלולרי טלפון נייד מיידית מידית דרך באמצעות בנק בנקט בנקאית כספומט מכשיר מזומן חשבון חשבונות סניף אחר אחרת אל בין כסף כספים הוראת קבע הפועלים פועלים לאומי דיסקונט מזרחי טפחות יהב מרכנתיל בינלאומי').replaceAll(' ', '|')}))$`);

export const isNamelessLine = desc => isGenericLine(desc) && merchantNorm(desc).split(' ').every(word => NO_NAME.test(word));

export function sameChoice(a, b) {
  const name = normalizeDescription(a?.desc);
  return a?.type === b?.type && name.length >= 3 && normalizeDescription(b?.desc) === name && !isNamelessLine(a.desc);
}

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
  [/משיכ.*(מזומנ|בנקט|כספומט)|(^| )כספומט( |$)/, 'מזומן ללא מעקב', 'מזומן ללא מעקב']
];
const TRANSFER = /(^| )(הע|העב|העברה|העברת)( |$)/;
const COMPANY = /בע["״'׳`]{0,2}מ(?![א-ת])/;
const COMPANY_WORDS = /(^| )ו?(שיווק|סחר|יבוא|יצוא|שירותימ|פתרונות|אחזקות|השקעות)(?= |$)/g;
const payee = words => new RegExp(`(^| )[לב]?(${words.split('|').map(merchantNorm).join('|')})( |$)`);
const TRANSFER_LINES = [
  [/(^| )(לבית$|הביתה( |$)|ל?חשבונ ה?(בית|פרטי)( |$)|(משיכת|משכורת) (בעלימ|לבית)( |$))/, null, 'משכורת לחשבון הבית'],
  [payee('עו״ד|עורך דין|עורכת דין|עורכי דין|עורכי הדין|נוטריון|שכר טרחה|שכ״ט|ייעוץ משפטי|יעוץ משפטי'), null, 'ייעוץ משפטי'],
  [payee('רו״ח|רואה חשבון|רואת חשבון|רואי חשבון|יועץ מס|יועצת מס|יועצי מס|הנהלת חשבונות|הנה״ח|מנהלת חשבונות|מנהל חשבונות|דוח שנתי'), null, 'רואה חשבון'],
  [payee('מע״מ|מס ערך מוסף'), null, 'מע״מ'],
  [payee('מס הכנסה|רשות המסים|רשות המיסים|פקיד שומה|מקדמות מס|מקדמת מס|מס חברות'), null, 'מקדמות מס הכנסה'],
  [payee('ביטוח לאומי עובדים|ביטוח לאומי לעובדים|ביטוח לאומי ניכויים'), 'ביטוח לאומי', 'ביטוח לאומי עובדים'],
  [payee('ביטוח לאומי|בטוח לאומי|ב לאומי|המוסד לביטוח לאומי'), 'ביטוח לאומי', 'מקדמות ביטוח לאומי'],
  [payee('שכר לימוד|קורס|מכללה|מכללת|אוניברסיטה|אוניברסיטת|הכשרה|סדנה|סדנת'), 'חינוך, חוגים וקייטנות', 'קורסים מקצועיים'],
  [payee('גננת|ביה״ס|גן ילדים|מעון|פעוטון|משפחתון|צהרון|קייטנה|קייטנת|חוג|חוגים|חוגי|שיעור|שיעורים|שיעורי|מורה|בית ספר|ועד הורים'), 'חינוך, חוגים וקייטנות', null],
  [payee('דמי שכירות|שכירות|בעל הבית|בעלת הבית|בעל הדירה|בעלת הדירה|בעל הנכס'), 'דיור', 'שכירות'],
  [payee('ועד הבית|דמי ועד'), 'ועד בית', 'ועד בית'],
  [payee('ארנונה|עיריית|עירית'), 'ארנונה', 'ארנונה'],
  [payee('חברת החשמל|חברת חשמל|חשבון חשמל'), 'חשמל', 'חשמל'],
  [payee('תאגיד המים|תאגיד מים|חשבון מים'), 'מים וביוב', 'מים וביוב'],
  [payee('סוכן ביטוח|סוכנת ביטוח|סוכנות ביטוח|חברת ביטוח|ביטוח|פוליסה|פוליסת'), 'ביטוחים', 'ביטוחים'],
  [payee('משכ|משכורת|משכורות|שכר|שכר עבודה|עובד|עובדת|עובדים|מפרעה'), null, 'משכורות עובדים'],
  [payee('פרילנסר|פרילנסרית|פרילנסרים|מעצב|מעצבת|גרפיקאי|גרפיקאית|מתכנת|מתכנתת'), null, 'פרילנסרים'],
  [payee('צלם|צלמת|צילום|צילומים'), null, 'צילום'],
  [payee('עורך וידאו|עורכת וידאו|עורך סרטונים|עורכת סרטונים|עריכת וידאו|עריכת סרטונים|עריכת סרטון'), null, 'עריכה'],
  [payee('סיטונאי|סחורה|מלאי|חומרי גלם'), null, 'סחורה'],
  [payee('שיפוצניק|חשמלאי|אינסטלטור|ספק|ספקים|קבלן|קבלנים|קבלן משנה|חשבונית|חשבוניות|משלוחים|שליחויות'), null, 'ספקים'],
  [payee('מוסך|מוסכניק'), 'תיקוני רכב', 'רכב ונסיעות'],
  [payee('מטפלת|בייביסיטר|שמרטפית|שמרטף|עוזרת|עוזרת בית|מנקה'), 'עזרת/שמרטף', null],
  [payee('בית כנסת|בית הכנסת'), 'יהדות/חגים', null],
  [payee('וטרינר|וטרינרית'), 'בעלי חיים', null],
  [payee('קוסמטיקאית|מספרה|ספרית'), 'תספורת וקוסמטיקה', null],
  [payee('דמי כיס'), 'דמי כיס/ילדים', null],
  [payee('מתנה|מתנת|חתונה|בר מצווה|בת מצווה|ברית מילה'), 'מתנות לאירועים ולשמחות', null],
  [payee('תרומה|תרומות|תרומת|עמותה|עמותת'), 'תרומות בהוראת קבע', null],
  [payee('רופא|רופאה|רופא שיניים|רופאת שיניים|מרפאה|מרפאת|פסיכולוג|פסיכולוגית|פיזיותרפיה|פיזיותרפיסט|פיזיותרפיסטית'), 'בריאות', null]
];

function transferCategory(desc, business) {
  const text = merchantNorm(desc);
  const hit = TRANSFER_LINES.find(([pattern]) => pattern.test(text));
  if (hit) return hit[business ? 2 : 1] || 'שונות';
  if (!COMPANY.test(String(desc || ''))) return 'שונות';
  const known = categorizeByDictionary(text.replace(TRANSFER, ' ').replace(COMPANY_WORDS, ' '), 'expense', business);
  return known || (business ? 'ספקים' : 'שונות');
}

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
    if (!business && /שכר לימוד/.test(text)) return 'אחר';
    if (!business && BENEFITS.test(text)) return /ילדימ/.test(text) ? 'קצבת ילדים' : 'קצבאות';
    return null;
  }
  const hit = EXPENSE_LINES.find(([pattern]) => pattern.test(text));
  if (hit) return hit[business ? 2 : 1];
  return TRANSFER.test(text) ? transferCategory(desc, business) : null;
}

const choiceKey = (t, type) => (type === 'income' ? 'i|' : 'e|') + normalizeDescription(t.desc) + (isNamelessLine(t.desc) ? `|${t.date}|${t.amount}` : '');

export function clientChoices(lists) {
  const choices = {};
  for (const t of lists.flat()) {
    if (t?.picked && !t.manual) choices[choiceKey(t, t.type)] = { category: t.excluded ? NOT_COUNTED : t.category, picked: true, ...(t.settled ? { settled: true } : {}) };
  }
  return choices;
}

export function pickCategory(t, type, business, doc, choices = {}) {
  const fallback = type === 'income' ? 'אחר' : 'שונות';
  const chosen = choices[choiceKey(t, type)];
  if (chosen) return chosen;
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

export const isUnidentified = t => !t.manual && !t.excluded && !t.settled && (!t.category || t.category === 'שונות' || (t.type === 'income' && t.category === 'אחר'));

export function applyCategory(tx, { category, picked, settled }) {
  const out = { ...tx, category: category === NOT_COUNTED ? (tx.type === 'income' ? 'אחר' : 'שונות') : category };
  if (category === NOT_COUNTED) out.excluded = true;
  else delete out.excluded;
  if (picked) out.picked = true;
  if (settled) out.settled = true;
  else delete out.settled;
  return out;
}
