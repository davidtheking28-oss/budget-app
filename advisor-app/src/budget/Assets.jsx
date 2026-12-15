import { useRef, useState } from 'react';
import { useClientBudget } from './useClientBudget.js';
import { isLoanEnded, loansNow, localISODate } from './monthUtils.js';
import Skeleton from '../components/Skeleton.jsx';
import AddForm from '../components/AddForm.jsx';
import ErrorState from '../components/ErrorState.jsx';
import Button from '../components/Button.jsx';
import DeleteButton from '../components/DeleteButton.jsx';
import ActionMenu from '../components/ActionMenu.jsx';
import EditButton from '../components/EditButton.jsx';
import { toast } from '../toast.js';
import { addItem, updateItem, removeItem } from './itemHelpers.js';
import { loanEditPatch } from './loanMath.js';
import styles from './Assets.module.css';
import { fmt } from '../format.js';
import Amount from '../components/Amount.jsx';

const ASSET_CATS = ['עו״ש', 'קרן פנסיה', 'קרן השתלמות', 'קופת גמל', 'תיק השקעות', 'נדל״ן', 'חיסכון', 'אחר'];
// Liabilities live in `loans`, the same array the subscriptions tab edits,
// so both screens stay a single source of truth.

export default function Assets({ clientUserId, advisorId }) {
  const { data, loading, error, reload, save } = useClientBudget(clientUserId, advisorId);
  const [name, setName] = useState('');
  const [category, setCategory] = useState(ASSET_CATS[0]);
  const [amount, setAmount] = useState('');
  const [loanName, setLoanName] = useState('');
  const [loanRemaining, setLoanRemaining] = useState('');
  const [loanMonthly, setLoanMonthly] = useState('');
  const [showAsset, setShowAsset] = useState(false);
  const [showLoan, setShowLoan] = useState(false);
  const [editingAssetId, setEditingAssetId] = useState(null);
  const [editingLoanId, setEditingLoanId] = useState(null);
  const savingRef = useRef(false);
  const [saving, setSaving] = useState('');
  const [saveError, setSaveError] = useState('');

  if (error) return <ErrorState onRetry={reload} />;
  if (loading || !data) {
    return (
      <div>
        <Skeleton height="120px" radius="18px" style={{ marginBottom: 20 }} />
        <Skeleton height="220px" radius="18px" />
      </div>
    );
  }

  const assets = data.assets || [];
  const mortgage = data.mortgage_scenario;
  const mortgageBalance = !mortgage?.hidden ? Math.max(0, parseFloat(mortgage?.principal) || 0) : 0;
  const loans = [...loansNow((data.loans || []).filter(l => !l.closed && !isLoanEnded(l))), ...(mortgageBalance > 0 ? [{ id: 'mortgage-scenario', fromMortgage: true, name: 'משכנתא', remaining: mortgageBalance, monthly: parseFloat(mortgage.monthly) || 0 }] : [])];
  const totalAssets = assets.reduce((s, a) => s + (parseFloat(a.amount) || 0), 0);
  const totalLiabilities = loans.reduce((s, l) => s + (parseFloat(l.remaining) || 0), 0);
  const netWorth = totalAssets - totalLiabilities;

  function closeAsset() { setShowAsset(false); setEditingAssetId(null); setName(''); setCategory(ASSET_CATS[0]); setAmount(''); }
  function closeLoan() { setShowLoan(false); setEditingLoanId(null); setLoanName(''); setLoanRemaining(''); setLoanMonthly(''); }
  function editAsset(a) { setEditingAssetId(a.id); setName(a.name || ''); setCategory(a.category || ASSET_CATS[0]); setAmount(String(a.amount ?? '')); setShowAsset(true); }
  function editLoan(l) { setEditingLoanId(l.id); setLoanName(l.name || ''); setLoanRemaining(String(l.remaining ?? '')); setLoanMonthly(String(l.monthly ?? '')); setShowLoan(true); }

  async function submit() {
    if (savingRef.current) return;
    const amt = parseFloat(amount);
    if (!name.trim() || !amt || amt <= 0) { toast('הזן שם וסכום תקינים', 'error'); return; }
    savingRef.current = true;
    setSaving('asset');
    setSaveError('');
    try {
    const item = { name: name.trim(), category, amount: amt };
    const ok = editingAssetId != null ? await updateItem(save, 'assets', editingAssetId, item) : await addItem(save, 'assets', item);
    if (ok === false) { setSaveError('asset'); return; }
    toast(editingAssetId != null ? 'הנכס עודכן' : 'נכס נוסף', 'success');
    if (editingAssetId != null) { closeAsset(); return; }
    setName('');
    setAmount('');
    } catch {
      setSaveError('asset');
    } finally {
      savingRef.current = false;
      setSaving('');
    }
  }

  async function submitLoan() {
    if (savingRef.current) return;
    const rem = parseFloat(loanRemaining);
    if (!loanName.trim() || (editingLoanId == null && !(rem > 0)) || rem < 0) { toast('הזן שם התחייבות ויתרה תקינה', 'error'); return; }
    savingRef.current = true;
    setSaving('loan');
    setSaveError('');
    try {
    const prior = editingLoanId != null ? (data.loans || []).find(l => l.id === editingLoanId) : null;
    const ok = prior ? await updateItem(save, 'loans', editingLoanId, { name: loanName.trim(), ...loanEditPatch(prior, { monthly: loanMonthly, remaining: loanRemaining, asOf: prior.asOf, rate: prior.rate }, localISODate().slice(0, 7), localISODate()) }) : await addItem(save, 'loans', {
      name: loanName.trim(),
      lender: '',
      remaining: rem,
      monthly: Math.max(0, parseFloat(loanMonthly) || 0),
      original: rem,
      rate: 0,
      asOf: localISODate()
    });
    if (ok === false) { setSaveError('loan'); return; }
    toast(prior ? 'ההתחייבות עודכנה' : 'התחייבות נוספה', 'success');
    if (prior) { closeLoan(); return; }
    setLoanName('');
    setLoanRemaining('');
    setLoanMonthly('');
    } catch {
      setSaveError('loan');
    } finally {
      savingRef.current = false;
      setSaving('');
    }
  }

  const sortedAssets = [...assets].sort((a, b) => (b.amount || 0) - (a.amount || 0));
  const sortedLoans = [...loans].sort((a, b) => (b.remaining || 0) - (a.remaining || 0));
  const barMax = Math.max(totalAssets, totalLiabilities, 1);

  return (
    <div>
      <section className={styles.hero}>
        <div className={styles.heroLabel}>שווי נקי</div>
        <div className={styles.heroValue + ' ' + (netWorth < 0 ? styles.kpiNeg : styles.kpiPos)}><Amount value={netWorth} format={fmt} /></div>
        <div className={styles.heroSub}>
          <span className={styles.kpiPos}>נכסים {fmt(totalAssets)}</span>
          <span aria-hidden="true"> · </span>
          <span className={styles.kpiNeg}>התחייבויות {fmt(totalLiabilities)}</span>
        </div>
        <div className={styles.bars}>
          <div className={styles.barCol}>
            <div className={styles.barTrack}><div className={styles.barFillPos} style={{ height: (totalAssets / barMax) * 100 + '%' }} /></div>
            <div className={styles.barLabel}>נכסים</div>
          </div>
          <div className={styles.barCol}>
            <div className={styles.barTrack}><div className={styles.barFillNeg} style={{ height: (totalLiabilities / barMax) * 100 + '%' }} /></div>
            <div className={styles.barLabel}>התחייבויות</div>
          </div>
        </div>
      </section>

      <div className={styles.cols}>
        <section className={styles.cardPos}>
          <header className={styles.cardHead}>
            <h3 className={styles.cardTitle}><span className={styles.dotPos} aria-hidden="true" />נכסים</h3>
            <span className={styles.kpiPos + ' ' + styles.cardTotal}>{fmt(totalAssets)}</span>
          </header>
          {sortedAssets.length ? (
            <ul className={styles.list}>
              {sortedAssets.map(a => (
                <li key={a.id} className={styles.row}>
                  <div className={styles.rowMain}>
                    <div className={styles.assetName}>{a.name}</div>
                    <div className={styles.rowMeta}>{a.category || 'אחר'}{totalAssets > 0 ? ' · ' + Math.round(((a.amount || 0) / totalAssets) * 100) + '%' : ''}</div>
                  </div>
                  <span className={styles.num}>{fmt(a.amount)}</span>
                  <ActionMenu><EditButton title={`ערוך · ${a.name}`} onClick={() => editAsset(a)} /><DeleteButton title={`מחק · ${a.name}`} onClick={() => removeItem(save, 'assets', a.id, `${a.name} נמחק`)} /></ActionMenu>
                </li>
              ))}
            </ul>
          ) : (
            <div className={styles.empty}>עוד לא הוספת נכסים. לחץ להוספה.</div>
          )}
          <div className={styles.cardFoot}>
            {showAsset ? (
              <AddForm open className={styles.form} onEscape={closeAsset}>
                <label className={styles.formField}>שם הנכס<input className={styles.input} placeholder="שם הנכס" aria-label="שם הנכס" value={name} onChange={e => setName(e.target.value)} /></label>
                <label className={styles.formField}>סוג הנכס<select aria-label="סוג הנכס" className={styles.input} value={category} onChange={e => setCategory(e.target.value)}>
                  {ASSET_CATS.map(c => <option key={c} value={c}>{c}</option>)}
                </select></label>
                <label className={styles.formField}>סכום הנכס<input className={styles.input + ' ' + styles.amountInput} type="number" inputMode="decimal" placeholder="סכום" aria-label="סכום הנכס" value={amount} onChange={e => setAmount(e.target.value)} onKeyDown={e => e.key === 'Enter' && submit()} /></label>
                {saveError === 'asset' && <p className={styles.saveError} role="alert">הנכס לא נשמר. הפרטים נשארו בטופס — אפשר לנסות שוב.</p>}
                <div className={styles.formActions}>
                  <Button disabled={!!saving} onClick={submit}>{saving === 'asset' ? 'שומר…' : editingAssetId != null ? 'שמור' : 'הוסף'}</Button>
                  <Button variant="ghost" onClick={closeAsset}>ביטול</Button>
                </div>
              </AddForm>
            ) : (
              <button type="button" className={styles.addBtn} onClick={() => setShowAsset(true)}>+ הוספת נכס</button>
            )}
          </div>
        </section>

        <section className={styles.cardNeg}>
          <header className={styles.cardHead}>
            <h3 className={styles.cardTitle}><span className={styles.dotNeg} aria-hidden="true" />התחייבויות</h3>
            <span className={styles.kpiNeg + ' ' + styles.cardTotal}>{fmt(totalLiabilities)}</span>
          </header>
          {sortedLoans.length ? (
            <ul className={styles.list}>
              {sortedLoans.map(l => (
                <li key={l.id} className={styles.row}>
                  <div className={styles.rowMain}>
                    <div className={styles.assetName}>{l.name}</div>
                    <div className={styles.rowMeta}>{l.monthly > 0 ? 'החזר חודשי ' + fmt(l.monthly) : 'ללא החזר חודשי'}</div>
                  </div>
                  <span className={styles.num + ' ' + styles.kpiNeg}>{fmt(l.remaining)}</span>
                  {l.fromMortgage ? <span className={styles.rowMeta}>ממסך המשכנתא</span> : <ActionMenu><EditButton title={`ערוך · ${l.name}`} onClick={() => editLoan(l)} /><DeleteButton title={`מחק · ${l.name}`} onClick={() => removeItem(save, 'loans', l.id, `${l.name} נמחקה`)} /></ActionMenu>}
                </li>
              ))}
            </ul>
          ) : (
            <div className={styles.empty}>עוד לא הוספת התחייבויות. לחץ להוספה.</div>
          )}
          <div className={styles.cardFoot}>
            {showLoan ? (
              <AddForm open className={styles.form} onEscape={closeLoan}>
                <label className={styles.formField}>שם ההתחייבות<input className={styles.input} placeholder="שם ההתחייבות" aria-label="שם ההתחייבות" value={loanName} onChange={e => setLoanName(e.target.value)} /></label>
                <label className={styles.formField}>יתרת ההתחייבות<input className={styles.input + ' ' + styles.amountInput} type="number" inputMode="decimal" placeholder="יתרה" aria-label="יתרת ההתחייבות" value={loanRemaining} onChange={e => setLoanRemaining(e.target.value)} /></label>
                <label className={styles.formField}>החזר חודשי להתחייבות<input className={styles.input + ' ' + styles.amountInput} type="number" inputMode="decimal" placeholder="החזר חודשי" aria-label="החזר חודשי להתחייבות" value={loanMonthly} onChange={e => setLoanMonthly(e.target.value)} onKeyDown={e => e.key === 'Enter' && submitLoan()} /></label>
                {saveError === 'loan' && <p className={styles.saveError} role="alert">ההתחייבות לא נשמרה. הפרטים נשארו בטופס — אפשר לנסות שוב.</p>}
                <div className={styles.formActions}>
                  <Button disabled={!!saving} onClick={submitLoan}>{saving === 'loan' ? 'שומר…' : editingLoanId != null ? 'שמור' : 'הוסף'}</Button>
                  <Button variant="ghost" onClick={closeLoan}>ביטול</Button>
                </div>
              </AddForm>
            ) : (
              <button type="button" className={styles.addBtn} onClick={() => setShowLoan(true)}>+ הוספת התחייבות</button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
