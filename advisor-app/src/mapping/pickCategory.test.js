import { afterEach, describe, it, expect, vi } from 'vitest';
import { CARD_CATEGORY, NOT_COUNTED, applyCategory, clientChoices, isGenericLine, learnScope, pickCategory } from './pickCategory.js';
import { learnCategory } from './learnedCategories.js';

const bank = (desc, type = 'expense', business = false, choices) => pickCategory({ desc, category: null }, type, business, 'bank', choices).category;
afterEach(() => vi.unstubAllGlobals());

describe('statement line classification', () => {
  it.each([
    ['לאומי ויזה', CARD_CATEGORY], ['לאומי למשכנתאות', 'משכנתא'], ['הו"ק הלואה', 'החזר הלוואות + חיוב קבוע'],
    ['רכישת ניירות ערך', 'הוראת קבע לחסכון'], ['הע. אינטרנט', 'שונות'], ['המרת קנ במטח', 'הזמנות מחו״ל'],
    ['משיכה מבנקט', 'מזומן ללא מעקב'], ['העברה בביט', 'ביט ללא מעקב'], ['חברת החשמל', 'חשמל'], ['הרשאה ישראכרט (י)', CARD_CATEGORY], ['אלמוני קופ״ג בע״מ (י)', 'הוראת קבע לחסכון'],
    ['הלוואת ישראכרט', 'החזר הלוואות + חיוב קבוע'], ['החזר הלואת כאל', 'החזר הלוואות + חיוב קבוע'], ['ביטוח משכנתא', 'ביטוחים'], ['דמי ניהול ני"ע', 'עמלת פעולות בערוץ ישיר'], ['העברה-שכר דירה', 'דיור'], ['העברה לועד בית', 'ועד בית'], ['הפק.לפקדון', 'הוראת קבע לחסכון']
  ])('expense %s', (desc, category) => expect(bank(desc)).toBe(category));

  it.each([['בטוח לאומי ח-י', 'קצבאות'], ['משכורת', 'שכר'], ['העמדת הלוואה', NOT_COUNTED], ['מכירת אש כספית ניהול', NOT_COUNTED], ['פדיון פיקדון', NOT_COUNTED], ['פירעון פיקדון', NOT_COUNTED], ['שבירת פק"מ', NOT_COUNTED], ['משיכה מפיקדון', NOT_COUNTED], ['אשראי - העמדה', NOT_COUNTED], ['הלוואות זיכוי', NOT_COUNTED], ['ריבית פיקדון', 'אחר'], ['קצבת נכות', 'קצבאות'], ['הפועלים-ביט', 'אחר']])('income %s', (desc, category) => expect(bank(desc, 'income')).toBe(category));

  it.each([
    ['העברה לעו"ד כהן', 'שונות', 'ייעוץ משפטי'], ['העברה לרו"ח פרץ', 'שונות', 'רואה חשבון'], ['העברה למס הכנסה', 'שונות', 'מקדמות מס הכנסה'], ['העברה למע"מ', 'שונות', 'מע״מ'],
    ['העברה לספק', 'שונות', 'ספקים'], ['העברה לבית כנסת', 'יהדות/חגים', 'שונות'], ['העברה לבית', 'שונות', 'משכורת לחשבון הבית'], ['העברה אלמוני שיווק בע"מ', 'שונות', 'ספקים'], ['העברה משכורת נובמבר', 'שונות', 'משכורות עובדים'], ['העברה לצהרון', 'חינוך, חוגים וקייטנות', 'שונות'],
    ['העברה דמי שכירות', 'דיור', 'שכירות'], ['העברה למשה גולן', 'שונות', 'שונות'], ['העברה לרונית גז', 'שונות', 'שונות'], ['העברה לעודד לוי', 'שונות', 'שונות'], ['העברה באינטרנט', 'שונות', 'שונות']
  ])('transfer %s', (desc, personal, business) => {
    expect(bank(desc)).toBe(personal);
    expect(bank(desc, 'expense', true)).toBe(business);
  });

  it('does not read a tuition refund as salary', () => expect(bank('החזר שכר לימוד', 'income')).toBe('אחר'));

  it('keeps the daily takings of a business as income', () => {
    expect(bank('פדיון יומי', 'income', true)).toBe('סליקה');
  });

  it('uses the branch printed by the card company for an unknown merchant', () => {
    const card = (desc, branch, business) => pickCategory({ desc, branch, category: null }, 'expense', business, 'card').category;
    expect(card('זגוגון', 'מסעדות/קפה', false)).toBe('אוכל בחוץ ובילויים');
    expect(card('זגוגון', 'מכולת/סופר', false)).toBe('מזון לבית');
    expect(card('זגוגון', 'שונות', false)).toBe('שונות');
    expect(card('מכונות דוגמה', 'שונות', false)).toBe('שונות');
  });

  it('remembers what was chosen for this client only', () => {
    const picked = applyCategory({ desc: 'מפייבוקס שלי-י', type: 'income' }, { category: 'פרילנס', picked: true });
    const skipped = applyCategory({ desc: 'העברה מחסכון', type: 'income' }, { category: NOT_COUNTED, picked: true });
    const choices = clientChoices([[picked, skipped]]);
    expect(bank('מפייבוקס שלי-י', 'income', false, choices)).toBe('פרילנס');
    expect(bank('העברה מחסכון', 'income', false, choices)).toBe(NOT_COUNTED);
    expect(bank('מפייבוקס שלי-י', 'income')).toBe('אחר');
    expect(isGenericLine('מפייבוקס שלי-י')).toBe(true);
    expect(isGenericLine('קפה גרג')).toBe(false);
  });

  it('leaves an excluded line out and brings it back', () => {
    const out = applyCategory({ desc: 'x', type: 'income' }, { category: NOT_COUNTED });
    expect(out).toMatchObject({ excluded: true, category: 'אחר' });
    expect(applyCategory(out, { category: 'שכר' }).excluded).toBeUndefined();
  });

  it('keeps personal, business and income learning apart', () => {
    const data = {};
    vi.stubGlobal('localStorage', { getItem: k => data[k] ?? null, setItem: (k, v) => { data[k] = v; } });
    learnCategory('זגוגון', 'ספקים', undefined, learnScope('expense', true));
    learnCategory('זגוגון', 'פרילנס', undefined, learnScope('income', false));
    expect(bank('זגוגון', 'expense', true)).toBe('ספקים');
    expect(bank('זגוגון', 'income')).toBe('פרילנס');
    expect(bank('זגוגון')).toBe('שונות');
  });
});
