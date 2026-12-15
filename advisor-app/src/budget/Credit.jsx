import { currentInstallments, loanMonthsLeft, isLoanEnded } from './monthUtils.js';
export { currentInstallments } from './monthUtils.js';
import { useRef, useState } from 'react';
import { useClientBudget } from './useClientBudget.js';
import Skeleton from '../components/Skeleton.jsx';
import AddForm from '../components/AddForm.jsx';
import ErrorState from '../components/ErrorState.jsx';
import Button from '../components/Button.jsx';
import DeleteButton from '../components/DeleteButton.jsx';
import ActionMenu from '../components/ActionMenu.jsx';
import EditButton from '../components/EditButton.jsx';
import { toast } from '../toast.js';
import { addItem, updateItem, removeItem } from './itemHelpers.js';
import { localISODate, formatDate, loansNow, mk, MONTH_NAMES } from './monthUtils.js';
import { loanEditPatch, loanPayment, scheduledPayment, deferLoanPatch, shownRemaining } from './loanMath.js';
import editStyles from '../components/EditButton.module.css';
import CreditCards from './CreditCards.jsx';
import CollapsibleSection from '../components/CollapsibleSection.jsx';
import styles from './Credit.module.css';
import { fmt } from '../format.js';
import { listMotion } from '../motion.js';

function monthKey(y, m) { return `${y}-${String(m + 1).padStart(2, '0')}`; }

export function loanPayoffMonths(remaining, monthly, annualRate) {
  if (!remaining || !monthly || remaining <= 0 || monthly <= 0) return null;
  const r = (annualRate || 0) / 1200;
  if (r <= 0) return Math.ceil(remaining / monthly);
  if (monthly <= remaining * r) return Infinity;
  return Math.ceil(Math.log(monthly / (monthly - remaining * r)) / Math.log(1 + r));
}

const EMPTY_LOAN = { name: '', monthly: '', remaining: '', original: '', rate: '', asOf: '', monthsLeft: '' };
const EMPTY_PAYMENT = { card: '', name: '', total: '', current: '', amount: '' };

function StatusToggle({ hidden, name, onToggle }) {
  return (
    <button type="button" className={styles.statusBtn} aria-pressed={!hidden} aria-label={(hidden ? 'הצג בחישוב · ' : 'הסתר מהחישוב · ') + name} title={hidden ? 'מוסתר מהחישוב' : 'נכלל בחישוב'} onClick={e => { e.stopPropagation(); onToggle(); }}>
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
        {hidden && <path d="M3 3l18 18" />}
      </svg>
    </button>
  );
}

export default function Credit({ clientUserId, advisorId, focus, year, month }) {
  const currentKey = localISODate().slice(0, 7);
  const selectedKey = year === undefined ? currentKey : mk(year, month);
  const editKey = selectedKey > currentKey ? selectedKey : currentKey;
  const ahead = editKey > currentKey;
  const monthName = key => MONTH_NAMES[Number(key.slice(5)) - 1] + ' ' + key.slice(0, 4);
  const { data, loading, error, reload, save } = useClientBudget(clientUserId, advisorId);
  const [loanForm, setLoanForm] = useState(EMPTY_LOAN);
  const [editingLoanId, setEditingLoanId] = useState(null);
  const [paymentForm, setPaymentForm] = useState(EMPTY_PAYMENT);
  const [editingPaymentId, setEditingPaymentId] = useState(null);
  const savingRef = useRef(false);
  const [saving, setSaving] = useState('');
  const [saveError, setSaveError] = useState('');
  const [loanError, setLoanError] = useState('');

  function resetLoanForm() { setLoanForm(EMPTY_LOAN); setEditingLoanId(null); setLoanError(''); }
  async function submitLoan() {
    if (savingRef.current) return;
    const computed = String(loanForm.monthly).trim() === '' && !(ahead && editingLoanId != null) ? loanPayment(loanForm.remaining, loanForm.rate, loanForm.monthsLeft) : 0;
    const monthly = computed || parseFloat(loanForm.monthly) || 0;
    if (!loanForm.name.trim()) { setLoanError('יש להזין שם לחוב.'); return; }
    if (monthly < 0) { setLoanError('ההחזר החודשי לא יכול להיות שלילי.'); return; }
    if (monthly === 0 && !(parseFloat(loanForm.remaining) > 0)) { setLoanError('יש להזין יתרת קרן כשאין החזר חודשי קבוע.'); return; }
    const monthsLeft = parseInt(loanForm.monthsLeft, 10);
    if (loanForm.monthsLeft !== '' && !(monthsLeft >= 0)) { setLoanError('מספר התשלומים שנותרו חייב להיות 0 או יותר.'); return; }
    setLoanError('');
    const now = new Date();
    const prior = editingLoanId != null ? (data.loans || []).find(l => l.id === editingLoanId) : null;
    const patch = {
      name: loanForm.name.trim(),
      ...loanEditPatch(prior, computed ? { ...loanForm, monthly: computed } : loanForm, editKey, localISODate()),
      original: Math.max(0, parseFloat(loanForm.original) || 0),
      ...(ahead && prior ? {} : {
        rate: parseFloat(loanForm.rate) || 0,
        monthsLeft: monthsLeft > 0 ? monthsLeft : null,
        monthsLeftAnchor: monthsLeft > 0 ? (ahead ? editKey : monthKey(now.getFullYear(), now.getMonth())) : null
      })
    };
    savingRef.current = true;
    setSaving('loan');
    setSaveError('');
    try {
    const ok = editingLoanId != null ? await updateItem(save, 'loans', editingLoanId, patch) : await addItem(save, 'loans', patch);
    if (!ok) { setSaveError('loan'); return; }
    toast(editingLoanId != null ? 'ההלוואה עודכנה' : 'הלוואה נוספה', 'success');
    resetLoanForm();
    } catch {
      setSaveError('loan');
    } finally {
      savingRef.current = false;
      setSaving('');
    }
  }
  async function deferLoan(stored, name) {
    const patch = deferLoanPatch(stored, editKey);
    if (!patch) { toast('אין החזר לדחות בחודש הזה', 'error'); return; }
    const ok = await updateItem(save, 'loans', stored.id, patch);
    if (ok !== false) toast(name + ' נדחתה לחודש הבא', 'success');
  }
  function startEditLoan(stored) { const [l] = loansNow([stored], editKey); setLoanError(''); setEditingLoanId(l.id); setLoanForm({ name: l.name || '', monthly: stored.monthly === undefined && !stored.schedule ? '' : scheduledPayment(stored, editKey), remaining: l.remaining ?? '', original: l.original ?? '', rate: l.rate ?? '', asOf: l.asOf || '', monthsLeft: loanMonthsLeft(l, editKey) ?? '' }); }

  function resetPaymentForm() { setPaymentForm(EMPTY_PAYMENT); setEditingPaymentId(null); }
  async function submitPayment() {
    if (savingRef.current) return;
    const total = parseFloat(paymentForm.total) || 0;
    const amount = parseFloat(paymentForm.amount) || 0;
    if (!paymentForm.name.trim() || !(total > 0) || !(amount > 0)) { toast('נדרשים שם העסק, מספר תשלומים וסכום', 'error'); return; }
    const current = paymentForm.current === '' ? 0 : Math.max(0, Math.min(total, parseFloat(paymentForm.current) || 0));
    const now = new Date();
    const patch = { card: paymentForm.card, name: paymentForm.name.trim(), total, current, amount, currentAnchor: monthKey(now.getFullYear(), now.getMonth()) };
    savingRef.current = true;
    setSaving('payment');
    setSaveError('');
    try {
    const ok = editingPaymentId != null ? await updateItem(save, 'payments', editingPaymentId, patch) : await addItem(save, 'payments', patch);
    if (!ok) { setSaveError('payment'); return; }
    toast(editingPaymentId != null ? 'העסקה עודכנה' : 'העסקה נוספה', 'success');
    resetPaymentForm();
    } catch {
      setSaveError('payment');
    } finally {
      savingRef.current = false;
      setSaving('');
    }
  }
  function startEditPayment(p) { const total = parseFloat(p.total) || 0; setEditingPaymentId(p.id); setPaymentForm({ card: p.card || '', name: p.name || '', total: p.total || '', current: currentInstallments(p, total), amount: p.amount || '' }); }

  if (error) return <ErrorState onRetry={reload} />;
  if (loading || !data) {
    return (
      <div>
        <Skeleton height="60px" radius="8px" style={{ marginBottom: 10 }} />
        <Skeleton height="60px" radius="8px" />
      </div>
    );
  }

  if (focus === 'cards') return <CreditCards settings={data.settings} save={save} />;

  const cards = data.settings?.creditCards || [];
  const loans = loansNow((data.loans || []).filter(l => !l.closed && !isLoanEnded(l, editKey)), editKey).map(l => (data.loans || []).find(item => item.id === l.id)?.deferShown?.[editKey] == null ? l : { ...l, remaining: shownRemaining(data.loans.find(item => item.id === l.id), editKey) });
  const activeLoans = loans.filter(l => !l.hidden);
  const storedLoan = l => (data.loans || []).find(item => item.id === l.id) || l;
  const upcoming = l => Object.entries(l.schedule || {}).filter(([key]) => key > editKey).sort();
  const locked = ahead && editingLoanId != null;
  const loansMonthly = activeLoans.reduce((s, l) => s + (l.monthly || 0), 0);
  const loansBalance = activeLoans.reduce((s, l) => s + (l.remaining || 0), 0);
  const loansLeft = activeLoans.reduce((s, l) => { const n = loanPayoffMonths(l.remaining, l.monthly, l.rate); return s + (n && n !== Infinity ? n * l.monthly : l.remaining || 0); }, 0);

  const paidBy = (p, t) => currentInstallments(p, t, selectedKey);
  const payments = (data.payments || []).filter(p => !p.closed).filter(p => { const t = parseFloat(p.total) || 0; return !(t > 0 && t - paidBy(p, t) <= 0); });
  const activePayments = payments.filter(p => !p.hidden);
  const paymentsMonthly = activePayments.reduce((s, p) => s + (parseFloat(p.amount) || 0), 0);
  const paymentsLeft = activePayments.reduce((s, p) => { const t = parseFloat(p.total) || 0; return s + Math.max(0, t - paidBy(p, t)) * (parseFloat(p.amount) || 0); }, 0);

  if (focus === 'payments') {
    return (
      <div className={styles.section}>
        <CollapsibleSection title={<>עסקאות בתשלומים<span className={styles.countBadge}>{payments.length}</span></>}>
          <p className={styles.summaryLine}>החזר חודשי {fmt(paymentsMonthly)} · נותר לשלם {fmt(paymentsLeft)}</p>
          <p className={styles.sectionEmpty} style={{ textAlign: 'right' }}>"תשלום נוכחי" מתקדם לבד חודש-חודש, והעסקה נעלמת כשהיא נגמרת.</p>
          {payments.length > 0 && (
            <div className={styles.loanTableWrap} role="region" aria-label="טבלת עסקאות בתשלומים, גלול לצפייה בכל השורות" tabIndex={0}>
              <table className={styles.loanTable}>
                <thead><tr><th>מספר כרטיס</th><th>שם העסק</th><th>מס׳ תשלומים</th><th>תשלום נוכחי</th><th>נכון לתאריך</th><th>סכום תשלום</th><th>מצב</th><th><span className={styles.srOnly}>פעולות</span></th></tr></thead>
                <tbody ref={listMotion}>
                  {payments.map(p => {
                    const total = parseFloat(p.total) || 0;
                    return (
                      <tr key={p.id} className={styles.loanTr + (p.hidden ? ' ' + styles.rowHidden : '')} onClick={() => startEditPayment(p)}>
                        <td>{p.card ? `•••• ${p.card}` : '—'}</td>
                        <td><div className={styles.name}>{p.name || 'עסקה'}</div></td>
                        <td>{total || '—'}</td>
                        <td>{total ? paidBy(p, total) : '—'}</td>
                        <td>{selectedKey === currentKey ? formatDate(localISODate()) : monthName(selectedKey)}</td>
                        <td className={styles.loanMonthly}>{fmt(parseFloat(p.amount) || 0)}</td>
                        <td><StatusToggle hidden={!!p.hidden} name={p.name || 'עסקה'} onToggle={() => updateItem(save, 'payments', p.id, { hidden: !p.hidden })} /></td>
                        <td className={styles.loanActions}>
                          <ActionMenu><EditButton title={`ערוך · ${p.name || 'העסקה'}`} onClick={e => { e.stopPropagation(); startEditPayment(p); }} /><DeleteButton title={`מחק · ${p.name || 'העסקה'}`} onClick={e => { e.stopPropagation(); removeItem(save, 'payments', p.id, `${p.name || 'העסקה'} נמחקה`); }} /></ActionMenu>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <AddForm label="הוספת עסקה" open={editingPaymentId != null} className={styles.form}>
            <label className={styles.formField}>מספר כרטיס<select className={styles.input} aria-label="מספר כרטיס" value={paymentForm.card} onChange={e => setPaymentForm({ ...paymentForm, card: e.target.value })}>
              <option value="">מספר כרטיס</option>
              {[...new Set([...cards.map(c => c.last4).filter(Boolean), paymentForm.card].filter(Boolean))].map(n => <option key={n} value={n}>•••• {n}</option>)}
            </select></label>
            <label className={styles.formField}>שם העסק<input className={styles.input} placeholder="שם העסק" aria-label="שם העסק" value={paymentForm.name} onChange={e => setPaymentForm({ ...paymentForm, name: e.target.value })} /></label>
            <label className={styles.formField}>מספר תשלומים<input className={styles.input} type="number" inputMode="numeric" placeholder="מס׳ תשלומים" aria-label="מספר תשלומים" value={paymentForm.total} onChange={e => setPaymentForm({ ...paymentForm, total: e.target.value })} /></label>
            <label className={styles.formField}>תשלום נוכחי<input className={styles.input} type="number" inputMode="numeric" placeholder="תשלום נוכחי" aria-label="תשלום נוכחי" value={paymentForm.current} onChange={e => setPaymentForm({ ...paymentForm, current: e.target.value })} /></label>
            <label className={styles.formField}>סכום תשלום<input className={styles.input} type="number" inputMode="decimal" placeholder="סכום תשלום" aria-label="סכום תשלום" value={paymentForm.amount} onChange={e => setPaymentForm({ ...paymentForm, amount: e.target.value })} /></label>
            <span className={styles.saveError} role={saveError === 'payment' ? 'alert' : undefined}>{saveError === 'payment' ? 'העסקה לא נשמרה. הפרטים נשארו בטופס — אפשר לנסות שוב.' : ''}</span><Button disabled={!!saving} onClick={submitPayment}>{saving === 'payment' ? 'שומר…' : editingPaymentId != null ? 'שמור' : 'הוספת עסקה'}</Button>
            {editingPaymentId != null && <Button variant="ghost" onClick={resetPaymentForm}>ביטול</Button>}
          </AddForm>
        </CollapsibleSection>
      </div>
    );
  }

  return (
    <div className={styles.section}>
      <CollapsibleSection title={<>חובות והלוואות<span className={styles.countBadge}>{loans.length}</span></>}>
        {selectedKey !== currentKey && <p className={styles.monthNotice} role="status">{ahead
          ? `מוצג ${monthName(editKey)}. שינוי בהחזר החודשי חל מ${monthName(editKey)} והלאה, והחודשים שלפניו לא משתנים.`
          : `מוצג המצב של ${monthName(currentKey)}. שינוי כאן חל מ${monthName(currentKey)} והלאה.`}</p>}
        <div className={styles.loanSummary} aria-label="סיכום הלוואות">
          <div><span>החזר חודשי</span><strong>{fmt(loansMonthly)}</strong></div>
          <div><span>יתרת קרן שדווחה</span><strong>{activeLoans.some(l => l.remaining != null && l.remaining !== '') ? fmt(loansBalance) : 'לא הוזנה'}</strong></div>
          <div><span>נותר לשלם לפי הנתונים</span><strong>{activeLoans.some(l => l.remaining > 0 && l.monthly > 0) ? fmt(loansLeft) : 'חסרים נתונים'}</strong></div>
        </div>
        <p className={styles.sectionEmpty} style={{ textAlign: 'right' }}>ההחזר של ההלוואות הפעילות נכלל בחישוב, והעין מסתירה הלוואה מהחישוב.</p>
        {loans.length > 0 && (
          <div className={styles.loanTableWrap} role="region" aria-label="טבלת הלוואות, גלול לצפייה בכל השורות" tabIndex={0}>
            <table className={styles.loanTable}>
              <thead><tr><th>שם החוב</th><th>סכום מקורי</th><th>יתרת קרן</th><th>נכון לתאריך</th><th>ריבית %</th><th>תשלומים שנותרו</th><th>החזר חודשי</th><th>מצב</th><th><span className={styles.srOnly}>פעולות</span></th></tr></thead>
              <tbody ref={listMotion}>
                {loans.map(l => {
                  const left = loanMonthsLeft(l, editKey) || loanPayoffMonths(l.remaining, l.monthly, l.rate);
                  return (
                    <tr key={l.id} className={styles.loanTr + (l.hidden ? ' ' + styles.rowHidden : '')} onClick={() => startEditLoan(storedLoan(l))}>
                      <td><div className={styles.name}>{l.name || 'הלוואה'}</div>{l.lender && <div className={styles.meta}>{l.lender}</div>}{storedLoan(l).deferShown?.[editKey] != null && <div className={styles.meta}>ההחזר נדחה לחודש הבא</div>}</td>
                      <td>{l.original ? fmt(l.original) : '—'}</td>
                      <td>{l.remaining != null && l.remaining !== '' ? fmt(l.remaining) : '—'}</td>
                      <td>{l.asOf ? formatDate(l.asOf) : '—'}</td>
                      <td>{l.rate || '—'}</td>
                      <td>{left === null ? '—' : left === Infinity ? '∞' : left}</td>
                      <td className={styles.loanMonthly}>{fmt(l.monthly || 0)}{upcoming(storedLoan(l)).map(([key, amount]) => <div className={styles.meta} key={key}>מ־{key.slice(5)}/{key.slice(0, 4)}: {fmt(amount)}</div>)}</td>
                      <td>{!ahead && <StatusToggle hidden={!!l.hidden} name={l.name || 'הלוואה'} onToggle={() => updateItem(save, 'loans', l.id, { hidden: !l.hidden })} />}</td>
                      <td className={styles.loanActions}>
                        <ActionMenu><button type="button" className={editStyles.edit} title={`דחה לחודש הבא · ${l.name || 'ההלוואה'}`} aria-label={`דחה לחודש הבא · ${l.name || 'ההלוואה'}`} onClick={e => { e.stopPropagation(); deferLoan(storedLoan(l), l.name || 'ההלוואה'); }}><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></svg></button><EditButton title={`ערוך · ${l.name || 'ההלוואה'}`} onClick={e => { e.stopPropagation(); startEditLoan(storedLoan(l)); }} />{!ahead && <DeleteButton title={`מחק · ${l.name || 'ההלוואה'}`} onClick={e => { e.stopPropagation(); removeItem(save, 'loans', l.id, `${l.name || 'ההלוואה'} נמחקה`); }} />}</ActionMenu>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <AddForm label="הוספת הלוואה" open={editingLoanId != null} className={styles.form + ' ' + styles.loanForm}>
          <label className={styles.formField}>שם החוב<input className={styles.input} placeholder="שם החוב" aria-label="שם החוב" value={loanForm.name} onChange={e => setLoanForm({ ...loanForm, name: e.target.value })} /></label>
          <label className={styles.formField}>סכום מקורי<input className={styles.input} type="number" inputMode="decimal" placeholder="סכום מקורי" aria-label="סכום מקורי" value={loanForm.original} onChange={e => setLoanForm({ ...loanForm, original: e.target.value })} /></label>
          <label className={styles.formField}>יתרת קרן<input className={styles.input} type="number" inputMode="decimal" placeholder="יתרת קרן" aria-label="יתרת קרן" disabled={locked} value={loanForm.remaining} onChange={e => setLoanForm({ ...loanForm, remaining: e.target.value })} /></label>
          <label className={styles.formField}>נכון לתאריך<input className={styles.input} type="date" aria-label="נכון לתאריך" disabled={locked} value={loanForm.asOf} onChange={e => setLoanForm({ ...loanForm, asOf: e.target.value })} /></label>
          <label className={styles.formField}>ריבית שנתית באחוזים<input className={styles.input} type="number" inputMode="decimal" placeholder="ריבית %" aria-label="ריבית שנתית באחוזים" disabled={locked} value={loanForm.rate} onChange={e => setLoanForm({ ...loanForm, rate: e.target.value })} /></label>
          <label className={styles.formField}>החזר חודשי (לא חובה)<input className={styles.input} type="number" inputMode="decimal" min="0" placeholder="ריק = יחושב" aria-label="החזר חודשי" aria-describedby="loan-payment-hint" value={loanForm.monthly} onChange={e => setLoanForm({ ...loanForm, monthly: e.target.value })} /></label>
          <label className={styles.formField}>תשלומים שנותרו (לא חובה)<input className={styles.input} type="number" inputMode="numeric" min="0" step="1" placeholder="מספר חודשים" aria-label="תשלומים שנותרו" aria-describedby="loan-payment-hint" disabled={locked} value={loanForm.monthsLeft} onChange={e => setLoanForm({ ...loanForm, monthsLeft: e.target.value })} /></label>
          <p id="loan-payment-hint" className={styles.loanHint}>כשמזינים יתרה ותשלומים שנותרו ומשאירים את ההחזר ריק, הוא יחושב. אין החזר חודשי קבוע? הזינו 0. החוב יופיע ביתרת החובות בלי להוסיף הוצאה חודשית. כשמזינים תשלומים שנותרו, הם יורדים לבד כל חודש, וכשהם נגמרים ההלוואה יורדת מהחישוב ומהתזרים באפליקציה.</p>
          {loanError && <p className={styles.saveError} role="alert">{loanError}</p>}
          {saveError === 'loan' && <p className={styles.saveError} role="alert">ההלוואה לא נשמרה. הפרטים נשארו בטופס — אפשר לנסות שוב.</p>}
          <div className={styles.formActions}>
            <Button disabled={!!saving} onClick={submitLoan}>{saving === 'loan' ? 'שומר…' : editingLoanId != null ? 'שמור' : 'הוספת הלוואה'}</Button>
            {editingLoanId != null && <Button variant="ghost" onClick={resetLoanForm}>ביטול</Button>}
          </div>
        </AddForm>
      </CollapsibleSection>
    </div>
  );
}
