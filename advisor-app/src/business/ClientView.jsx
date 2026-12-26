import { Suspense, useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient.js';
import { lazyScreen } from '../lazyRetry.js';
import { useEnter } from '../motion.js';
import { requestNavigation } from '../navigationGuard.js';
import { useClientList } from '../clients/useClientList.js';
import { BudgetModeContext, prefetchClientBudget } from '../budget/useClientBudget.js';
import { addMonths } from '../budget/monthUtils.js';
import Budget from '../budget/Budget.jsx';
import CombinedSummary from '../budget/CombinedSummary.jsx';
import Credit from '../budget/Credit.jsx';
import ObligationTiles from '../budget/ObligationTiles.jsx';
import BankBalance from '../budget/BankBalance.jsx';
import Crm from '../crm/Crm.jsx';
import ClientDocuments from './ClientDocuments.jsx';
import ClientAgreement from './ClientAgreement.jsx';
import ClientHistory from './ClientHistory.jsx';
import StartSummary from './StartSummary.jsx';
import HeaderMonthNav from '../components/HeaderMonthNav.jsx';
import HeaderTabs from '../components/HeaderTabs.jsx';
import ClientOverview from './ClientOverview.jsx';
import CategorySelect from '../components/CategorySelect.jsx';
import Button from '../components/Button.jsx';
import Skeleton from '../components/Skeleton.jsx';
import ErrorState from '../components/ErrorState.jsx';
import styles from './Business.module.css';
import navigation from './ClientView.module.css';

const Assets = lazyScreen(() => import('../budget/Assets.jsx'));
const Mortgage = lazyScreen(() => import('../budget/Mortgage.jsx'));
const EconomicMapping = lazyScreen(() => import('../mapping/EconomicMapping.jsx'));

export const TABS = [
  { key: 'overview', label: 'ראשי', icon: <><path d="m3 11 9-8 9 8" /><path d="M5 10v11h14V10M10 21v-6h4v6" /></> },
  { key: 'mapping', label: 'מיפוי', icon: <><path d="M3 3v18h18" /><path d="M7 16v-5M12 16V7M17 16v-8" /></> },
  { key: 'budget', label: 'תקציב', icon: <><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></> },
  { key: 'assets', label: 'שווי נקי', icon: <><path d="M3 21h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7M12 3l9 5H3z" /></> },
  { key: 'tasks', label: 'משימות', icon: <><path d="m3 17 2 2 4-4M3 7l2 2 4-4M13 6h8M13 12h8M13 18h8" /></> },
  { key: 'documents', label: 'מסמכים', icon: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h8" /></> },
  { key: 'summary', label: 'סיכום', icon: <><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></> }
];

export const CHIPS = [
  { key: 'main', label: 'תצוגה ראשית' },
  { key: 'cards', label: 'כרטיסי אשראי', view: 'credit', focus: 'cards' },
  { key: 'loans', label: 'חובות והלוואות', view: 'credit', focus: 'loans' },
  { key: 'mortgage', label: 'משכנתא', view: 'mortgage' },
  { key: 'installments', label: 'תשלומים', view: 'credit', focus: 'payments' },
  { key: 'subs', label: 'ביטוחים · שנתיות · מנויים · חינוך', view: 'subs' }
];

export const CHIP_FOR_VIEW = { credit: 'loans', mortgage: 'mortgage', subs: 'subs' };



export function Heading({ title, text }) {
  return (
    <div>
      <h2 className={styles.viewHeading}>{title}</h2>
      <p className={styles.cardSub}>{text}</p>
    </div>
  );
}

export default function ClientView({ advisorId, clientId, initialTab, onClientChange, onTabChange }) {
  const { clients, loading, error, reload } = useClientList(advisorId);
  const now = new Date();
  const [prefetchMode] = useState(() => new URLSearchParams(window.location.search).get('mode') === 'business' ? 'business' : 'personal');
  useEffect(() => { prefetchClientBudget(clientId, prefetchMode); }, [clientId, prefetchMode]);
  const [tab, setTab] = useState(TABS.some(t => t.key === initialTab) ? initialTab : 'overview');
  const [chip, setChip] = useState(() => {
    const detail = new URLSearchParams(window.location.search).get('detail');
    return CHIPS.some(item => item.key === detail) ? detail : CHIP_FOR_VIEW[initialTab] || 'main';
  });
  const [ym, setYm] = useState(() => {
    const params = new URLSearchParams(window.location.search), year = Number(params.get('y')), month = Number(params.get('m'));
    return { year: params.has('y') && Number.isInteger(year) && year >= 1900 && year <= 2200 ? year : now.getFullYear(), month: params.has('m') && Number.isInteger(month) && month >= 0 && month < 12 ? month : now.getMonth() };
  });
  const [mode, setMode] = useState(() => new URLSearchParams(window.location.search).get('mode') === 'business' ? 'business' : 'personal');
  const [, setDirty] = useState(false);
  const [avgActionsHost, setAvgActionsHost] = useState(null);
  const [period, setPeriod] = useState(() => {
    const value = new URLSearchParams(window.location.search).get('period');
    return ['month', 'year', 'avg', 'long'].includes(value) ? value : 'month';
  });
  useEffect(() => { setTab(TABS.some(item => item.key === initialTab) ? initialTab : 'overview'); }, [initialTab]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.set('y', String(ym.year));params.set('m', String(ym.month));params.set('mode', mode);
    params.set('period', period);params.set('detail', chip);
    window.history.replaceState(null, '', window.location.pathname + '?' + params.toString());
  }, [ym, mode, period, chip]);


  const partnerFor = clients.find(c => c.client_id === clientId)?.client_id;
  const [partner, setPartner] = useState(null);
  useEffect(() => {
    setPartner(null);
    if (!partnerFor) return;
    let current = true;
    supabase.from('households').select('owner_id, owner_email, member_id, member_email').or(`owner_id.eq.${partnerFor},member_id.eq.${partnerFor}`).then(({ data }) => {
      const home = data?.find(h => h.member_id === partnerFor) || data?.find(h => h.member_id);
      if (current && home) setPartner(home.member_id === partnerFor ? home.owner_email : home.member_email);
    });
    return () => { current = false; };
  }, [partnerFor]);

  const stackRef = useRef(null);
  useEnter(`${clientId}:${tab}|${chip}:${period}:${mode}:${ym.year}:${ym.month}`, from => {
    const parts = [...(stackRef.current?.children || [])].slice(1);
    if (from.split('|')[0] !== `${clientId}:${tab}`) return parts;
    return parts.flatMap(part => part.querySelector(`:scope > .${styles.toolbar}`) ? [...part.querySelectorAll(`:scope > .${styles.toolbar} ~ *`)] : [part]);
  });

  if (error) return <ErrorState onRetry={reload} />;
  if (loading) return <Skeleton height="220px" radius="18px" />;

  const client = clients.find(c => c.client_id === clientId);

  const chipView = CHIPS.find(c => c.key === chip)?.view || null;
  const showChips = tab === 'mapping' || tab === 'budget';
  const view = showChips && chipView ? chipView : tab;
  const clientIdOrNull = client?.client_id;

  async function changeClient(nextId) {
    if (!await requestNavigation()) return;
    setDirty(false);
    onClientChange(nextId || null);
  }

  async function changeTab(next) {
    if (next === tab || !await requestNavigation()) return;
    setDirty(false);
    setChip('main');
    setTab(next);
    onTabChange?.(next);
  }

  async function changeChip(next) {
    if (next === chip || !await requestNavigation()) return;
    setDirty(false);
    setChip(next);
  }

  async function changeMonth(delta) {
    if (!await requestNavigation()) return;
    setDirty(false);
    setYm(prev => addMonths(prev.year, prev.month, delta));
  }

  async function resetMonth() {
    if (!await requestNavigation()) return;
    setDirty(false);
    setYm({ year: now.getFullYear(), month: now.getMonth() });
  }

  async function changeMode(next) {
    if (next === mode || !await requestNavigation()) return;
    setDirty(false);
    setMode(next);
  }

  async function changePeriod(next) {
    if (next === period || !await requestNavigation()) return;
    setPeriod(next);
  }

  async function openFromOverview(next) {
    if (next === 'budget') setPeriod('month');
    await changeTab(next);
  }

  function editLinkedExpense(source) {
    if (source === 'mapping') return changeTab('mapping');
    const details = { loans: 'loans', mortgage_scenario: 'mortgage', payments: 'installments' };
    return changeChip(details[source] || 'subs');
  }

  function openInNewWindow() {
    window.open(`${window.location.pathname}?view=client-view&client=${client.client_id}&nav=${tab}&y=${ym.year}&m=${ym.month}&mode=${mode}&period=${period}&detail=${chip}`, '_blank', 'noopener');
  }

  const modeToggle = (
    <div className={styles.segment} role="group" aria-label="סוג תקציב">
      <button type="button" className={mode === 'personal' ? styles.segBtnOn : styles.segBtn} aria-pressed={mode === 'personal'} onClick={() => changeMode('personal')}>פרטי</button>
      <button type="button" className={mode === 'business' ? styles.segBtnOn : styles.segBtn} aria-pressed={mode === 'business'} onClick={() => changeMode('business')}>עסקי</button>
    </div>
  );

  const monthModeBar = (
    <div className={styles.toolbar}>
      {(view !== 'budget' || period === 'month' || period === 'avg') && <HeaderMonthNav year={ym.year} month={ym.month} onChange={changeMonth} onReset={resetMonth} />}
      {modeToggle}
    </div>
  );

  const chipBar = (
    <CategorySelect label="תצוגת נתוני הלקוח" value={chip} options={CHIPS.map(item => ({ key: item.key, label: item.key === 'subs' && tab === 'budget' ? 'ביטוחים · מנויים · חינוך · קוסמטיקה · מתנות' : item.label }))} onChange={changeChip} />
  );

  const suspense = node => <Suspense fallback={<Skeleton height="220px" radius="18px" />}>{node}</Suspense>;

  return (
    <div className={styles.stack} ref={stackRef}>
      <div className={styles.viewHead + ' ' + navigation.context}>
        <h1 className={styles.viewTitle}>תצוגת לקוח</h1>
        <CategorySelect label="בחירת לקוח" value={clientId || ''} options={[{ key: '', label: 'בחירת לקוח' }, ...clients.map(c => ({ key: c.client_id, label: c.name || c.client_email }))]} onChange={changeClient} />
        {client && <span className={navigation.contextHint}>{partner ? `תקציב משותף עם ${partner}` : 'המסכים כפי שהם מופיעים אצל הלקוח'}</span>}
        {client && <Button variant="ghost" onClick={openInNewWindow}>פתיחה בחלון חדש</Button>}
      </div>
      <HeaderTabs label="אזור בכרטיס הלקוח" items={TABS} active={tab} onChange={changeTab} />
      {!client && (
        <section className={styles.card}>
          <div className={styles.emptyState}><span>בחר לקוח מהרשימה למעלה כדי לראות את האזור האישי שלו.</span></div>
        </section>
      )}
      {client && (
        <BudgetModeContext.Provider value={mode}>
          {showChips && (
            <div className={styles.stack}>
              <Heading
                title={tab === 'budget' ? 'תקציב' : 'מיפוי'}
                text={tab === 'budget' ? 'חודשי: תכנון בתחילת החודש מול מה שקרה בפועל בסופו.' : 'מיפוי: התמונה המלאה של ההוצאות וההכנסות, עם מחשבונים לכל קטגוריה משתנה.'}
              />
              {view === 'budget' && (
                <div className={styles.toolbar}>
                  <CategorySelect label="תצוגת תקופה" value={period} options={[{ key: 'month', label: 'חודשי' }, { key: 'year', label: 'שנתי' }, { key: 'avg', label: 'חודש ממוצע' }, { key: 'long', label: 'תכנון ארוך טווח' }]} onChange={changePeriod} />
                  {monthModeBar}
                  {chipBar}
                  {period === 'avg' && <span ref={setAvgActionsHost} style={{ display: 'contents' }} />}
                </div>
              )}
              {view !== 'budget' && <div className={styles.toolbar}>{view === 'mapping' && modeToggle}{chipBar}</div>}
              {(view === 'subs' || view === 'credit') && chip !== 'cards' && monthModeBar}
              {(view === 'subs' || chip === 'installments') && (ym.year > now.getFullYear() || (ym.year === now.getFullYear() && ym.month > now.getMonth())) && <p className={styles.cardSub} role="status">שינוי במסך הזה חל מהחודש הנוכחי, גם כשנבחר חודש עתידי.</p>}
            </div>
          )}
          {view === 'overview' && (
            <div className={styles.stack}>
              <Heading title="ראשי" text="תמונת מצב של החודש, השווי, הפגישות והמשימות." />
              {monthModeBar}
              <ClientOverview key={`${clientIdOrNull}:${mode}`} advisorId={advisorId} clientUserId={clientIdOrNull} linkId={client.id} year={ym.year} month={ym.month} onOpen={openFromOverview} />
            </div>
          )}
          {view === 'mapping' && suspense(<EconomicMapping key={`${clientIdOrNull}:${mode}`} clientUserId={clientIdOrNull} advisorId={advisorId} />)}
          {view === 'budget' && (
            <>
              {period === 'month' && <BankBalance key={`bank:${clientIdOrNull}:${mode}`} clientUserId={clientIdOrNull} advisorId={advisorId} />}
              <Budget onEditLinkedExpense={editLinkedExpense} key={`${clientIdOrNull}:${mode}:${ym.year}:${ym.month}`} period={period} actionsHost={period === 'avg' ? avgActionsHost : null} onPeriodChange={changePeriod} onDirtyChange={setDirty} focusCategory={null} clientUserId={clientIdOrNull} advisorId={advisorId} year={ym.year} month={ym.month} />
              {(period === 'month' || period === 'year') && <CombinedSummary yearly={period === 'year'} key={`${clientIdOrNull}:${ym.year}:${ym.month}`} clientUserId={clientIdOrNull} advisorId={advisorId} year={ym.year} month={ym.month} />}
            </>
          )}
          {view === 'assets' && (
            <div className={styles.stack}>
              <Heading title="שווי נקי" text="תמונה עדכנית של הנכסים וההתחייבויות שלך, והמרחק ביניהם." />
              <div className={styles.toolbar}>{modeToggle}</div>
              {suspense(<Assets key={clientIdOrNull} clientUserId={clientIdOrNull} advisorId={advisorId} />)}
            </div>
          )}
          {view === 'tasks' && (
            <div className={styles.stack}>
              <Heading title="משימות" text="המשימות של הלקוח: מה הוגדר לו בתהליך ומה הוא הוסיף לעצמו." />
              <Crm view="tasks" key={`${clientIdOrNull}:tasks`} onDirtyChange={setDirty} action={null} advisorId={advisorId} clientId={clientIdOrNull} email={client.client_email} />
            </div>
          )}
          {view === 'documents' && (
            <div className={styles.stack}>
              <Heading title="מסמכים" text="דפי עו״ש וחיובי אשראי של שלושת החודשים האחרונים בתחילת הליווי." />
              <ClientDocuments key={clientIdOrNull} clientId={clientIdOrNull} client={client} advisorId={advisorId} onChanged={reload} />
              <ClientAgreement key={`agreement:${clientIdOrNull}`} clientId={clientIdOrNull} advisorId={advisorId} />
            </div>
          )}
          {view === 'summary' && (
            <div className={styles.stack}>
              <Heading title="סיכום" text="איך התחלנו את הליווי ואיפה אנחנו היום." />
              <div className={styles.toolbar}>{modeToggle}</div>
              <StartSummary key={`${clientIdOrNull}:${mode}`} clientUserId={clientIdOrNull} advisorId={advisorId} />
              {mode === 'personal' && <ClientHistory key={clientIdOrNull} clientId={clientIdOrNull} advisorId={advisorId} />}
            </div>
          )}
          {view === 'credit' && <Credit key={`${chip}:${ym.year}:${ym.month}`} focus={CHIPS.find(c => c.key === chip)?.focus} clientUserId={clientIdOrNull} advisorId={advisorId} year={ym.year} month={ym.month} />}
          {view === 'subs' && <ObligationTiles clientUserId={clientIdOrNull} advisorId={advisorId} keys={tab === 'budget' ? ['insurances', 'subs', 'education', 'grooming', 'events', 'annual'] : ['insurances', 'annual', 'subs', 'education']} />}
          {view === 'mortgage' && (
            <div className={styles.stack}>
              {monthModeBar}
              {suspense(<Mortgage clientUserId={clientIdOrNull} advisorId={advisorId} year={ym.year} month={ym.month} />)}
            </div>
          )}
        </BudgetModeContext.Provider>
      )}
    </div>
  );
}
