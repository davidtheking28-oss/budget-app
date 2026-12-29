import { useContext, useEffect, useRef, useState } from 'react';
import { Chart as ChartJS, BarElement, ArcElement, CategoryScale, LinearScale, Tooltip, Legend } from 'chart.js';
import { Bar, Doughnut } from 'react-chartjs-2';
import { useEconomicMapping } from './useEconomicMapping.js';
import { computeCategoryAverages, computeCashflowSummary, looksLikeCardCharge, computeExpenseTypeBreakdown, computeMappingRows } from './mappingMath.js';
import { loadCrowd, merchantVoteRows, recurringCharges } from './categorizeDict.js';
import { learnCategory, normalizeDescription, syncLearnedFromAccount } from './learnedCategories.js';
import { NOT_COUNTED, applyCategory, clientChoices, isGenericLine, learnScope } from './pickCategory.js';
import { parseCardRows, readXlsx } from './cardSheet.js';
import { linesOf, parseCardLines } from './cardPdf.js';
import { cardChargesWithoutDetail, checkStatements, combineStatements, countInternal, internalTransfers } from './statementCheck.js';
import { classifier, rowsOfFile } from './statementRows.js';
import { resizeImageToJpeg } from './resizeImage.js';
import { EXPENSE_CATS, INCOME_CATS, chartTheme } from '../categories.js';
import { useClientBudget, BudgetModeContext } from '../budget/useClientBudget.js';
import { addItem } from '../budget/itemHelpers.js';
import { isLoanEnded, localISODate } from '../budget/monthUtils.js';
import MappingTable from './MappingTable.jsx';
import MappingCalculators from './MappingCalculators.jsx';
import { labelOf, SAVINGS_CATEGORY, SAVINGS_KEYS, FIXED_KEYS, INCOME_TEMPLATE, SAVINGS_TEMPLATE, FIXED_TEMPLATE, VARIABLE_TEMPLATE, businessLabelOf, BUSINESS_INCOME_TEMPLATE, BUSINESS_SAVINGS_TEMPLATE, BUSINESS_FIXED_TEMPLATE, BUSINESS_VARIABLE_TEMPLATE, BUSINESS_HOME_TEMPLATE, BUSINESS_FIXED_KEYS, BUSINESS_HOME_KEYS } from './mappingTemplates.js';
import layout from './MappingLayout.module.css';

// The mapping's own savings-transfer category doesn't live in EXPENSE_CATS
// (that's a personal-budget list) — it needs to stay selectable here so a
// transaction the parser tagged this way doesn't fall off the dropdown.
const LOAN_CATEGORY = 'החזר הלוואות + חיוב קבוע';
const INSURANCE_MOVE_CATS = ['ביטוח חובה', 'ביטוח מקיף'];
const FOREIGN_ORDERS_CATEGORY = 'הזמנות מחו״ל';
const MAPPING_EXPENSE_CATS = [...EXPENSE_CATS.slice(0, -1), FOREIGN_ORDERS_CATEGORY, ...FIXED_KEYS.filter(c => !EXPENSE_CATS.includes(c)), 'ביט ללא מעקב', 'מזומן ללא מעקב', 'שונות'];
const INCOME_ADD_CATS = [...INCOME_TEMPLATE.map(t => t.key), ...INCOME_CATS.filter(c => c !== 'אחר' && !INCOME_TEMPLATE.some(t => t.key === c))];
const FIXED_ADD_CATS = [...FIXED_TEMPLATE.map(t => t.key), ...FIXED_KEYS.filter(c => !FIXED_TEMPLATE.some(t => t.key === c))];
const VARIABLE_ADD_CATS = [...VARIABLE_TEMPLATE.map(t => t.key), ...MAPPING_EXPENSE_CATS.filter(c => !FIXED_KEYS.includes(c) && !SAVINGS_KEYS.includes(c) && !VARIABLE_TEMPLATE.some(t => t.key === c))];
const keysOf = template => template.map(t => t.key);
const SETS = {
  personal: {
    labelOf,
    income: INCOME_TEMPLATE, savings: SAVINGS_TEMPLATE, fixed: FIXED_TEMPLATE, variable: VARIABLE_TEMPLATE, home: [],
    fixedKeys: FIXED_KEYS, homeKeys: [],
    incomeAdd: INCOME_ADD_CATS, fixedAdd: FIXED_ADD_CATS, variableAdd: VARIABLE_ADD_CATS,
    incomeCats: INCOME_CATS, expenseCats: MAPPING_EXPENSE_CATS
  },
  business: {
    labelOf: businessLabelOf,
    income: BUSINESS_INCOME_TEMPLATE, savings: BUSINESS_SAVINGS_TEMPLATE, fixed: BUSINESS_FIXED_TEMPLATE, variable: BUSINESS_VARIABLE_TEMPLATE, home: BUSINESS_HOME_TEMPLATE,
    fixedKeys: BUSINESS_FIXED_KEYS, homeKeys: BUSINESS_HOME_KEYS,
    incomeAdd: keysOf(BUSINESS_INCOME_TEMPLATE), fixedAdd: BUSINESS_FIXED_KEYS, variableAdd: keysOf(BUSINESS_VARIABLE_TEMPLATE),
    incomeCats: [...keysOf(BUSINESS_INCOME_TEMPLATE), 'אחר'], expenseCats: [...keysOf(BUSINESS_SAVINGS_TEMPLATE), ...BUSINESS_FIXED_KEYS, ...keysOf(BUSINESS_VARIABLE_TEMPLATE), ...BUSINESS_HOME_KEYS]
  }
};
import { supabase, SUPA_URL } from '../supabaseClient.js';
import Skeleton from '../components/Skeleton.jsx';
import ErrorState from '../components/ErrorState.jsx';
import Button from '../components/Button.jsx';
import DeleteButton from '../components/DeleteButton.jsx';
import CollapsibleSection from '../components/CollapsibleSection.jsx';

ChartJS.register(BarElement, ArcElement, CategoryScale, LinearScale, Tooltip, Legend);
import { toast } from '../toast.js';
import styles from './EconomicMapping.module.css';
import { fmt } from '../format.js';
import Amount from '../components/Amount.jsx';

const MAX_DIM = 1500;
const PHOTO_DIM = 2000;
const MAX_WAITS = 6;

function monthOptions() {
  const now = new Date();
  const opts = [];
  for (let i = 0; i < 12; i++) {
    const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const value = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    opts.push({ value, label: `${dt.getMonth() + 1}/${dt.getFullYear()}` });
  }
  return [{ value: 'auto', label: 'זוהה אוטומטית' }, ...opts];
}

function monthLabel(dateStr) {
  if (!dateStr) return '';
  const [y, m] = dateStr.split('-');
  return `${Number(m)}/${y}`;
}

function dayLabel(date) {
  const [y, m, d] = date.split('-');
  return `${Number(d)}.${Number(m)}.${y.slice(2)}`;
}

function monthEndDate(ym) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m, 0);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// pdfjs-dist is only ever loaded here, on first PDF upload — a static top-level
// import would pay its bundle cost on every load of this lazy-loaded screen.
async function loadPdfjs() {
  const pdfjsLib = await import('pdfjs-dist');
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.mjs?url');
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
  return pdfjsLib;
}

async function openPdf(file) {
  const pdfjsLib = await loadPdfjs();
  return pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
}

async function readCardSheet(file) {
  const result = parseCardRows(await readXlsx(await file.arrayBuffer()));
  if (!result) throw new Error('קובץ האקסל לא נראה כמו פירוט של כרטיס אשראי. אפשר להעלות אותו כתמונה או כ־PDF.');
  return result;
}

async function readCardPdf(doc) {
  const lines = [];
  for (let i = 1; i <= doc.numPages; i++) lines.push(...linesOf((await (await doc.getPage(i)).getTextContent()).items));
  return parseCardLines(lines);
}

async function rasterizePdf(doc, maxDim, indexes, onPage) {
  const pages = [];
  for (const index of indexes) {
    const page = await doc.getPage(index + 1);
    const unscaled = page.getViewport({ scale: 1 });
    const scale = Math.min(3, maxDim / Math.max(unscaled.width, unscaled.height));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    pages.push({ data: dataUrl.split(',')[1], mediaType: 'image/jpeg' });
    onPage(index + 1, doc.numPages);
  }
  return pages;
}

async function uniqueFiles(files) {
  const seen = new Set();
  const out = [];
  for (const file of files) {
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    const key = Array.from(new Uint8Array(digest)).join();
    if (!seen.has(key)) out.push(file);
    seen.add(key);
  }
  return out;
}

const PARSE_ERRORS = {
  rate_limited: 'נשלחו יותר מדי עמודים בזמן קצר. נסה שוב בעוד כעשר דקות.',
  daily_limit: 'מכסת הקריאה היומית של תמונות נגמרה. אפשר להמשיך מחר, או להעלות את הפירוט כקובץ אקסל או PDF.',
  busy: 'שירות הקריאה עמוס כרגע. נסה שוב בעוד כמה דקות.',
  unauthorized: 'פג תוקף ההתחברות. רענן את הדף, התחבר שוב והעלה את הקבצים מחדש.',
  truncated: 'יש בעמוד יותר מדי שורות לקריאה אחת. נסה לפצל את הקובץ או לצלם חצי עמוד בכל פעם.'
};
const STOPPING_ERRORS = ['rate_limited', 'daily_limit', 'unauthorized'];

const parseError = code => Object.assign(new Error(PARSE_ERRORS[code] || 'לא ניתן היה לקרוא את הקובץ כרגע. נסה שוב בעוד כמה דקות.'), { code });

async function callParseStatement(page, monthHint, business, onWait, attempt = 0, waits = 0) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw parseError('unauthorized');
  const res = await fetch(SUPA_URL + '/functions/v1/parse-statement', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
    body: JSON.stringify({ image: page.data, mediaType: page.mediaType, monthHint, business })
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) {
    if (body.retry_after && waits < MAX_WAITS) {
      onWait();
      await new Promise(resolve => setTimeout(resolve, (body.retry_after + 1) * 1000));
      return callParseStatement(page, monthHint, business, onWait, attempt, waits + 1);
    }
    if (attempt < 2 && res.status === 502) {
      await new Promise(resolve => setTimeout(resolve, 4000));
      return callParseStatement(page, monthHint, business, onWait, attempt + 1, waits);
    }
    throw parseError(res.status === 401 ? 'unauthorized' : body.error);
  }
  return body;
}

function errorText(err) {
  const raw = String(err?.message || err);
  if (raw === 'Failed to fetch' || raw.includes('NetworkError')) return 'שגיאת תקשורת, נסה שוב';
  if (err?.name === 'PasswordException') return 'המסמך מוגן בסיסמה. העלה עותק שאינו מוגן בסיסמה.';
  if (err?.name === 'InvalidPDFException' || err?.name === 'MissingPDFException') return 'קובץ המסמך פגום או אינו תקין. נסה להוריד אותו מחדש מהבנק ולהעלות שוב.';
  if (!/[\u0590-\u05ff]/.test(raw)) return 'לא ניתן לעבד את הקובץ. בדוק שהוא נפתח במכשיר ונסה להעלות אותו שוב.';
  return raw;
}

async function readPages(item, pages, business, show, halted) {
  const pdf = item.kind === 'pdf' ? await openPdf(item.file) : null;
  const exact = pdf ? await readCardPdf(pdf) : item.kind === 'sheet' ? await readCardSheet(item.file) : null;
  if (exact) {
    if (exact.needsMonth && item.monthTag === 'auto') throw new Error('בקובץ לא כתוב חודש החיוב. בחר אותו ברשימה שליד שם הקובץ ונסה שוב.');
    pages.set(0, { ...exact, exact: true });
    return null;
  }
  const total = pdf ? pdf.numPages : 1;
  const missing = Array.from({ length: total }, (_, i) => i).filter(i => !pages.has(i));
  if (missing.length && halted.error) return halted.error;
  const images = !missing.length ? [] : pdf
    ? await rasterizePdf(pdf, MAX_DIM, missing, (n, count) => show(`מעבד עמוד ${n}/${count}`))
    : [await resizeImageToJpeg(item.file, PHOTO_DIM)];
  const monthHint = item.monthTag !== 'auto' ? item.monthTag : undefined;
  let failure = null;
  let failedInRow = 0;
  for (const [i, index] of missing.entries()) {
    show(`קורא עמוד ${index + 1}/${total}`);
    try {
      pages.set(index, await callParseStatement(images[i], monthHint, business, () => show(`ממתין לתור לקריאת עמוד ${index + 1}/${total}, לא לסגור את הדף`)));
      failedInRow = 0;
    } catch (err) {
      if (err.code === 'truncated' && total > 1) { pages.set(index, { truncated: true }); continue; }
      failure = err;
      if (STOPPING_ERRORS.includes(err.code)) { halted.error = err; break; }
      if (++failedInRow === 2) break;
    }
  }
  return failure && total > 1 ? new Error(`נקראו ${pages.size} מתוך ${total} עמודים. ${errorText(failure)}`) : failure;
}

const countOf = (n, one, many) => (n === 1 ? one : `${n} ${many}`);

function noticesOf(item, pages, { undated, outside }) {
  const list = [...pages.values()];
  const cut = [...pages].filter(([, r]) => r.truncated).map(([index]) => index + 1);
  const skipped = list.reduce((sum, r) => sum + (r.skipped || 0), 0);
  return [
    cut.length && `עמוד ${cut.join(', ')} לא נקרא כי יש בו יותר מדי שורות. צלם אותו בשני חלקים והוסף אותם.`,
    skipped && `${countOf(skipped, 'שורה אחת לא נוספה', 'שורות לא נוספו')}, כי הסכום במטבע זר או שהסכום או התאריך לא ברורים.`,
    list.some(r => r.offTotal) && 'סכום השורות לא תואם לסך הכול שכתוב בקובץ.',
    undated && `${countOf(undated, 'תנועה אחת לא נוספה', 'תנועות לא נוספו')}, כי לא זוהה להן תאריך. אפשר לבחור חודש לקובץ ולהעלות אותו שוב.`,
    outside && `${countOf(outside, 'תנועה אחת לא נוספה', 'תנועות לא נוספו')}, כי הן מחוץ לחודשים של המסמכים.`
  ].filter(Boolean).map(text => `${item.name}: ${text}`);
}

async function processQueue(queue, setQueue, business, choices, reads, adding) {
  const allTx = [];
  const finalItems = [];
  const notices = [];
  const halted = {};
  for (const item of queue) {
    const show = (status, error = null) => setQueue(q => q.map(x => (x.id === item.id ? { ...x, status, error } : x)));
    show('rasterizing');
    if (!reads.has(item.id)) reads.set(item.id, { pages: new Map(), saved: new Set() });
    const { pages, saved } = reads.get(item.id);
    let failure = null;
    try {
      failure = await readPages(item, pages, business, show, halted);
      const read = rowsOfFile(item, pages, business, choices, adding ? saved : undefined);
      allTx.push(...read.rows);
      notices.push(...noticesOf(item, pages, read));
      if (!failure && ![...pages.values()].some(r => r.transactions?.length || r.skipped)) {
        pages.clear();
        failure = new Error('לא זוהו תנועות בקובץ. בדוק שזה דף חשבון או פירוט אשראי, ושהתמונה ברורה.');
      }
    } catch (err) { failure = err; }
    const status = failure ? 'error' : 'done';
    const error = failure ? errorText(failure) : null;
    show(status, error);
    finalItems.push({ ...item, status, error });
  }
  return { allTx, finalItems, notices };
}

const running = new Set();
const MAX_FILES = 20;

function addFiles(setQueue, fileList, defaultMonth, onDropped, months) {
  const added = Array.from(fileList).map(file => ({
    id: Date.now() + Math.random(),
    file,
    name: file.name,
    kind: file.type === 'application/pdf' ? 'pdf' : /\.xlsx$/i.test(file.name) ? 'sheet' : 'image',
    monthTag: defaultMonth,
    ...(file.docKind ? { docKind: file.docKind } : {}),
    ...(months ? { months } : {}),
    status: 'queued',
    error: null
  }));
  setQueue(q => {
    const room = Math.max(0, MAX_FILES - q.length);
    if (added.length > room && onDropped) onDropped(added.length - room);
    return [...q, ...added.slice(0, room)];
  });
}

// One blue family, darkest for the largest slice and lighter down the ranks, so the ring
// reads as an ordered list. The catch-all "אחר" slice is neutral grey, never a hue.
const DONUT_RAMP = ['#063a75', '#0a55ab', '#0a72de', '#3d92f0', '#6fb0f6', '#9ecbfa', '#cce3fd'];
const DONUT_RAMP_DARK = ['#d6e8fe', '#a9d0fb', '#7db8f8', '#529ff3', '#2b86ea', '#1f6fca', '#1d5cab'];
const DONUT_OTHER = '#8b95a1';
function isDarkSurface(color) {
  const m = String(color).match(/#([0-9a-f]{6})/i);
  const rgb = m ? [0, 2, 4].map(k => parseInt(m[1].slice(k, k + 2), 16)) : (String(color).match(/\d+/g) || [255, 255, 255]).slice(0, 3).map(Number);
  return (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000 < 128;
}
function donutColor(items, i, dark) {
  if (items[i].name === 'אחר') return DONUT_OTHER;
  const ranked = items.filter(x => x.name !== 'אחר').length;
  const step = ranked <= 3 ? 2 : 1;
  const at = Math.min(i * step, DONUT_RAMP.length - 1);
  return dark ? DONUT_RAMP_DARK[at] : DONUT_RAMP[at];
}

const UNCLASSIFIED_GROUPS = [
  { title: 'מהעו״ש', docs: ['bank'] },
  { title: 'מפירוט כרטיסי האשראי', docs: ['card'] },
  { title: 'סוג הדף לא זוהה', docs: [undefined, null] }
];

const monthsLabel = n => (n === 1 ? 'חודש אחד' : `${n} חודשים`);

export default function EconomicMapping({ clientUserId, advisorId }) {
  const mode = useContext(BudgetModeContext);
  const business = mode === 'business';
  const set = SETS[mode];
  const { data, loading, error, save, reload, fetchLatest, markUploadFailure } = useEconomicMapping(clientUserId, advisorId, mode);
  const { data: budgetData, save: saveBudget } = useClientBudget(clientUserId, advisorId);
  const [queue, setQueue] = useState([]);
  const [processing, setProcessing] = useState(false);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [notices, setNotices] = useState([]);
  const [confirmingRestoreIndex, setConfirmingRestoreIndex] = useState(null);
  const [linkForm, setLinkForm] = useState(null);
  const [linking, setLinking] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [flowPeriod, setFlowPeriod] = useState('month');
  const [donutView, setDonutView] = useState('cat');
  const fileInputRef = useRef(null);
  const latest = useRef(data);
  useEffect(() => { latest.current = data; }, [data]);
  const reads = useRef(new Map());
  const partlySaved = useRef(new Set());
  useEffect(() => {
    if (!processing) return;
    const guard = e => e.preventDefault();
    const ask = e => e.detail.pending.push(Promise.resolve(window.confirm('הקבצים עדיין בקריאה. אם תעבור מסך הקריאה תמשיך ברקע, אבל קובץ שלא ייקרא לא יישאר ברשימה. לעבור?')));
    window.addEventListener('beforeunload', guard);
    window.addEventListener('budget:before-navigate', ask);
    return () => {
      window.removeEventListener('beforeunload', guard);
      window.removeEventListener('budget:before-navigate', ask);
    };
  }, [processing]);
  const movingInsurance = useRef(false);
  const autoChecked = useRef(false);
  useEffect(() => {
    if (loading || !data || autoChecked.current) return;
    autoChecked.current = true;
    if (data.skip_auto) save({ ...data, skip_auto: false });
  }, [loading, data, save]);
  const opts = monthOptions();

  // Groups the mapping's recurring loan/savings transactions by description and
  // filters out any whose name already matches an existing loan/asset — only
  // genuinely new recurring items get surfaced for the advisor to act on.
  function recurringCandidates(category, existingNames) {
    if (!data?.transactions) return [];
    const totals = new Map();
    for (const t of data.transactions) {
      if (t.category !== category || t.excluded) continue;
      const key = (t.desc || '').trim() || 'ללא תיאור';
      totals.set(key, (totals.get(key) || 0) + (Number(t.amount) || 0));
    }
    const months = data.months_covered || 1;
    const lowerExisting = existingNames.map(n => (n || '').trim().toLowerCase()).filter(Boolean);
    return [...totals.entries()]
      .map(([desc, total]) => ({ desc, monthly: total / months }))
      .filter(x => !lowerExisting.some(n => x.desc.toLowerCase().includes(n) || n.includes(x.desc.toLowerCase())));
  }

  const manualItems = (data?.transactions || []).filter(t => t.manual);
  const hasStatements = (data?.transactions || []).some(t => !t.manual);

  useEffect(() => {
    const moving = manualItems.filter(t => INSURANCE_MOVE_CATS.includes(t.category));
    if (!data || !budgetData || !moving.length || movingInsurance.current) return;
    movingInsurance.current = true;
    (async () => {
      for (const t of moving) {
        const ok = await addItem(saveBudget, 'insurances', { name: t.category, type: t.category, monthly: Number(t.amount) || 0 });
        if (ok === false) { movingInsurance.current = false; return; }
      }
      await saveManual(manualItems.filter(t => !INSURANCE_MOVE_CATS.includes(t.category)));
      toast('סכומי ביטוח חובה ומקיף הועברו לקטגוריית הביטוחים', 'success');
      movingInsurance.current = false;
    })();
  });

  if (error) return <ErrorState onRetry={reload} />;
  if (loading) {
    return (
      <div>
        <Skeleton height="160px" radius="18px" style={{ marginBottom: 20 }} />
        <Skeleton height="240px" radius="18px" />
      </div>
    );
  }

  async function pickFiles(fileList) {
    if (!fileList?.length) return;
    const picked = Array.from(fileList);
    const files = await uniqueFiles(picked);
    if (files.length < picked.length) toast('קובץ שנבחר פעמיים נוסף פעם אחת', 'success');
    addFiles(setQueue, files, 'auto', dropped => {
      toast(`ניתן להעלות עד ${MAX_FILES} קבצים בבת אחת — ${dropped} קבצים לא נוספו`, 'error');
    });
  }

  async function pickClientDocuments() {
    setLoadingDocs(true);
    const { data: rows, error: err, count } = await supabase.from('client_documents').select('kind, period_month, path, file_name, mime, size', { count: 'exact' }).eq('client_id', clientUserId).is('removed_at', null).order('period_month', { ascending: false }).limit(MAX_FILES);
    const loaded = await Promise.all((rows || []).filter(r => !r.path.includes('..')).map(async r => {
      const { data: blob } = await supabase.storage.from('client-documents').download(r.path);
      return blob ? Object.assign(new File([blob], r.file_name, { type: r.mime || blob.type }), { docKind: r.kind }) : null;
    }));
    setLoadingDocs(false);
    if (err) { toast('לא הצלחנו לטעון את המסמכים, נסה שוב', 'error'); return; }
    if (!rows.length) { toast('הלקוח עוד לא העלה מסמכים', 'error'); return; }
    const readable = loaded.filter(Boolean);
    const files = await uniqueFiles(readable);
    const missing = rows.length - readable.length;
    if (!files.length) { toast('לא הצלחנו לטעון את המסמכים, נסה שוב', 'error'); return; }
    setQueue([]);
    addFiles(setQueue, files, 'auto', null, [...new Set(rows.map(r => r.period_month.slice(0, 7)))]);
    const repeated = readable.length - files.length;
    if (missing) toast(`${countOf(missing, 'מסמך אחד לא נטען', 'מסמכים לא נטענו')}, ${files.length} נטענו`, 'error');
    else if (count > MAX_FILES) toast(`נטענו ${files.length} המסמכים החדשים מתוך ${count}`, 'error');
    else toast(`נטענו ${files.length} מסמכים${repeated ? `, בלי ${repeated} שהועלו פעמיים` : ''}`, 'success');
  }

  function onDrop(e) {
    e.preventDefault();
    if (processing) return;
    pickFiles(e.dataTransfer.files);
  }

  function removeFile(id) {
    setQueue(q => q.filter(x => x.id !== id));
  }

  function setMonthTag(id, value) {
    setQueue(q => q.map(x => (x.id === id ? { ...x, monthTag: value } : x)));
  }

  async function process(choice) {
    if (!queue.length || processing) return;
    const run = clientUserId + mode;
    if (running.has(run)) { toast('הקבצים הקודמים של הלקוח עדיין בקריאה, נסה שוב כשתסתיים', 'error'); return; }
    const continuing = queue.every(x => partlySaved.current.has(x.id));
    if (!choice && !continuing && hasStatements) { setChoosing(true); return; }
    const adding = continuing || choice === 'add';
    setChoosing(false);
    setNotices([]);
    setProcessing(true);
    running.add(run);
    try {
      await syncLearnedFromAccount(supabase);
      await loadCrowd(supabase);
      const choices = clientChoices([...(latest.current?.snapshots || []).map(s => s.transactions || []), latest.current?.transactions || []]);
      const { allTx: parsedTx, finalItems, notices: found } = await processQueue(queue, setQueue, business, choices, reads.current, adding);
      setNotices(found);
      const failed = finalItems.filter(x => x.status === 'error');
      if (!parsedTx.length) {
        toast('לא נוספו תנועות מהקבצים שהועלו', 'error');
        markUploadFailure(failed.map(x => x.name));
        return;
      }
      const { ok: known, row: current } = await fetchLatest();
      if (!known) {
        toast('לא הצלחנו לקרוא את המיפוי השמור, ולכן לא שמרנו. נסה שוב, מה שכבר נקרא לא ייקרא מחדש.', 'error');
        return;
      }
      const before = (current?.transactions || []).filter(t => !t.manual);
      const statementTx = combineStatements(adding ? before : [], parsedTx, classifier(business, choices));
      const allTx = [...statementTx, ...(current?.transactions || []).filter(t => t.manual)];
      const { averages, monthsCovered } = computeCategoryAverages(allTx);
      const months = [...new Set(statementTx.map(t => t.source_month))].sort();
      // archive the mapping being replaced so the advisor can show the client how the
      // numbers moved between statement uploads, months later
      const snapshots = before.length && !continuing
        ? [...(current.snapshots || []), {
            period_start: current.period_start,
            period_end: current.period_end,
            transactions: current.transactions,
            saved_at: current.updated_at || new Date().toISOString()
          }].slice(-12)
        : (current?.snapshots || []);
      const ok = await save({
        period_start: `${months[0]}-01`,
        period_end: monthEndDate(months[months.length - 1]),
        transactions: allTx,
        category_averages: averages,
        months_covered: monthsCovered,
        snapshots,
        // clears any previously-flagged failure the moment a batch fully succeeds
        last_upload_error: failed.length ? failed.map(x => x.name).join(', ') : null,
        last_upload_at: failed.length ? new Date().toISOString() : null
      });
      if (ok === false) return;
      for (const { pages, saved } of reads.current.values()) for (const index of pages.keys()) saved.add(index);
      partlySaved.current = new Set(failed.map(x => x.id));
      const kinds = ['bank', 'card'].map(kind => new Set(parsedTx.filter(t => t.doc === kind).map(t => t.file)).size);
      const skipped = statementTx.filter(t => t.excluded && looksLikeCardCharge(t)).length;
      toast(`המיפוי נשמר. זוהו ${kinds[0]} קובצי עו״ש ו-${kinds[1]} פירוטי אשראי${skipped ? `, ו-${skipped} חיובי אשראי בעו״ש הוחרגו כדי לא לספור פעמיים` : ''}`, 'success');
      // keep failed files visible instead of wiping them along with the successful
      // ones — otherwise a partial-batch failure disappears the moment the save succeeds
      setQueue(failed);
      if (failed.length) toast(`${failed.length} קבצים לא נקראו עד הסוף. לחיצה נוספת על "עבד וחשב מיפוי" תשלים אותם.`, 'error');
      const misses = merchantVoteRows(parsedTx.filter(t => t.doc === 'card' && t.type === 'expense' && t.category === 'שונות' && !isGenericLine(t.desc)), business, null);
      if (misses.length) supabase.from('merchant_votes').upsert(misses, { onConflict: 'user_id,merchant,business', ignoreDuplicates: true }).then(() => {}, () => {});
    } finally {
      running.delete(run);
      setProcessing(false);
    }
  }

  async function saveManual(nextItems) {
    const statementTx = (data?.transactions || []).filter(t => !t.manual);
    const transactions = [...statementTx, ...nextItems];
    const { averages, monthsCovered } = computeCategoryAverages(transactions);
    const now = new Date();
    const fallbackStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    await save({
      ...(data || {}),
      period_start: data?.period_start || fallbackStart,
      period_end: data?.period_end || fallbackStart,
      transactions,
      category_averages: averages,
      months_covered: monthsCovered
    });
  }

  async function resetMapping() {
    if (resetting || !data) return;
    if (!window.confirm('לאפס את כל המיפוי של הלקוח? כל הסכומים, דפי החשבון וההתאמות יימחקו, וגם הסכומים שנמשכים אוטומטית מהתקציב (ביטוחים, מנויים, חינוך ועוד) לא יוצגו. המיפוי הנוכחי יישמר תחת "מיפויים קודמים" וניתן לשחזר אותו משם.')) return;
    setResetting(true);
    const now = new Date();
    const fallbackStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const snapshots = (data.transactions || []).length
      ? [...(data.snapshots || []), {
          period_start: data.period_start,
          period_end: data.period_end,
          transactions: data.transactions,
          saved_at: data.updated_at || new Date().toISOString()
        }].slice(-12)
      : (data.snapshots || []);
    const ok = await save({
      period_start: fallbackStart,
      period_end: fallbackStart,
      transactions: [],
      category_averages: {},
      months_covered: 1,
      hidden_categories: [],
      extra_categories: [],
      category_labels: {},
      skip_auto: true,
      auto_frozen: null,
      last_upload_error: null,
      last_upload_at: null,
      snapshots
    });
    setResetting(false);
    if (ok !== false) {
      setQueue([]);
      partlySaved.current.clear();
      toast('המיפוי אופס', 'success');
    }
  }

  async function restoreAutoAmounts() {
    if (resetting || !data) return;
    setResetting(true);
    const ok = await save({ ...data, skip_auto: false });
    setResetting(false);
    if (ok !== false) toast('הסכומים מהתקציב חזרו למיפוי', 'success');
  }

  async function restoreSnapshot(index, confirmed) {
    if (restoring) return;
    const snap = data.snapshots[index];
    if (!snap) return;
    if (!confirmed) { setConfirmingRestoreIndex(index); return; }
    setConfirmingRestoreIndex(null);
    setRestoring(true);
    const { averages, monthsCovered } = computeCategoryAverages(snap.transactions);
    const archivedCurrent = {
      period_start: data.period_start,
      period_end: data.period_end,
      transactions: data.transactions,
      saved_at: data.updated_at || new Date().toISOString()
    };
    const snapshots = [
      ...data.snapshots.slice(0, index),
      ...data.snapshots.slice(index + 1),
      archivedCurrent
    ].slice(-12);
    const ok = await save({
      period_start: snap.period_start,
      period_end: snap.period_end,
      transactions: snap.transactions,
      category_averages: averages,
      months_covered: monthsCovered,
      snapshots
    });
    setRestoring(false);
    if (ok === false) return;
    partlySaved.current.clear();
    toast('המיפוי שוחזר', 'success');
  }

  async function reassignCategory(index, category) {
    const target = data.transactions[index];
    const merchant = normalizeDescription(target?.desc);
    const same = (t, i) => i === index || (!t.manual && !t.internal && t.type === target?.type && merchant.length >= 3 && normalizeDescription(t.desc) === merchant);
    const transactions = data.transactions.map((t, i) => (same(t, i) ? applyCategory(t, { category, picked: true }) : t));
    const changed = transactions.filter((t, i) => t !== data.transactions[i]).length;
    if (category !== NOT_COUNTED && !isGenericLine(target?.desc)) learnCategory(target?.desc, category, undefined, learnScope(target?.type, business));
    const { averages, monthsCovered } = computeCategoryAverages(transactions);
    const ok = await save({ period_start: data.period_start, period_end: data.period_end, transactions, category_averages: averages, months_covered: monthsCovered });
    if (ok === false) return;
    toast(changed > 1 ? `הקטגוריה עודכנה ב-${changed} תנועות של אותו בית עסק` : 'הקטגוריה עודכנה', 'success');
    if (target?.doc === 'card' && target.type !== 'income' && category !== NOT_COUNTED && !isGenericLine(target.desc)) {
      const votes = merchantVoteRows([target], business, category);
      if (votes.length) supabase.from('merchant_votes').upsert(votes, { onConflict: 'user_id,merchant,business' }).then(() => {}, () => {});
    }
  }

  async function countTransfer(id) {
    const transactions = data.transactions.map(t => (t.internal === id ? { ...countInternal(t), keep_counted: true } : t));
    const { averages, monthsCovered } = computeCategoryAverages(transactions);
    const ok = await save({ period_start: data.period_start, period_end: data.period_end, transactions, category_averages: averages, months_covered: monthsCovered });
    if (ok !== false) toast('שתי התנועות חזרו לחישוב', 'success');
  }

  async function linkToBudget(kind) {
    if (linking) return;
    const amount = parseFloat(linkForm.amount);
    if (!linkForm.name.trim() || !amount || amount <= 0) { toast(kind === 'loan' ? 'הזן שם ויתרה תקינה' : 'הזן שם וסכום תקין', 'error'); return; }
    setLinking(true);
    const ok = kind === 'loan'
      ? await addItem(saveBudget, 'loans', { name: linkForm.name.trim(), remaining: amount, monthly: linkForm.monthly, asOf: localISODate() })
      : await addItem(saveBudget, 'assets', { name: linkForm.name.trim(), category: 'חיסכון', amount });
    setLinking(false);
    if (ok === false) return;
    toast('עודכן בנכסים והתחייבויות', 'success');
    setLinkForm(null);
  }

  const recurringVariable = new Set([...set.variableAdd, 'מנויים ושירותים']);
  const subscriptionCandidates = recurringCharges(
    (data?.transactions || []).filter(t => !t.manual && !t.excluded && t.type === 'expense' && recurringVariable.has(t.category)).map(t => ({ desc: t.desc, amount: t.amount, month: t.source_month })),
    (budgetData?.subscriptions || []).map(s => s.name)
  ).filter(r => !(data?.dismissed_recurring || []).includes(r.key));
  async function addRecurringSubscription(r) {
    const ok = await addItem(saveBudget, 'subscriptions', { name: r.desc, category: 'אחר', amount: r.amount, cycle: 'monthly', nextDate: '', active: true });
    if (ok !== false) toast('נוסף למנויים בתקציב', 'success');
  }
  async function dismissRecurring(r) {
    const ok = await save({ ...data, dismissed_recurring: [...new Set([...(data.dismissed_recurring || []), r.key])] });
    if (ok !== false) toast('לא נציע אותו שוב', 'success');
  }
  const unclassified = (data?.transactions || []).map((t, i) => ({ t, i })).filter(({ t }) => !t.manual && !t.excluded && (!t.category || t.category === 'שונות' || (t.type === 'income' && t.category === 'אחר')));
  const statementCheck = checkStatements(data?.transactions || []);
  const verifiedCard = (data?.transactions || []).filter(t => t.verified);
  const cardLumps = cardChargesWithoutDetail(data?.transactions || []);
  const inexactCharges = (data?.transactions || []).filter(t => t.excluded && t.inexact);
  const notIncome = (data?.transactions || []).map((t, i) => ({ t, i })).filter(({ t }) => !t.manual && t.excluded && !t.internal && !looksLikeCardCharge(t));
  const ownTransfers = internalTransfers(data?.transactions || []);
  const loanCandidates = recurringCandidates(LOAN_CATEGORY, (budgetData?.loans || []).filter(l => !l.closed && !isLoanEnded(l)).map(l => l.name));
  const savingsCandidates = recurringCandidates(SAVINGS_CATEGORY, (budgetData?.assets || []).map(a => a.name));

  // Only meaningful once the advisor has uploaded full bank-account statements
  // (income lines included), not a credit-card-only mapping — those never
  // carry a `type`, so hasIncomeData stays false and this card stays hidden.
  const frozenAuto = data?.auto_frozen || null;
  const autoFixedAmounts = !data?.skip_auto ? (frozenAuto?.amounts || {}) : {};
  const autoDetails = category => frozenAuto?.details?.[category];
  const autoFixedTx = Object.entries(autoFixedAmounts)
    .filter(([cat, amount]) => amount > 0 && set.fixedKeys.includes(cat) && !(data?.transactions || []).some(t => t.category === cat && !t.excluded))
    .map(([category, amount]) => ({ id: 'auto:' + category, auto: true, manual: true, type: 'expense', category, desc: '', amount, date: null, source_month: 'manual' }));
  const mathTransactions = [...(data?.transactions || []), ...autoFixedTx];
  const cashflow = computeCashflowSummary(mathTransactions);
  const mappingRows = computeMappingRows(mathTransactions);
  const savingsRows = mappingRows.expense.filter(r => SAVINGS_KEYS.includes(r.category));
  const customFixed = new Set(manualItems.filter(t => t.fixedCustom).map(t => t.category));
  const fixedRows = mappingRows.expense.filter(r => set.fixedKeys.includes(r.category) || customFixed.has(r.category));
  const homeRows = mappingRows.expense.filter(r => set.homeKeys.includes(r.category));

  const variableRows = mappingRows.expense.filter(r => !SAVINGS_KEYS.includes(r.category) && !set.fixedKeys.includes(r.category) && !customFixed.has(r.category) && !set.homeKeys.includes(r.category));
  const addEntry = (type, extra) => (category, desc, amount) => saveManual([...manualItems, { id: Date.now() + Math.random(), manual: true, type, category, desc, amount, entries: [amount], date: null, source_month: 'manual', ...extra }]);
  const addManual = type => addEntry(type, { monthly: true });
  const addFixed = (category, desc, amount) => addEntry('expense', { monthly: true, ...(set.fixedKeys.includes(category) ? {} : { fixedCustom: true }) })(category, desc, amount);  const setManualAmount = (id, value) => {
    const amount = parseFloat(value);
    if (amount > 0) saveManual(manualItems.map(t => (t.id === id ? { ...t, amount, entries: [amount] } : t)));
    else if (String(value).trim() === '' || amount === 0) saveManual(manualItems.filter(t => t.id !== id));
  };
  const hiddenCats = data?.hidden_categories || [];
  const extraCats = data?.extra_categories || [];
  const saveCats = (hidden_categories, extra_categories) => {
    const now = new Date();
    const fallbackStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    return save({
      ...(data || {}),
      period_start: data?.period_start || fallbackStart,
      period_end: data?.period_end || fallbackStart,
      transactions: data?.transactions || [],
      hidden_categories,
      extra_categories
    });
  };
  const labelsMap = data?.category_labels || {};
  const labelFor = cat => labelsMap[cat] || set.labelOf(cat);
  const reservedNames = [...SAVINGS_KEYS, ...set.variableAdd, ...set.homeKeys, ...set.variable.map(t => t.key)];
  const renameCategory = (cat, name) => {
    const next = { ...labelsMap };
    if (name && name !== set.labelOf(cat)) next[cat] = name;
    else delete next[cat];
    const now = new Date();
    const fallbackStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    return save({
      ...(data || {}),
      period_start: data?.period_start || fallbackStart,
      period_end: data?.period_end || fallbackStart,
      transactions: data?.transactions || [],
      category_labels: next
    });
  };
  const hideCategory = cat => saveCats([...new Set([...hiddenCats, cat])], extraCats.filter(c => c !== cat));
  const addBox = cat => saveCats(hiddenCats.filter(c => c !== cat), [...new Set([...extraCats, cat])]);
  const sumOf = list => list.reduce((a, b) => a + b, 0);
  const topUpManual = (id, value) => saveManual(manualItems.map(t => {
    if (t.id !== id) return t;
    const entries = [...(t.entries || [Number(t.amount) || 0]), value];
    return { ...t, entries, amount: sumOf(entries) };
  }));
  const removeManualEntry = (id, index) => {
    const t = manualItems.find(x => x.id === id);
    if (!t) return;
    const entries = (t.entries || [Number(t.amount) || 0]).filter((_, i) => i !== index);
    if (entries.length === 0) { saveManual(manualItems.filter(x => x.id !== id)); return; }
    saveManual(manualItems.map(x => (x.id === id ? { ...x, entries, amount: sumOf(entries) } : x)));
  };
  const renameManual = (id, name) => saveManual(manualItems.map(t => (t.id === id ? { ...t, name: name || undefined } : t)));
  const deleteManual = id => saveManual(manualItems.filter(t => t.id !== id));
  const deleteManualMany = ids => saveManual(manualItems.filter(t => !ids.includes(t.id)));
  const CT = chartTheme();
  // Prints the amount directly above each bar (like the advisor's Excel reference)
  // instead of leaving it only in the tooltip — no need for readable y-axis numbers then.
  const barValueLabels = {
    id: 'barValueLabels',
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      chart.data.datasets.forEach((dataset, i) => {
        const meta = chart.getDatasetMeta(i);
        meta.data.forEach((bar, j) => {
          const value = dataset.data[j];
          if (value == null) return;
          ctx.save();
          ctx.fillStyle = CT.text;
          ctx.font = '700 15px ' + CT.font;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillText(fmt(value), bar.x, bar.y - 8);
          ctx.restore();
        });
      });
    }
  };
  const donutItems = (() => {
    const avgs = computeCategoryAverages(mathTransactions).averages;
    const cats = Object.keys(avgs).filter(c => avgs[c] > 0).sort((a, b) => avgs[b] - avgs[a]);
    if (!cats.length) return [];
    if (donutView === 'type') {
      return computeExpenseTypeBreakdown(avgs, [...set.fixedKeys, ...customFixed]);
    }
    const top = cats.slice(0, 7).map(c => ({ name: c, value: avgs[c] }));
    const rest = cats.slice(7).reduce((sum, c) => sum + avgs[c], 0);
    return rest > 0 ? [...top, { name: 'אחר', value: rest }] : top;
  })();
  const donutTotal = donutItems.reduce((sum, i) => sum + i.value, 0) || 1;
  const donutData = {
    labels: donutItems.map(i => i.name),
    datasets: [{ data: donutItems.map(i => i.value), backgroundColor: donutItems.map((_, i) => donutColor(donutItems, i, isDarkSurface(CT.surface))), borderColor: CT.surface, borderWidth: 2 }]
  };
  const donutOptions = {
    maintainAspectRatio: false,
    cutout: '62%',
    animation: ChartJS.defaults.animation === false ? false : { duration: 700, easing: 'easeOutQuart' },
    plugins: { legend: { display: false }, tooltip: { displayColors: false, backgroundColor: 'rgba(0,0,0,0.94)', padding: 6,bodyFont: { size: 11 }, callbacks: { title: () => '', label: ctx => [ctx.label, `${fmt(ctx.parsed)} · ${Math.round(ctx.parsed / donutTotal * 100)}%`] } } }
  };
  const periodMul = flowPeriod === 'year' ? 12 : 1;
  const actualChartData = cashflow ? {
    labels: ['הכנסות', 'הוצאות'],
    datasets: [{ data: [cashflow.income * periodMul, cashflow.expense * periodMul], backgroundColor: [CT.green, CT.red], hoverBackgroundColor: [CT.greenHover, CT.redHover], borderRadius: 6, barPercentage: 0.45, categoryPercentage: 0.9 }]
  } : null;
  const actualChartOptions = {
    maintainAspectRatio: false,
    layout: { padding: { top: 28 } },
    animation: ChartJS.defaults.animation === false ? false : { duration: 700, easing: 'easeOutQuart' },
    scales: {
      x: { reverse: true, ticks: { color: CT.text2, font: { family: CT.font, weight: '600' } }, grid: { display: false } },
      y: { display: false, beginAtZero: true, grid: { display: false } }
    },
    plugins: { legend: { display: false }, tooltip: { enabled: false } }
  };

  // compares the oldest archived mapping to the current one, so the advisor can show
  // the client how their cashflow moved between the first upload and now
  const firstSnapshot = data?.snapshots?.length ? data.snapshots[0] : null;
  const firstCashflow = firstSnapshot ? computeCashflowSummary(firstSnapshot.transactions) : null;
  const showComparison = !!(firstCashflow?.hasIncomeData && cashflow?.hasIncomeData);
  const comparisonChartData = showComparison ? {
    labels: [monthLabel(firstSnapshot.period_end), monthLabel(data.period_end)],
    datasets: [
      { label: 'הכנסה חודשית', data: [firstCashflow.income, cashflow.income], backgroundColor: CT.green, borderRadius: 5, hoverBackgroundColor: CT.greenHover, barPercentage: 0.6, categoryPercentage: 0.7 },
      { label: 'הוצאה', data: [firstCashflow.expense, cashflow.expense], backgroundColor: CT.red, borderRadius: 5, hoverBackgroundColor: CT.redHover, barPercentage: 0.6, categoryPercentage: 0.7 }
    ]
  } : null;

  return (
    <div>

      {data?.skip_auto && (
        <div className={styles.resetRow}>
          <span className={styles.resetNote}>הסכומים מהתקציב (הלוואות, תשלומים, ביטוחים, מנויים, חינוך, שנתיות ומשכנתא) מוסתרים כי איפסת את המיפוי.</span>
          <Button variant="ghost" onClick={restoreAutoAmounts} disabled={resetting}>החזר סכומים מהתקציב</Button>
        </div>
      )}

      <div className={layout.tables}>
        <MappingTable onRenameRow={business ? undefined : renameManual} onTopUp={topUpManual} onRemoveEntry={removeManualEntry} title="הכנסות" note="סכום חודשי" descLabel={business ? 'מקור הכנסה' : undefined} allowCustom={!business} quarterManual separateRows showTotal={business} rows={mappingRows.income} template={set.income} addLabel="מקור הכנסה" addCats={set.incomeAdd} hidden={hiddenCats} onHide={hideCategory} labelFor={labelFor} onAdd={addManual('income')} onAmount={setManualAmount} onDelete={deleteManual} onDeleteMany={deleteManualMany} />
        <MappingTable onRenameRow={renameManual} onTopUp={topUpManual} onRemoveEntry={removeManualEntry} title="חסכונות והשקעות" rows={savingsRows} template={set.savings} addLabel="שורה" addCats={SAVINGS_KEYS} hidden={hiddenCats} onHide={hideCategory} labelFor={labelFor} onAdd={addManual('expense')} onAmount={setManualAmount} onDelete={deleteManual} onDeleteMany={deleteManualMany} />
        <MappingTable onRenameRow={renameManual} onTopUp={topUpManual} onRemoveEntry={removeManualEntry} showTotal title="הוצאות חודשיות קבועות" details={autoDetails} rows={fixedRows} template={set.fixed} addLabel="הוצאה קבועה" addCats={set.fixedAdd} allowCustom reservedNames={reservedNames} hidden={hiddenCats} onHide={hideCategory} labelFor={labelFor} onAdd={addFixed} onAmount={setManualAmount} onDelete={deleteManual} onDeleteMany={deleteManualMany} />
        <MappingTable showTotal title="הוצאות חודשיות משתנות" note="סכום חודשי. רק מה שנרשם במחשבון המיפוי מחולק ב-3" rows={variableRows} template={set.variable} addLabel="קטגוריה" addCats={set.variableAdd} allowCustom quarterManual hidden={hiddenCats} onHide={hideCategory} labelFor={labelFor} onAdd={addManual('expense')} onAmount={setManualAmount} onDelete={deleteManual} onDeleteMany={deleteManualMany} />
        {business && <MappingTable showTotal title="הוצאות עסק מהחשבון של הבית" rows={homeRows} template={set.home} addLabel="שורה" addCats={set.homeKeys} onTopUp={topUpManual} onRemoveEntry={removeManualEntry} hidden={hiddenCats} onHide={hideCategory} labelFor={labelFor} onAdd={addManual('expense')} onAmount={setManualAmount} onDelete={deleteManual} onDeleteMany={deleteManualMany} />}
      </div>

      {((data?.transactions || []).length > 0 || autoFixedTx.length > 0) && (
        <div className={styles.resetRow}>
          {((data?.transactions || []).length > 0 || autoFixedTx.length > 0) && <Button variant="ghost" onClick={resetMapping} disabled={resetting}>{resetting ? 'מאפס…' : 'איפוס המיפוי'}</Button>}
        </div>
      )}

      <details className={styles.mappingDetails}>
        <summary><span>מחשבוני הוצאות משתנות</span><small>הזנה ידנית ופירוט לפי קטגוריה</small></summary>
      <MappingCalculators categories={set.variableAdd.slice(0, set.variable.length)} addCats={set.variableAdd} rows={variableRows} hidden={hiddenCats} extra={extraCats} labelFor={labelFor} onRename={renameCategory} onAdd={addEntry('expense')} onDelete={deleteManual} onAddBox={addBox} onRemoveBox={hideCategory} />
      </details>

      <div className={styles.card}>
        <h2 id="mapping-upload" className={styles.cardTitle}>העלאת דפי חשבון</h2>
        <div className={styles.dropZone} onDragOver={e => e.preventDefault()} onDrop={onDrop}>
          <input
            ref={fileInputRef}
            className={styles.fileInput}
            type="file"
            accept="image/*,application/pdf,.xlsx"
            multiple
            onChange={e => { pickFiles(e.target.files); e.target.value = ''; }}
            disabled={processing || queue.length >= MAX_FILES}
          />
          <label
            className={styles.dropLabel}
            role="button"
            tabIndex={processing || queue.length >= MAX_FILES ? -1 : 0}
            onClick={() => !processing && queue.length < MAX_FILES && fileInputRef.current?.click()}
            onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && !processing && queue.length < MAX_FILES) { e.preventDefault(); fileInputRef.current?.click(); } }}
          >
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 15V3M7 8l5-5 5 5" />
              <path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
            </svg>
            <span>גרור עד {MAX_FILES} קבצים, עו״ש ופירוט אשראי של 3 החודשים האחרונים (PDF, אקסל או תמונות), או לחץ לבחירה</span>
            <span className={styles.dropHint}>החודש וסוג הדף מזוהים אוטומטית. אפשר לקבוע חודש ידנית לכל קובץ.</span>
          </label>
        </div>

        {queue.length > 0 && (
          <div className={styles.queue}>
            {queue.map(item => (
              <div key={item.id} className={styles.queueRow}>
                <span className={styles.queueName} title={item.name}>{item.name}</span>
                <select className={styles.monthSelect} aria-label={'חודש המסמך: ' + item.name} value={item.monthTag} onChange={e => setMonthTag(item.id, e.target.value)} disabled={processing}>
                  {opts.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                <span
                  className={styles.statusChip + ' ' + (item.status === 'error' ? styles.statusError : item.status === 'done' ? styles.statusDone : '')}
                  title={item.status === 'error' ? item.error : undefined}
                >
                  {item.status === 'queued' ? 'ממתין'
                    : item.status === 'rasterizing' ? 'ממיר לתמונות'
                    : item.status === 'done' ? 'הושלם'
                    : item.status === 'error' ? 'שגיאה'
                    : item.status}
                </span>
                {!processing && <DeleteButton onClick={() => removeFile(item.id)} />}
                {item.status === 'error' && item.error && <span className={styles.queueErrorMsg}>{item.error}</span>}
              </div>
            ))}
          </div>
        )}

        {notices.length > 0 && (
          <div className={styles.queue} role="status">
            {notices.map(text => <span key={text} className={styles.queueErrorMsg}>{text}</span>)}
          </div>
        )}

        {choosing && (
          <div className={styles.confirmBanner}>
            <span>ללקוח הזה כבר שמור מיפוי מדפי חשבון. להוסיף אליו את הקבצים, או להחליף אותו?</span>
            <div className={styles.confirmBannerActions}>
              <Button onClick={() => process('add')}>להוסיף לקיים</Button>
              <Button variant="ghost" onClick={() => process('replace')}>להחליף את הקיים</Button>
              <Button variant="ghost" onClick={() => setChoosing(false)}>ביטול</Button>
            </div>
          </div>
        )}
        <div className={styles.actions}>
          <Button variant="ghost" onClick={pickClientDocuments} disabled={processing || loadingDocs}>{loadingDocs ? 'טוען…' : 'טען מהמסמכים של הלקוח'}</Button>
          <Button onClick={() => process()} disabled={!queue.length || processing}>{processing ? 'מעבד…' : 'עבד וחשב מיפוי'}</Button>
        </div>
      </div>

      {(verifiedCard.length > 0 || statementCheck.count > 0 || cardLumps.count > 0 || notIncome.length > 0) && (
        <div className={styles.card + ' ' + styles.cardStandalone}>
          <h2 className={styles.cardTitle}>בדיקת דפי החשבון</h2>
          <div className={styles.linkList}>
            {statementCheck.count > 0 && (
              <div className={styles.linkRow}>
                <div>
                  <div className={styles.linkDesc}>{statementCheck.gaps.length ? 'עו״ש: יש פערים ברצף היתרות' : 'עו״ש: כל הסכומים תואמים ליתרות'}</div>
                  {statementCheck.accounts > 1 && <div className={styles.linkMeta}>זוהו {statementCheck.accounts} חשבונות עו״ש, וכל אחד נבדק בנפרד. אם יש רק חשבון אחד, כדאי לבדוק שלא חסרים דפים.</div>}
                  <div className={styles.linkMeta}>{statementCheck.count} תנועות נבדקו, מ־{dayLabel(statementCheck.from)} עד {dayLabel(statementCheck.to)}{statementCheck.unchecked > 0 && `. ${countOf(statementCheck.unchecked, 'תנועה אחת לא נבדקה', 'תנועות לא נבדקו')}, כי אין לידן יתרה`}</div>
                  {statementCheck.firsts.map((first, i) => (
                    <div key={i} className={styles.linkMeta}>בתנועה הראשונה{statementCheck.accounts > 1 && ` בחשבון ${i + 1}`}, {first.desc} ({fmt(first.amount)}), אי אפשר לבדוק מהיתרות אם היא הכנסה או הוצאה. נרשמה כ{first.type === 'income' ? 'הכנסה' : 'הוצאה'}.</div>
                  ))}
                </div>
              </div>
            )}
            {statementCheck.gaps.map((gap, i) => (
              <div key={i} className={styles.linkRow}>
                <div>
                  <div className={styles.linkDesc}>{gap.from === gap.to ? `ב־${dayLabel(gap.from)}` : `בין ${dayLabel(gap.from)} ל־${dayLabel(gap.to)}`}: חסרה תנועה או שסכום נקרא לא נכון</div>
                  <div className={styles.linkMeta}>הפרש של {fmt(Math.abs(gap.net))} ביתרה{gap.separate && '. אם אלה דפים של שני חשבונות שונים, אין כאן בעיה'}</div>
                </div>
              </div>
            ))}
            {cardLumps.count > 0 && (
              <div className={styles.linkRow}>
                <div>
                  <div className={styles.linkDesc}>עו״ש: חיובי אשראי בלי פירוט, {fmt(cardLumps.total)}</div>
                  <div className={styles.linkMeta}>בעו״ש מופיע רק הסכום הכולל. כדי לסווג לפי בתי עסק צריך את פירוט העסקאות של הכרטיס.</div>
                </div>
              </div>
            )}
            {inexactCharges.length > 0 && (
              <div className={styles.linkRow}>
                <div>
                  <div className={styles.linkDesc}>אשראי: הפירוט לא תואם בדיוק לחיוב בעו״ש</div>
                  <div className={styles.linkMeta}>{inexactCharges.map(t => `${t.desc}, ${monthLabel(t.source_month)}, ${fmt(t.amount)}`).join(' · ')}. החיוב הוחלף בפירוט, ומה שחסר בפירוט נספר כאשראי ללא פירוט. כדאי לבדוק שכל הדפים הועלו.</div>
                </div>
              </div>
            )}
            {ownTransfers.map(p => (
              <div key={p.id} className={styles.linkRow}>
                <div>
                  <div className={styles.linkDesc}>העברה בין שני חשבונות של הלקוח, {fmt(p.out.amount)}</div>
                  <div className={styles.linkMeta}>יצא ב־{dayLabel(p.out.date)}: {p.out.desc} · נכנס ב־{dayLabel(p.in.date)}: {p.in.desc} · לא נספר כהוצאה ולא כהכנסה</div>
                </div>
                <Button variant="ghost" onClick={() => countTransfer(p.id)}>החזר לחישוב</Button>
              </div>
            ))}
            {notIncome.map(({ t, i }) => (
              <div key={'skip-' + i} className={styles.linkRow}>
                <div>
                  <div className={styles.linkDesc}>{t.desc}</div>
                  <div className={styles.linkMeta}>{fmt(t.amount)} · לא נספר {t.type === 'income' ? 'כהכנסה' : 'כהוצאה'}</div>
                </div>
                <Button variant="ghost" onClick={() => reassignCategory(i, t.type === 'income' ? 'אחר' : 'שונות')}>החזר לחישוב</Button>
              </div>
            ))}
            {verifiedCard.length > 0 && (
              <div className={styles.linkRow}>
                <div>
                  <div className={styles.linkDesc}>כרטיסי אשראי: הפירוט תואם לסך החיוב</div>
                  <div className={styles.linkMeta}>{verifiedCard.length} תנועות, {fmt(verifiedCard.reduce((sum, t) => sum + t.amount, 0))}</div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {unclassified.length > 0 && (
        <div className={styles.card + ' ' + styles.cardStandalone}>
          <h2 className={styles.cardTitle}>תנועות ללא סיווג</h2>
          <div className={styles.coverageNote}>{unclassified.length === 1 ? 'תנועה אחת מדפי החשבון לא זוהתה' : `${unclassified.length} תנועות מדפי החשבון לא זוהו`}. בחירת קטגוריה מעדכנת את כל התנועות של אותו בית עסק ונלמדת להעלאות הבאות.</div>
          {UNCLASSIFIED_GROUPS.map(group => ({ ...group, rows: unclassified.filter(({ t }) => group.docs.includes(t.doc)) })).filter(group => group.rows.length).map(group => (
          <div key={group.title} className={styles.list}>
            <h3 className={styles.linkDesc}>{group.title}</h3>
            {group.rows.map(({ t, i }) => (
              <div key={i} className={styles.txRow}>
                <span className={styles.txDate}>{t.date || '—'}</span>
                <span className={styles.txDesc} title={t.desc}>{t.desc}</span>
                <select className={styles.txCat} aria-label={'קטגוריה עבור ' + t.desc} value={t.category || (t.type === 'income' ? 'אחר' : 'שונות')} onChange={e => reassignCategory(i, e.target.value)}>
                  {(t.type === 'income' ? set.incomeCats : set.expenseCats).map(c => <option key={c} value={c}>{c}</option>)}
                  <option value={NOT_COUNTED}>{t.type === 'income' ? 'לא הכנסה (העברה, הלוואה)' : 'לא הוצאה (העברה בין חשבונות)'}</option>
                </select>
                <span className={styles.txAmt + (t.type === 'income' ? ' ' + styles.txAmtIncome : '')}>{t.type === 'income' ? '+' : ''}{fmt(t.amount)}</span>
              </div>
            ))}
          </div>
          ))}
        </div>
      )}

      {!business && subscriptionCandidates.length > 0 && (
        <div className={styles.card + ' ' + styles.cardStandalone}>
          <h2 className={styles.cardTitle}>חיובים חוזרים שזוהו</h2>
          <div className={styles.coverageNote}>אותו סכום בכל חודש בדפי החשבון, ועדיין לא רשום במנויים של הלקוח</div>
          <div className={styles.linkList}>
            {subscriptionCandidates.map(r => (
              <div key={r.key} className={styles.linkRow}>
                <div>
                  <div className={styles.linkDesc}>{r.desc}</div>
                  <div className={styles.linkMeta}>{fmt(r.amount)} לחודש · {r.months} חודשים ברצף</div>
                </div>
                <div className={styles.linkForm}>
                  <Button variant="ghost" className={styles.addBtn} onClick={() => addRecurringSubscription(r)}>הוסף למנויים</Button>
                  <Button variant="ghost" onClick={() => dismissRecurring(r)}>לא מנוי</Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {(loanCandidates.length > 0 || savingsCandidates.length > 0) && (
        <div className={styles.card + ' ' + styles.cardStandalone}>
          <div className={styles.cardTitle}>עדכון נכסים והתחייבויות מהמיפוי</div>
          <div className={styles.coverageNote}>תנועות קבועות שזוהו במיפוי ואינן משויכות עדיין לנכס או להתחייבות קיימים</div>
          <div className={styles.linkList}>
            {loanCandidates.map(c => (
              <div key={'loan-' + c.desc} className={styles.linkRow}>
                <div>
                  <div className={styles.linkDesc}>{c.desc}</div>
                  <div className={styles.linkMeta}>החזר חודשי {fmt(c.monthly)} · יתווסף כהתחייבות</div>
                </div>
                {linkForm?.desc === c.desc ? (
                  <div className={styles.linkForm}>
                    <input className={styles.input} placeholder="שם ההתחייבות" aria-label="שם ההתחייבות" value={linkForm.name} onChange={e => setLinkForm({ ...linkForm, name: e.target.value })} />
                    <input className={styles.input} type="number" inputMode="decimal" placeholder="יתרה נוכחית" aria-label="יתרה נוכחית" value={linkForm.amount} onChange={e => setLinkForm({ ...linkForm, amount: e.target.value })} onKeyDown={e => e.key === 'Enter' && linkToBudget('loan')} />
                    <Button onClick={() => linkToBudget('loan')} disabled={linking}>שמור</Button>
                    <Button variant="ghost" onClick={() => setLinkForm(null)}>ביטול</Button>
                  </div>
                ) : (
                  <Button variant="ghost" className={styles.addBtn} onClick={() => setLinkForm({ desc: c.desc, name: c.desc, monthly: c.monthly, amount: '' })}>עדכן</Button>
                )}
              </div>
            ))}
            {savingsCandidates.map(c => (
              <div key={'saving-' + c.desc} className={styles.linkRow}>
                <div>
                  <div className={styles.linkDesc}>{c.desc}</div>
                  <div className={styles.linkMeta}>הוראת קבע {fmt(c.monthly)} לחודש · יתווסף כנכס בקטגוריית חיסכון</div>
                </div>
                {linkForm?.desc === c.desc ? (
                  <div className={styles.linkForm}>
                    <input className={styles.input} placeholder="שם הנכס" aria-label="שם הנכס" value={linkForm.name} onChange={e => setLinkForm({ ...linkForm, name: e.target.value })} />
                    <input className={styles.input} type="number" inputMode="decimal" placeholder="שווי נוכחי" aria-label="שווי נוכחי" value={linkForm.amount} onChange={e => setLinkForm({ ...linkForm, amount: e.target.value })} onKeyDown={e => e.key === 'Enter' && linkToBudget('asset')} />
                    <Button onClick={() => linkToBudget('asset')} disabled={linking}>שמור</Button>
                    <Button variant="ghost" onClick={() => setLinkForm(null)}>ביטול</Button>
                  </div>
                ) : (
                  <Button variant="ghost" className={styles.addBtn} onClick={() => setLinkForm({ desc: c.desc, name: c.desc, monthly: c.monthly, amount: '' })}>עדכן</Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <section id="mapping-results" className={styles.card + ' ' + styles.cardStandalone}>
        <h2 className={styles.actualTitle}>המיפוי שלך</h2>
        <div className={styles.actualSub}>{hasStatements ? `התמונה המלאה: ממוצע חודשי · ${monthsLabel(cashflow.monthsCovered)} של דפי חשבון` : 'התמונה המלאה: סכומים חודשיים שהוזנו ידנית'}</div>
        <div className={layout.summaryGrid}>
          <div className={layout.box + ' ' + layout.comparisonPanel}>
            <h3 className={layout.boxTitle}>הכנסות מול הוצאות</h3>
            <div className={styles.actualChart} role="img" aria-label={`בפועל: הכנסות ${fmt(cashflow.income * periodMul)}, הוצאות ${fmt(cashflow.expense * periodMul)}`}>
              <Bar aria-hidden="true" data={actualChartData} plugins={[barValueLabels]} options={actualChartOptions} />
            </div>
          </div>
          <div className={styles.flowBox + ' ' + layout.box + ' ' + layout.flowSummary}>
            <div className={styles.flowBoxHead}>
              <span className={styles.flowBoxTitle}>תזרים</span>
              <div className={styles.flowToggle} role="group" aria-label="תקופה">
                <button type="button" aria-pressed={flowPeriod === 'month'} className={flowPeriod === 'month' ? styles.flowToggleActive : ''} onClick={() => setFlowPeriod('month')}>חודשי</button>
                <button type="button" aria-pressed={flowPeriod === 'year'} className={flowPeriod === 'year' ? styles.flowToggleActive : ''} onClick={() => setFlowPeriod('year')}>שנתי</button>
              </div>
            </div>
            <div className={styles.cashflowRow}>
              <span className={styles.cashflowRowLabel}>מה נכנס לחשבון</span>
              <span className={styles.cashflowRowValue + (cashflow.netInAccount < 0 ? ' ' + styles.cashflowRowValueNeg : '')}><Amount value={cashflow.netInAccount * periodMul} format={fmt} /></span>
            </div>
            <div className={styles.cashflowRow}>
              <span className={styles.cashflowRowLabel}>מה נכנס לחשבון בלי חיסכון</span>
              <span className={styles.cashflowRowValue + (cashflow.netExcludingSavings < 0 ? ' ' + styles.cashflowRowValueNeg : '')}><Amount value={cashflow.netExcludingSavings * periodMul} format={fmt} /></span>
            </div>
            {flowPeriod === 'year' && <p className={styles.actualSub}>אומדן שנתי: הממוצע החודשי מוכפל ב־12.</p>}
          </div>

          <div className={layout.box + ' ' + layout.breakdownPanel}>
            <div className={layout.boxHead}>
              <h3 className={layout.boxTitleInline}>לאן הולך הכסף</h3>
              <div className={styles.flowToggle} role="group" aria-label="חלוקה">
                <button type="button" aria-pressed={donutView === 'cat'} className={donutView === 'cat' ? styles.flowToggleActive : ''} onClick={() => setDonutView('cat')}>לפי קטגוריה</button>
                <button type="button" aria-pressed={donutView === 'type'} className={donutView === 'type' ? styles.flowToggleActive : ''} onClick={() => setDonutView('type')}>לפי סוג</button>
              </div>
            </div>
            {donutItems.length > 0 ? <div className={layout.breakdownBody}>
              <div className={styles.donut} role="img" aria-label={`התפלגות ההוצאות: ${donutItems.map(item => `${item.name}: ${fmt(item.value)}`).join(' · ')}`}>
                <Doughnut aria-hidden="true" data={donutData} options={donutOptions} />
                <div className={styles.donutCenter}>
                  <span className={styles.donutCenterLabel}>סה״כ לחודש</span>
                  <span className={styles.donutCenterValue}><Amount value={donutTotal} format={fmt} /></span>
                </div>
              </div>
              <ul className={layout.legend}>
                {donutItems.map((item, i) => (
                  <li key={item.name} className={layout.legendItem}>
                    <span className={layout.legendDot} style={{ background: donutColor(donutItems, i, isDarkSurface(CT.surface)) }} aria-hidden="true" />
                    <span className={layout.legendName} title={item.name}>{item.name}</span>
                    <span className={layout.legendPct}>{Math.round(item.value / donutTotal * 100)}%</span>
                  </li>
                ))}
              </ul>
            </div> : <p className={layout.boxEmpty}>עוד אין כאן הוצאות להציג.</p>}
          </div>
        </div>
      </section>

      {data?.snapshots?.length > 0 && (
        <div className={styles.card + ' ' + styles.cardStandalone}>
          <CollapsibleSection title="מיפויים קודמים">
          <div className={styles.list}>
            {data.snapshots.map((s, i) => (
              <div key={i} className={styles.txRow}>
                <span className={styles.txDate}>{monthLabel(s.period_start)}–{monthLabel(s.period_end)}</span>
                <span className={styles.txDesc}>{s.saved_at ? new Date(s.saved_at).toLocaleDateString('he-IL') : ''}</span>
                {confirmingRestoreIndex === i ? (
                  <div className={styles.confirmBannerActions}>
                    <Button onClick={() => restoreSnapshot(i, true)}>אשר שחזור</Button>
                    <Button variant="ghost" onClick={() => setConfirmingRestoreIndex(null)}>ביטול</Button>
                  </div>
                ) : (
                  <Button variant="ghost" disabled={restoring} onClick={() => restoreSnapshot(i, false)}>שחזר</Button>
                )}
              </div>
            ))}
          </div>
          </CollapsibleSection>
        </div>
      )}

      {showComparison && (
        <div className={styles.card + ' ' + styles.cardStandalone}>
          <CollapsibleSection title="השוואת תזרים: תחילת התהליך מול היום">
          <div className={styles.coverageNote}>{monthLabel(firstSnapshot.period_end)} מול {monthLabel(data.period_end)}</div>

          <div className={styles.cashflowChart}>
            <Bar
              aria-label={`השוואת תזרים: ${comparisonChartData.datasets.map(series => `${series.label}: ${series.data.map(fmt).join(' לעומת ')}`).join(' · ')}`}
              data={comparisonChartData}
              plugins={[barValueLabels]}
              options={{
                maintainAspectRatio: false,
                layout: { padding: { top: 20 } },
                animation: ChartJS.defaults.animation === false ? false : { duration: 700, easing: 'easeOutQuart' },
                scales: {
                  x: { ticks: { color: CT.text2, font: { family: CT.font } }, grid: { display: false } },
                  y: { ticks: { display: false }, grid: { color: CT.border } }
                },
                plugins: {
                  legend: { labels: { color: CT.text2, font: { family: CT.font } } },
                  tooltip: { backgroundColor: CT.surface, titleColor: CT.text, bodyColor: CT.text2, borderColor: CT.border, borderWidth: 1, padding: 10, titleFont: { family: CT.font }, bodyFont: { family: CT.font } }
                }
              }}
            />
          </div>

          <div className={styles.cashflowRows}>
            <div className={styles.cashflowRow}>
              <span className={styles.cashflowRowLabel}>תזרים נטו בתחילת התהליך</span>
              <span className={styles.cashflowRowValue + (firstCashflow.netInAccount < 0 ? ' ' + styles.cashflowRowValueNeg : '')}>{fmt(firstCashflow.netInAccount)}</span>
            </div>
            <div className={styles.cashflowRow}>
              <span className={styles.cashflowRowLabel}>תזרים נטו היום</span>
              <span className={styles.cashflowRowValue + (cashflow.netInAccount < 0 ? ' ' + styles.cashflowRowValueNeg : '')}>{fmt(cashflow.netInAccount)}</span>
            </div>
          </div>
          </CollapsibleSection>
        </div>
      )}

    </div>
  );
}
