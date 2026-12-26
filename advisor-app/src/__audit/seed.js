import { EXPENSE_CATS, FIXED_CATS, INCOME_CATS } from '../categories.js';

const pad = n => String(n).padStart(2, '0');
const now = new Date();
const Y = now.getFullYear();
const M = now.getMonth();
const d = day => `${Y}-${pad(M + 1)}-${pad(day)}`;
const iso = daysAgo => new Date(Date.now() - daysAgo * 86400000).toISOString();

const CLIENT_A = '11111111-1111-1111-1111-111111111111';
const CLIENT_B = '22222222-2222-2222-2222-222222222222';
const CLIENT_C = '33333333-3333-3333-3333-333333333333';
const CLIENT_EMPTY = '44444444-4444-4444-4444-444444444444';
const ADVISOR = '99999999-9999-9999-9999-999999999999';

const txSeed = [
  ['expense', EXPENSE_CATS[0], 'סופר יוחננוף — קניות שבועיות גדולות במיוחד', 1240.5, 3],
  ['expense', EXPENSE_CATS[0], 'רמי לוי', 380, 7],
  ['expense', EXPENSE_CATS[1], 'ארוחת ערב במסעדה', 268, 5],
  ['expense', EXPENSE_CATS[1], 'קפה', 22, 6],
  ['expense', EXPENSE_CATS[2], 'סופר פארם', 154.9, 8],
  ['expense', EXPENSE_CATS[3], 'דלק פז', 410, 9],
  ['expense', EXPENSE_CATS[3], 'חניון', 35, 11],
  ['expense', EXPENSE_CATS[5], 'קסטרו', 599, 12],
  ['expense', EXPENSE_CATS[7], 'רב קו', 225, 13],
  ['expense', EXPENSE_CATS[13], 'מרפאת שיניים', 890, 14],
  ['expense', FIXED_CATS[0], 'שכר דירה', 6200, 1],
  ['expense', FIXED_CATS[3], 'ארנונה', 640, 2],
  ['expense', FIXED_CATS[5], 'חשמל', 385, 2],
  ['expense', FIXED_CATS[8], 'ביטוח רכב', 320, 4],
  ['income', INCOME_CATS[0], 'משכורת', 18400, 1],
  ['income', INCOME_CATS[3], 'קצבת ילדים', 620, 1],
  ['income', INCOME_CATS[8], 'דיבידנד', 1150, 10]
];

const transactions = txSeed.map(([type, cat, desc, amount, day], i) => ({
  id: 'tx' + i, type, cat, desc, amount, date: d(day), recurring: false
}));

// previous month, so trend charts have history
const prev = new Date(Y, M - 1, 1);
const prevTx = txSeed.slice(0, 12).map(([type, cat, desc, amount, day], i) => ({
  id: 'ptx' + i, type, cat, desc,
  amount: Math.round(amount * 0.86),
  date: `${prev.getFullYear()}-${pad(prev.getMonth() + 1)}-${pad(day)}`,
  recurring: false
}));

const budgets = {
  [EXPENSE_CATS[0]]: 1500, [EXPENSE_CATS[1]]: 200, [EXPENSE_CATS[2]]: 250,
  [EXPENSE_CATS[3]]: 500, [EXPENSE_CATS[5]]: 400, [EXPENSE_CATS[7]]: 300,
  [EXPENSE_CATS[13]]: 700, [FIXED_CATS[0]]: 6200, [FIXED_CATS[3]]: 700, [FIXED_CATS[5]]: 400
};

const full = {
  user_id: CLIENT_A,
  mortgage_scenario: { financier: 'בנק לדוגמה', propertyValue: 2000000, purchaseType: 'single', tracks: [
    { id: 1, type: 'fixed_unlinked', principal: 600000, annualRate: 4.6, years: 25, anchor: '', margin: 0, rateFrequency: '', rateUpdateDate: '', purpose: 'purchase', amortMethod: 'spitzer' },
    { id: 2, type: 'prime', principal: 400000, annualRate: 6, years: 20, anchor: 'prime', margin: -0.5, rateFrequency: '', rateUpdateDate: '', purpose: 'purchase', amortMethod: 'spitzer' },
    { id: 3, type: 'variable_linked', principal: 300000, annualRate: 3.2, years: 30, anchor: '', margin: 0, rateFrequency: '60', rateUpdateDate: '', purpose: 'any', amortMethod: 'equal_principal' }
  ] },
  // business mode lives in its own nested column in the client app; kept distinct from the
  // personal figures so the advisor's פרטי/עסקי toggle is visibly verifiable
  business: {
    transactions: [
      { id: 'b1', type: 'income', cat: 'הכנסות ממכירות', desc: 'לקוח – ריטיינר', amount: 24000, date: d(2), recurring: false },
      { id: 'b2', type: 'expense', cat: 'מערכות ותוכנה', desc: 'שרתים וכלי פיתוח', amount: 1450, date: d(4), recurring: false },
      { id: 'b3', type: 'expense', cat: 'שיווק ופרסום', desc: 'קמפיין ממומן', amount: 3200, date: d(9), recurring: false },
      { id: 'b4', type: 'expense', cat: 'חשבונאות ומשפטי', desc: 'הנהלת חשבונות', amount: 900, date: d(11), recurring: false }
    ],
    budgets: { 'שיווק ופרסום': 2500, 'מערכות ותוכנה': 2000, 'חשבונאות ומשפטי': 1200 },
    goals: [{ id: 'bg1', name: 'רזרבה תפעולית', target: 50000, saved: 18000, months: 12 }],
    subscriptions: [{ id: 'bs1', name: 'Google Workspace', category: 'תוכנה', amount: 96, cycle: 'monthly', nextDate: d(18), active: true }],
    loans: [],
    payments: [],
    fixed_expenses: [],
    insurances: [{ id: 'bi1', name: 'ביטוח אחריות מקצועית', monthly: 260 }],
    settings: { incomeSources: [{ name: 'ריטיינר קבוע', amount: 24000 }] }
  },
  transactions: [...transactions, ...prevTx],
  budgets,
  goals: [
    { id: 'g1', name: 'חופשה משפחתית ביוון', target: 18000, saved: 7400, months: 10 },
    { id: 'g2', name: 'קרן חירום', target: 60000, saved: 60000, months: 24 },
    { id: 'g3', name: 'החלפת רכב', target: 90000, saved: 3200, months: 36 }
  ],
  subscriptions: [
    { id: 's1', name: 'Netflix', category: 'סטרימינג', amount: 54.9, cycle: 'monthly', nextDate: d(20), active: true },
    { id: 's2', name: 'Spotify Family', category: 'מוזיקה', amount: 32.9, cycle: 'monthly', nextDate: d(24), active: true },
    { id: 's3', name: 'iCloud+ 2TB', category: 'אחסון ענן', amount: 399, cycle: 'annual', nextDate: d(28), active: true },
    { id: 's4', name: 'ChatGPT Plus', category: 'כלי AI', amount: 78, cycle: 'monthly', nextDate: d(15), active: true }
  ],
  loans: [
    { id: 'l1', name: 'משכנתא', lender: 'בנק לאומי', monthly: 4800, remaining: 890000, original: 1100000, rate: 3.9 },
    { id: 'l2', name: 'הלוואת רכב', lender: 'מימון ישיר', monthly: 1250, remaining: 42000, original: 90000, rate: 6.4 }
  ],
  payments: [
    { id: 'p1', name: 'מקרר סמסונג', total: 12, current: 5, amount: 420, currentAnchor: `${Y}-${pad(M + 1)}` },
    { id: 'p2', name: 'מחשב נייד', total: 6, current: 2, amount: 980, currentAnchor: `${Y}-${pad(M + 1)}` }
  ],
  fixed_expenses: [
    { id: FIXED_CATS[0], amount: 6200 },
    { id: FIXED_CATS[3], amount: 640 },
    { id: FIXED_CATS[5], amount: 385 }
  ],
  insurances: [
    { id: 'i1', name: 'ביטוח בריאות משלים', monthly: 310 },
    { id: 'i2', name: 'ביטוח דירה', monthly: 95 }
  ],
  assets: [
    { id: 'a1', name: 'עו״ש לאומי', category: 'עו״ש', amount: 24500 },
    { id: 'a2', name: 'פנסיה מנורה', category: 'קרן פנסיה', amount: 412000 },
    { id: 'a3', name: 'השתלמות אלטשולר', category: 'קרן השתלמות', amount: 168000 },
    { id: 'a4', name: 'דירה ברמת גן', category: 'נדל״ן', amount: 2150000 },
    { id: 'a5', name: 'תיק מניות IBKR', category: 'תיק השקעות', amount: 96000 }
  ],
  settings: { incomeSources: [{ name: 'משכורת', amount: 18400 }, { name: 'שיעורים פרטיים', amount: 450, daily: true }] },
  bank_start: { amount: 8000, month: `${prev.getFullYear()}-${pad(prev.getMonth() + 1)}` },
  updated_at: iso(2),
  updated_by: CLIENT_A
};

const thin = {
  user_id: CLIENT_B,
  transactions: transactions.slice(0, 4),
  budgets: { [EXPENSE_CATS[0]]: 900 },
  goals: [], subscriptions: [], loans: [], payments: [], fixed_expenses: [], insurances: [], assets: [],
  updated_at: iso(28), updated_by: ADVISOR
};

const overspent = {
  user_id: CLIENT_C,
  transactions: transactions.map(t => ({ ...t, amount: t.type === 'expense' ? t.amount * 2.4 : t.amount * 0.5 })),
  budgets,
  goals: [{ id: 'g1', name: 'חיסכון', target: 10000, saved: 250, months: 12 }],
  subscriptions: [], loans: [], payments: [], fixed_expenses: [], insurances: [], assets: [],
  updated_at: iso(1), updated_by: CLIENT_C
};

const economicMapping = {
  id: 'em1',
  advisor_id: ADVISOR,
  client_id: CLIENT_A,
  period_start: `${prev.getFullYear()}-${pad(prev.getMonth() + 1)}-01`,
  period_end: d(28),
  months_covered: 2,
  category_averages: {
    [EXPENSE_CATS[0]]: 1310, [EXPENSE_CATS[1]]: 240, [EXPENSE_CATS[2]]: 155,
    [EXPENSE_CATS[3]]: 410, [EXPENSE_CATS[5]]: 599, [EXPENSE_CATS[13]]: 620
  },
  transactions: [
    { date: d(1), desc: 'משכורת', amount: 14200, type: 'income', category: 'שכר', source_month: `${Y}-${pad(M + 1)}` },
    { date: d(3), desc: 'סופר יוחננוף', amount: 1240.5, type: 'expense', category: EXPENSE_CATS[0], source_month: `${Y}-${pad(M + 1)}` },
    { date: d(7), desc: 'רמי לוי', amount: 380, type: 'expense', category: EXPENSE_CATS[0], source_month: `${Y}-${pad(M + 1)}` },
    { date: d(9), desc: 'חנות לא מוכרת', amount: 120, type: 'expense', category: 'שונות', source_month: `${Y}-${pad(M + 1)}` },
    { date: d(4), desc: 'חדר כושר הולמס', amount: 199, type: 'expense', category: 'תחביבים', source_month: `${Y}-${pad(M + 1)}` },
    { date: d(4), desc: 'חדר כושר הולמס', amount: 199, type: 'expense', category: 'תחביבים', source_month: M === 0 ? `${Y - 1}-12` : `${Y}-${pad(M)}` },
    { date: d(5), desc: 'ארוחת ערב במסעדה', amount: 268, type: 'expense', category: EXPENSE_CATS[1], source_month: `${Y}-${pad(M + 1)}` },
    { date: d(8), desc: 'סופר פארם', amount: 154.9, type: 'expense', category: EXPENSE_CATS[2], source_month: `${Y}-${pad(M + 1)}` },
    { date: d(9), desc: 'דלק פז', amount: 410, type: 'expense', category: EXPENSE_CATS[3], source_month: `${Y}-${pad(M + 1)}` },
    { date: d(12), desc: 'קסטרו', amount: 599, type: 'expense', category: EXPENSE_CATS[5], source_month: `${Y}-${pad(M + 1)}` },
    { date: d(14), desc: 'מרפאת שיניים', amount: 620, type: 'expense', category: EXPENSE_CATS[13], source_month: `${Y}-${pad(M + 1)}` },
    { date: d(15), desc: 'הפקדה לקרן השתלמות', amount: 900, type: 'expense', category: 'הוראת קבע לחסכון', source_month: `${Y}-${pad(M + 1)}` }
  ],
  created_at: iso(20),
  updated_at: iso(2)
};

// a client whose last statement upload failed — exercises the ClientList "העלאה נכשלה" signal
const economicMappingFailed = {
  id: 'em2',
  advisor_id: ADVISOR,
  client_id: CLIENT_C,
  period_start: `${prev.getFullYear()}-${pad(prev.getMonth() + 1)}-01`,
  period_end: d(28),
  months_covered: 1,
  category_averages: {},
  transactions: [],
  last_upload_error: 'דף_חשבון_מרץ.pdf',
  last_upload_at: iso(1),
  created_at: iso(30),
  updated_at: iso(30)
};

export const IDS = { CLIENT_A, CLIENT_B, CLIENT_C, CLIENT_EMPTY, ADVISOR };

// ?data=overflow — the stress scenario: a full roster, very long Hebrew strings,
// and a task list long enough to expose numbering and wrapping problems.
const bulkClients = Array.from({ length: 26 }, (_, i) => ({
  id: 'bulk' + i,
  advisor_id: ADVISOR,
  client_id: 'bulk-client-' + i,
  client_email: i % 4 === 0
    ? `משפחת-אברמוביץ-כהן-לוי-${i}-חשבון-משותף-ארוך-במיוחד@דואר-אלקטרוני-ישראלי.co.il`
    : `client.number.${i}.with.a.fairly.long.local.part@some-provider-domain-${i}.com`,
  status: 'active',
  created_at: iso(i + 1)
}));

const bulkTasks = Array.from({ length: 32 }, (_, i) => ({
  id: 'bt' + i,
  advisor_id: ADVISOR,
  client_id: CLIENT_A,
  title: i % 5 === 0
    ? 'לבדוק מול חברת הביטוח את כפל הכיסויים בפוליסת הבריאות ובפוליסת הסיעוד, ולהכין טבלת השוואה מסודרת עם המלצה סופית ללקוחה לקראת הפגישה הרבעונית הבאה'
    : `משימה מספר ${i + 1} למעקב`,
  due_date: i % 3 === 0 ? d(Math.min(28, (i % 27) + 1)) : null,
  done: i % 7 === 0,
  for_client: i % 4 === 0,
  created_at: iso(i)
}));

export function makeDb(mode) {
  const empty = mode === 'empty';
  const overflow = mode === 'overflow';
  const base = {
    advisors: [{ user_id: ADVISOR }],
    advisor_clients: empty ? [] : [
      { id: 'r1', advisor_id: ADVISOR, client_id: CLIENT_A, client_email: 'yael.abramovich@gmail.com', name: 'יעל אברמוביץ', status: 'active', created_at: iso(90) },
      { id: 'r2', advisor_id: ADVISOR, client_id: CLIENT_B, client_email: 'moshe@example.co.il', status: 'active', created_at: iso(60) },
      { id: 'r3', advisor_id: ADVISOR, client_id: CLIENT_C, client_email: 'a-very-long-client-email-address@some-long-domain-name.com', status: 'active', created_at: iso(30) },
      { id: 'r4', advisor_id: ADVISOR, client_id: CLIENT_EMPTY, client_email: 'new.client@gmail.com', status: 'active', requested_by_client: true, created_at: iso(0) },
      { id: 'r5', advisor_id: ADVISOR, client_id: 'awaiting-accept-user', client_email: 'dana.cohen@gmail.com', invited_email: null, status: 'pending', created_at: iso(2) },
      { id: 'r7', advisor_id: ADVISOR, client_id: 'self-signup-user', client_email: 'ron.levi@gmail.com', status: 'pending', requested_by_client: true, created_at: iso(0) },
      { id: 'r6', advisor_id: ADVISOR, client_id: null, client_email: 'not.signed.up.yet@gmail.com', invited_email: 'not.signed.up.yet@gmail.com', status: 'pending', created_at: iso(1) },
      { id: 'r8', advisor_id: ADVISOR, client_id: null, client_email: '', name: 'יוחאי', phone: '0501234567', background: 'הגיע בהמלצה', status: 'manual', created_at: iso(3) }
    ],
    budget_data: empty ? [] : [full, thin, overspent],
    economic_mappings: empty ? [] : [economicMapping, economicMappingFailed],
    client_documents: empty ? [] : [3, 2, 1].flatMap(back => {
      const m = new Date(Date.now() - 86400000);
      const month = `${new Date(m.getFullYear(), m.getMonth() - back, 1).getFullYear()}-${pad(new Date(m.getFullYear(), m.getMonth() - back, 1).getMonth() + 1)}-01`;
      return back === 1 ? [] : [{ id: 'doc' + back, client_id: CLIENT_EMPTY, kind: 'bank', period_month: month, path: `${CLIENT_EMPTY}/bank/${month.slice(0, 7)}/a.pdf`, file_name: `עובר_ושב_${month.slice(0, 7)}.pdf`, created_at: iso(1) }, ...(back === 2 ? [{ id: 'docRemoved', client_id: CLIENT_EMPTY, kind: 'credit', period_month: month, path: `${CLIENT_EMPTY}/credit/${month.slice(0, 7)}/b.pdf`, file_name: `אשראי_${month.slice(0, 7)}.pdf`, created_at: iso(2), removed_at: iso(1) }] : [])];
    }),
    advisor_invites: empty ? [] : [
      { id: 'inv1', advisor_id: ADVISOR, token: 'AbCdEfGhIjKlMn', name: 'יוחאי כהן', phone: '050-448-7878', client_id: null, signed_up_at: null, created_at: iso(2) },
      { id: 'inv2', advisor_id: ADVISOR, token: 'BbCdEfGhIjKlMn', name: 'רון לוי', phone: '052-111-2233', client_id: 'self-signup-user', signed_up_at: iso(0), created_at: iso(1) },
      { id: 'inv3', advisor_id: ADVISOR, token: 'CbCdEfGhIjKlMn', name: 'דנה לוי', phone: null, client_id: CLIENT_EMPTY, signed_up_at: iso(3), created_at: iso(4) }
    ],
    client_agreements: empty ? [] : [{
      id: '5b1f6a3e-0c1d-4e57-9a0a-2f5b3c1d9e11', user_id: CLIENT_EMPTY, email: 'new.client@gmail.com', full_name: 'דנה לוי', national_id: '000000018', birth_date: '1990-01-31',
      address: 'הרצל 1, תל אביב', phone: '050-1234567', version: '2026-11-draft', body: 'הסכם התקשרות\n\n1. היקף השירות\nנותן השירות מלווה את הלקוח בניהול התקציב.\n\n3. אחריות והסתמכות\nכל החלטה כספית היא באחריות הלקוח.',
      body_sha256: 'a3f1c2d4e5b60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90', confirmed_clauses: ['scope', 'liability'],
      signature_png: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      presented_at: iso(3), presented_ip: '87.71.32.169', presented_user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/605.1.15',
      signed_at: iso(3), signed_ip: '87.71.32.169', signed_user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/605.1.15',
      record_sha256: '9e8d7c6b5a49382716f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a09f'
    }],
    advisor_notes: empty ? [] : [
      { id: 'n1', advisor_id: ADVISOR, client_id: CLIENT_A, body: 'הלקוחה מעוניינת להגדיל הפרשה לפנסיה ב-2% החל מהרבעון הבא. לבדוק השלכות מס.', for_client: false, created_at: iso(5) },
      { id: 'n2', advisor_id: ADVISOR, client_id: CLIENT_A, body: 'שיחת טלפון קצרה.', for_client: false, created_at: iso(20) }
    ],
    advisor_tasks: empty ? [] : [
      { id: 't1', advisor_id: ADVISOR, client_id: CLIENT_A, title: 'לשלוח דוח רבעוני', due_date: d(Math.min(28, now.getDate() + 3)), done: false, for_client: false, created_at: iso(4) },
      { id: 't2', advisor_id: ADVISOR, client_id: CLIENT_A, title: 'להשוות מסלולי משכנתא מול שלושה בנקים ולחזור עם המלצה', due_date: d(Math.max(1, now.getDate() - 2)), done: false, for_client: false, created_at: iso(9) },
      { id: 't3', advisor_id: ADVISOR, client_id: CLIENT_A, title: 'לעדכן תקציב מזון', due_date: null, done: true, for_client: true, created_at: iso(15) },
      { id: 't4', task_kind: 'document', responsible: 'client', advisor_id: ADVISOR, client_id: CLIENT_C, title: 'פגישת חירום', due_date: null, done: false, for_client: false, created_at: iso(2) }
    ],
    advisor_meetings: empty ? [] : [
      { id: 'm1', status: 'pending', advisor_id: ADVISOR, client_id: CLIENT_A, scheduled_at: new Date(Date.now() + 4 * 86400000).toISOString(), notes: 'סקירה רבעונית', for_client: true, created_at: iso(10) },
      { id: 'm3', status: 'pending', requested_by_client: true, advisor_id: ADVISOR, client_id: CLIENT_A, scheduled_at: new Date(new Date().setHours(12, 0, 0, 0)).toISOString(), notes: null, for_client: true, created_at: iso(1) },
      { id: 'm2', advisor_id: ADVISOR, client_id: CLIENT_A, scheduled_at: iso(40), notes: 'פגישת היכרות', summary: 'בדיקת הכנסות והתחייבויות', decisions: 'להשוות מסלולי משכנתא', for_client: true, created_at: iso(45) }
    ],
    advisor_leads: empty ? [] : [
      { id: 'p1', advisor_id: ADVISOR, name: 'משפחת כהן', case_owner: 'דוד', savings_goal: 'קרן חירום', last_meeting: d(Math.max(1, now.getDate() - 27)), next_meeting: d(Math.min(28, now.getDate() + 6)), stage: 'monthly_tracking', created_at: iso(60) },
      { id: 'p2', advisor_id: ADVISOR, name: 'משפחת לוי', case_owner: 'דוד', savings_goal: 'סגירת חובות', last_meeting: d(Math.max(1, now.getDate() - 12)), next_meeting: d(Math.min(28, now.getDate() + 3)), stage: 'building_plan', created_at: iso(40) },
      { id: 'p3', advisor_id: ADVISOR, name: 'עסק — סטודיו נטע', case_owner: 'דוד', savings_goal: 'תזרים עסקי', last_meeting: d(Math.max(1, now.getDate() - 5)), next_meeting: d(Math.min(28, now.getDate() + 1)), stage: 'intro_meeting', created_at: iso(10) },
      { id: 'p4', advisor_id: ADVISOR, name: 'משפחת אברהמי', case_owner: 'דוד', savings_goal: 'חריגת אשראי', last_meeting: d(Math.max(1, now.getDate() - 20)), next_meeting: d(Math.max(1, now.getDate() - 1)), stage: 'needs_attention', created_at: iso(70) }
    ],
    legal_acceptances: [{ id: 1, user_id: ADVISOR, terms_version: '2026-12-07', privacy_version: '2026-12-07', age_18_confirmed: true, accepted_at: iso(30) }],
    advisor_prospects: empty ? [] : [
      { id: 'pr1', advisor_id: ADVISOR, temperature: 'hot', name: 'רונית שלום', phone: '052-7654321', email: 'ronit.shalom@gmail.com', source: 'המלצה', notes: 'רוצה לסדר תקציב משפחתי אחרי שהגיעה להלוואה גדולה', contacted_at: d(Math.max(1, now.getDate() - 3)), follow_up_at: d(Math.max(1, now.getDate() - 1)), status: 'new', created_at: iso(3) },
      { id: 'pr2', advisor_id: ADVISOR, temperature: 'warm', name: 'אורי מזרחי', phone: '050-1112233', email: null, source: 'רשתות חברתיות', notes: 'שאל על ליווי לרכישת דירה', contacted_at: d(Math.max(1, now.getDate() - 9)), follow_up_at: d(Math.min(28, now.getDate() + 4)), status: 'contacted', created_at: iso(9) },
      { id: 'pr3', advisor_id: ADVISOR, temperature: 'cold', name: 'דנה ברק', phone: null, email: 'dana.barak@gmail.com', source: 'אתר', notes: null, contacted_at: d(Math.max(1, now.getDate() - 20)), follow_up_at: null, status: 'converted', created_at: iso(20) },
      { id: 'pr4', advisor_id: ADVISOR, temperature: 'hot', name: 'יעל גולן', phone: '054-9988776', email: 'yael.golan@gmail.com', source: 'המלצה', notes: 'סגרה חבילת ליווי', contacted_at: d(Math.max(1, now.getDate() - 14)), follow_up_at: null, status: 'closed', created_at: iso(14) },
      { id: 'pr5', advisor_id: ADVISOR, temperature: 'warm', name: 'תומר אדרי', phone: '053-4455667', email: 'tomer.adri@gmail.com', source: 'וואטסאפ', notes: null, contacted_at: d(Math.max(1, now.getDate() - 6)), follow_up_at: d(Math.max(1, now.getDate() - 4)), status: 'followup', created_at: iso(6) }
    ],
    households: empty ? [] : [
      { id: 'h1', owner_id: CLIENT_A, owner_email: 'yael.abramovich@gmail.com', member_id: 'partner-of-' + CLIENT_A, member_email: 'partner.abramovich@gmail.com', invite_code: 'USEDUP1', created_at: iso(80) }
    ]
  };
  if (!overflow) return base;
  return {
    ...base,
    advisor_clients: [...base.advisor_clients, ...bulkClients],
    advisor_tasks: [...base.advisor_tasks, ...bulkTasks]
  };
}
