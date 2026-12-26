import { Suspense, useRef, useState } from 'react';
import { lazyScreen } from '../lazyRetry.js';
import { useEnter } from '../motion.js';
import { BudgetModeContext } from '../budget/useClientBudget.js';
import { addMonths } from '../budget/monthUtils.js';
import Budget from '../budget/Budget.jsx';
import Credit from '../budget/Credit.jsx';
import ObligationTiles from '../budget/ObligationTiles.jsx';
import HeaderMonthNav from '../components/HeaderMonthNav.jsx';
import HeaderTabs from '../components/HeaderTabs.jsx';
import CategorySelect from '../components/CategorySelect.jsx';
import Skeleton from '../components/Skeleton.jsx';
import { CHIPS, TABS } from './ClientView.jsx';
import styles from './Business.module.css';

const Mortgage = lazyScreen(() => import('../budget/Mortgage.jsx'));
const EconomicMapping = lazyScreen(() => import('../mapping/EconomicMapping.jsx'));

const PERIODS = [
  { key: 'month', label: 'חודשי' },
  { key: 'year', label: 'שנתי' },
  { key: 'avg', label: 'חודש ממוצע' },
  { key: 'long', label: 'תכנון ארוך טווח' }
];

export default function PersonalBudget({ userId }) {
  const now = new Date();
  const [tab, setTab] = useState('budget');
  const [chip, setChip] = useState('main');
  const [period, setPeriod] = useState('month');
  const [ym, setYm] = useState({ year: now.getFullYear(), month: now.getMonth() });
  const [dirty, setDirty] = useState(false);

  const leave = () => !dirty || window.confirm('יש שינויים שטרם נשמרו. להמשיך בלי לשמור?');
  const chipDef = CHIPS.find(c => c.key === chip);
  const view = chipDef?.view || tab;
  const stackRef = useRef(null);
  useEnter(`${tab}:${chip}:${period}:${ym.year}:${ym.month}`, () => [...stackRef.current.children].slice(1));
  const suspense = node => <Suspense fallback={<Skeleton height="220px" radius="18px" />}>{node}</Suspense>;

  function changeTab(next) {
    if (next === tab || !leave()) return;
    setDirty(false); setChip('main'); setTab(next);
  }
  function changeChip(next) {
    if (next === chip || !leave()) return;
    setDirty(false); setChip(next);
  }
  function changeMonth(delta) {
    if (!leave()) return;
    setDirty(false); setYm(prev => addMonths(prev.year, prev.month, delta));
  }
  function resetMonth() {
    if (!leave()) return;
    setDirty(false); setYm({ year: now.getFullYear(), month: now.getMonth() });
  }

  const monthBar = <HeaderMonthNav year={ym.year} month={ym.month} onChange={changeMonth} onReset={resetMonth} />;
  const chipBar = <CategorySelect label="תצוגות נוספות" value={chip} options={CHIPS.map(c => ({ key: c.key, label: c.label }))} onChange={changeChip} />;

  return (
    <BudgetModeContext.Provider value="personal">
      <div className={styles.stack} ref={stackRef}>
        <HeaderTabs label="אזור בתזרים" items={[{ key: 'mapping', label: 'מיפוי' }, { key: 'budget', label: 'תזרים' }].map(t => ({ ...t, icon: TABS.find(item => item.key === t.key).icon }))} active={tab} onChange={changeTab} />
        <div className={styles.toolbar}>
          {view === 'budget' && <CategorySelect label="תצוגת תקופה" value={period} options={PERIODS} onChange={setPeriod} />}
          {view === 'budget' && monthBar}
          {chipBar}
        </div>
        {view === 'mapping' && suspense(<EconomicMapping key={userId} clientUserId={userId} advisorId={userId} />)}
        {view === 'budget' && (
          <>
            <Budget key={`${userId}:${ym.year}:${ym.month}`} period={period} onPeriodChange={setPeriod} onDirtyChange={setDirty} focusCategory={null} clientUserId={userId} advisorId={userId} year={ym.year} month={ym.month} />
          </>
        )}
        {view === 'credit' && <Credit key={chip} focus={chipDef?.focus} clientUserId={userId} advisorId={userId} />}
        {view === 'subs' && <ObligationTiles clientUserId={userId} advisorId={userId} keys={tab === 'budget' ? ['insurances', 'subs', 'education', 'grooming', 'events', 'annual'] : ['insurances', 'annual', 'subs', 'education']} />}
        {view === 'mortgage' && (
          <div className={styles.stack}>
            {monthBar}
            {suspense(<Mortgage clientUserId={userId} advisorId={userId} year={ym.year} month={ym.month} />)}
          </div>
        )}
      </div>
    </BudgetModeContext.Provider>
  );
}
