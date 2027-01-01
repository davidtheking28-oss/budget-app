import { useRef, useState } from 'react';
import { useClientBudget } from './useClientBudget.js';
import Skeleton from '../components/Skeleton.jsx';
import AddForm from '../components/AddForm.jsx';
import Hero from '../components/Hero.jsx';
import { Card, CardGrid, Row } from '../components/Rows.jsx';
import ErrorState from '../components/ErrorState.jsx';
import Button from '../components/Button.jsx';
import DeleteButton from '../components/DeleteButton.jsx';
import ActionMenu from '../components/ActionMenu.jsx';
import EditButton from '../components/EditButton.jsx';
import { stableColor } from '../categories.js';
import { formatDate } from './monthUtils.js';
import { toast } from '../toast.js';
import { addItem, updateItem, removeItem } from './itemHelpers.js';
import CollapsibleSection from '../components/CollapsibleSection.jsx';
import styles from './Subscriptions.module.css';
import { fmt } from '../format.js';
import Amount from '../components/Amount.jsx';

const CYCLE_LABELS = { monthly: 'חודשי', annual: 'שנתי', weekly: 'שבועי' };
const CYCLE_AMOUNT_SUFFIX = { monthly: '', annual: ' לשנה', weekly: ' לשבוע' };
export function monthlyEquivalent(cycle, amount) {
  return { monthly: amount, annual: amount / 12, weekly: amount * 52 / 12 }[cycle] ?? amount;
}
const SUB_CATEGORIES = ['סטרימינג', 'סלולרי', 'מוזיקה', 'פודקאסטים', 'תוכנה', 'כלי AI', 'אחסון ענן', 'כושר', 'משחקי וידאו', 'עיתונות', 'חינוך', 'אחר'];
const INSURANCE_TYPES = ['בריאות', 'חיים', 'רכוש', 'ביטוח חובה', 'ביטוח מקיף', 'תאונות אישיות', 'ביטוח לאומי'];

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const diff = new Date(dateStr) - new Date();
  return Math.ceil(diff / 86400000);
}

export default function Subscriptions({ clientUserId, advisorId, only }) {
  const { data, loading, error, reload, save } = useClientBudget(clientUserId, advisorId);
  const savingRef = useRef(false);
  const [saving, setSaving] = useState('');
  const [saveError, setSaveError] = useState('');

  async function saveForm(key, operation) {
    if (savingRef.current) return false;
    savingRef.current = true;
    setSaving(key);
    setSaveError('');
    try {
      const ok = await operation();
      if (!ok) setSaveError(key);
      return ok;
    } catch {
      setSaveError(key);
      return false;
    } finally {
      savingRef.current = false;
      setSaving('');
    }
  }


  const [subForm, setSubForm] = useState({ name: '', category: SUB_CATEGORIES[0], amount: '', cycle: 'monthly', nextDate: '' });
  const [editingSubId, setEditingSubId] = useState(null);

  function resetSubForm() { setSubForm({ name: '', category: SUB_CATEGORIES[0], amount: '', cycle: 'monthly', nextDate: '' }); setEditingSubId(null); }
  async function submitSub() {
    const amount = parseFloat(subForm.amount);
    if (!subForm.name.trim()) { toast('מה שם השירות?', 'error'); return; }
    if (!amount || amount <= 0) { toast('כמה עולה המנוי?', 'error'); return; }
    const patch = { name: subForm.name.trim(), category: subForm.category, amount, cycle: subForm.cycle, nextDate: subForm.nextDate };
    const ok = await saveForm('sub', () => editingSubId != null ? updateItem(save, 'subscriptions', editingSubId, patch) : addItem(save, 'subscriptions', { ...patch, active: true }));
    if (!ok) return;
    toast(editingSubId != null ? 'המנוי עודכן' : 'המנוי נוסף', 'success');
    resetSubForm();
  }
  function startEditSub(s) { setEditingSubId(s.id); setSubForm({ name: s.name || '', category: s.category || SUB_CATEGORIES[0], amount: s.amount || '', cycle: s.cycle || 'monthly', nextDate: s.nextDate || '' }); }

  const [insForm, setInsForm] = useState({ name: '', monthly: '', type: INSURANCE_TYPES[0] });
  const [editingInsId, setEditingInsId] = useState(null);
  const [groomForm, setGroomForm] = useState({ name: '', monthly: '' });
  const [editingGroomId, setEditingGroomId] = useState(null);
  const [eventForm, setEventForm] = useState({ name: '', annual: '' });
  const [editingEventId, setEditingEventId] = useState(null);
  const [eduForm, setEduForm] = useState({ name: '', monthly: '' });
  const [editingEduId, setEditingEduId] = useState(null);
  const [annualExpForm, setAnnualExpForm] = useState({ name: '', annual: '' });
  const [editingAnnualExpId, setEditingAnnualExpId] = useState(null);

  function resetInsForm() { setInsForm({ name: '', monthly: '', type: INSURANCE_TYPES[0] }); setEditingInsId(null); }
  async function submitInsurance() {
    const monthly = parseFloat(insForm.monthly) || 0;
    if (!insForm.name.trim() || !(monthly > 0)) { toast('נדרשים שם ביטוח וסכום חודשי', 'error'); return; }
    const patch = { name: insForm.name.trim(), monthly, type: insForm.type };
    const ok = await saveForm('insurance', () => editingInsId != null ? updateItem(save, 'insurances', editingInsId, patch) : addItem(save, 'insurances', patch));
    if (!ok) return;
    toast(editingInsId != null ? 'הביטוח עודכן' : 'ביטוח נוסף', 'success');
    resetInsForm();
  }
  function startEditInsurance(x) { setEditingInsId(x.id); setInsForm({ name: x.name || '', monthly: x.monthly || '', type: x.type || INSURANCE_TYPES[0] }); }

  function resetGroomForm() { setGroomForm({ name: '', monthly: '' }); setEditingGroomId(null); }
  async function submitGroom() {
    const monthly = parseFloat(groomForm.monthly) || 0;
    if (!groomForm.name.trim() || !(monthly > 0)) { toast('נדרשים שם וסכום חודשי', 'error'); return; }
    const patch = { name: groomForm.name.trim(), monthly };
    const ok = await saveForm('groom', () => editingGroomId != null ? updateItem(save, 'grooming', editingGroomId, patch) : addItem(save, 'grooming', patch));
    if (!ok) return;
    toast(editingGroomId != null ? 'הפריט עודכן' : 'פריט נוסף', 'success');
    resetGroomForm();
  }
  function startEditGroom(x) { setEditingGroomId(x.id); setGroomForm({ name: x.name || '', monthly: x.monthly || '' }); }

  function resetEventForm() { setEventForm({ name: '', annual: '' }); setEditingEventId(null); }
  async function submitEvent() {
    const annual = parseFloat(eventForm.annual) || 0;
    if (!eventForm.name.trim() || !(annual > 0)) { toast('נדרשים שם ועלות שנתית', 'error'); return; }
    const patch = { name: eventForm.name.trim(), annual };
    const ok = await saveForm('event', () => editingEventId != null ? updateItem(save, 'events', editingEventId, patch) : addItem(save, 'events', patch));
    if (!ok) return;
    toast(editingEventId != null ? 'האירוע עודכן' : 'אירוע נוסף', 'success');
    resetEventForm();
  }
  function startEditEvent(x) { setEditingEventId(x.id); setEventForm({ name: x.name || '', annual: x.annual || '' }); }

  function resetEduForm() { setEduForm({ name: '', monthly: '' }); setEditingEduId(null); }
  async function submitEdu() {
    const monthly = parseFloat(eduForm.monthly) || 0;
    if (!eduForm.name.trim() || !(monthly > 0)) { toast('נדרשים שם וסכום חודשי', 'error'); return; }
    const patch = { name: eduForm.name.trim(), monthly };
    const ok = await saveForm('edu', () => editingEduId != null ? updateItem(save, 'education', editingEduId, patch) : addItem(save, 'education', patch));
    if (!ok) return;
    toast(editingEduId != null ? 'הפריט עודכן' : 'פריט נוסף', 'success');
    resetEduForm();
  }
  function startEditEdu(x) { setEditingEduId(x.id); setEduForm({ name: x.name || '', monthly: x.monthly || '' }); }

  function resetAnnualExpForm() { setAnnualExpForm({ name: '', annual: '' }); setEditingAnnualExpId(null); }
  async function submitAnnualExp() {
    const annual = parseFloat(annualExpForm.annual) || 0;
    if (!annualExpForm.name.trim() || !(annual > 0)) { toast('נדרשים שם ועלות שנתית', 'error'); return; }
    const patch = { name: annualExpForm.name.trim(), annual };
    const ok = await saveForm('annual', () => editingAnnualExpId != null ? updateItem(save, 'annualExpenses', editingAnnualExpId, patch) : addItem(save, 'annualExpenses', patch));
    if (!ok) return;
    toast(editingAnnualExpId != null ? 'ההוצאה עודכנה' : 'הוצאה נוספה', 'success');
    resetAnnualExpForm();
  }
  function startEditAnnualExp(x) { setEditingAnnualExpId(x.id); setAnnualExpForm({ name: x.name || '', annual: x.annual || '' }); }

  if (error) return <ErrorState onRetry={reload} />;
  if (loading || !data) {
    return (
      <div>
        <Skeleton height="60px" radius="8px" style={{ marginBottom: 10 }} />
        <Skeleton height="60px" radius="8px" />
      </div>
    );
  }

  const subs = data.subscriptions || [];
  const activeSubsCount = subs.filter(x => x.active).length;
  // matches subME() in the client app: an inactive subscription contributes nothing
  const monthlySubsCost = subs.reduce((s, x) => s + (x.active ? monthlyEquivalent(x.cycle, x.amount || 0) : 0), 0);
  const subShares = subs
    .filter(s => s.active)
    .map(s => ({ name: s.name, monthly: monthlyEquivalent(s.cycle, s.amount || 0) }))
    .sort((a, b) => b.monthly - a.monthly);
  const in7Days = new Date();
  in7Days.setDate(in7Days.getDate() + 7);
  const renewingSoon = subs.filter(s => s.nextDate && s.nextDate >= new Date().toLocaleDateString('en-CA') && s.nextDate <= in7Days.toLocaleDateString('en-CA'));

  const activeSubs = subs.filter(s => s.active);
  const subsByCategory = {};
  activeSubs.forEach(s => { (subsByCategory[s.category] = subsByCategory[s.category] || []).push(s); });
  const tips = [
    ...renewingSoon.filter(s => s.active).map(s => ({ name: `${s.name} מתחדש בקרוב`, sub: `ב־${formatDate(s.nextDate)} · ${fmt(monthlyEquivalent(s.cycle, s.amount || 0))} בחודש` })),
    ...Object.entries(subsByCategory).filter(([, list]) => list.length >= 2).map(([category, list]) => {
      const cheapest = Math.min(...list.map(s => monthlyEquivalent(s.cycle, s.amount || 0)));
      return { name: `${list.length} מנויים בקטגוריית ${category}`, sub: `אפשר לשקול לוותר על אחד מהם · חיסכון של עד ${fmt(cheapest)} בחודש` };
    })
  ];

  const insurances = [...(data.insurances || [])].sort((a, b) => (b.monthly || 0) - (a.monthly || 0));
  const insurancesMonthly = insurances.reduce((s, x) => s + (x.monthly || 0), 0);
  const grooming = [...(data.grooming || [])].sort((a, b) => (b.monthly || 0) - (a.monthly || 0));
  const groomingMonthly = grooming.reduce((s, x) => s + (x.monthly || 0), 0);
  const events = [...(data.events || [])].sort((a, b) => (b.annual || 0) - (a.annual || 0));
  const eventsMonthly = events.reduce((s, x) => s + (x.annual || 0) / 12, 0);
  const education = [...(data.education || [])].sort((a, b) => (b.monthly || 0) - (a.monthly || 0));
  const educationMonthly = education.reduce((s, x) => s + (x.monthly || 0), 0);
  const annualExpenses = [...(data.annualExpenses || [])].sort((a, b) => (b.annual || 0) - (a.annual || 0));
  const annualExpensesMonthly = annualExpenses.reduce((s, x) => s + (x.annual || 0) / 12, 0);
  const totalMonthlyCommitments = monthlySubsCost + insurancesMonthly + groomingMonthly + eventsMonthly + educationMonthly + annualExpensesMonthly;

  return (
    <div>
      {!only && <Hero
        tone="neutral"
        label="הוצאות קבועות בחודש"
        value={<Amount value={totalMonthlyCommitments} format={fmt} />}
        note={`${fmt(totalMonthlyCommitments * 12)} בשנה`}
        side={[
          { label: 'מנויים פעילים', value: String(activeSubsCount), meta: monthlySubsCost > 0 ? `${fmt(monthlySubsCost)} בחודש` : null },
          { label: 'ביטוחים', value: fmt(insurancesMonthly) }
        ]}
      />}

      {!only && tips.length > 0 && (
        <CardGrid single>
          <Card title="הצעות לחיסכון ותשומת לב">
            {tips.map((t, i) => <Row key={i} name={t.name} sub={t.sub} />)}
          </Card>
        </CardGrid>
      )}
      <div className={only ? undefined : styles.sectionsGrid}>
      {(!only || only === 'subs') && <div className={styles.section + (subs.length ? '' : ' ' + styles.sectionEmptyCard)}>
        <CollapsibleSection title={<>מנויים<span className={styles.countBadge}>{subs.length}</span>{monthlySubsCost > 0 ? ` · ${fmt(monthlySubsCost)} לחודש` : ''}</>}>
        {!subs.length && <div className={styles.sectionEmpty}>אין מנויים רשומים</div>}
        <AddForm label="הוסף מנוי" open={editingSubId != null} className={styles.form}>
          <input className={styles.input} placeholder="שם המנוי" aria-label="שם המנוי" value={subForm.name} onChange={e => setSubForm({ ...subForm, name: e.target.value })} />
          <select aria-label="קטגוריית המנוי" className={styles.input} value={subForm.category} onChange={e => setSubForm({ ...subForm, category: e.target.value })}>
            {SUB_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <input className={styles.input} type="number" inputMode="decimal" placeholder="סכום" aria-label="סכום המנוי" value={subForm.amount} onChange={e => setSubForm({ ...subForm, amount: e.target.value })} />
          <select aria-label="תדירות החיוב" className={styles.input} value={subForm.cycle} onChange={e => setSubForm({ ...subForm, cycle: e.target.value })}>
            <option value="monthly">חודשי</option>
            <option value="annual">שנתי</option>
            <option value="weekly">שבועי</option>
          </select>
          <input className={styles.input} type="date" placeholder="חידוש הבא" aria-label="תאריך החידוש הבא" value={subForm.nextDate} onChange={e => setSubForm({ ...subForm, nextDate: e.target.value })} />
          {saveError === 'sub' && <p className={styles.saveError} role="alert">הפריט לא נשמר. הפרטים נשארו בטופס — אפשר לנסות שוב.</p>}
          <Button disabled={!!saving} onClick={submitSub}>{saving === 'sub' ? 'שומר…' : editingSubId != null ? 'שמור' : 'הוסף מנוי'}</Button>
          {editingSubId != null && <Button variant="ghost" disabled={!!saving} onClick={resetSubForm}>ביטול</Button>}
        </AddForm>
        {subShares.length > 1 && (
          <>
            <div className={styles.miniBar}>
              {subShares.map(s => (
                <div
                  key={s.name}
                  className={styles.miniBarSeg}
                  style={{ width: (s.monthly / monthlySubsCost * 100) + '%', background: stableColor(s.name) }}
                  title={`${s.name}: ${fmt(s.monthly)} בחודש (${Math.round(s.monthly / monthlySubsCost * 100)}%)`}
                />
              ))}
            </div>
            <div className={styles.miniBarLegend}>
              {subShares.map(s => (
                <div className={styles.miniBarLegendRow} key={s.name}>
                  <span className={styles.dot} style={{ background: stableColor(s.name) }} />
                  <span className={styles.miniBarLegendName}>{s.name}</span>
                  <span className={styles.miniBarLegendPct}>{Math.round(s.monthly / monthlySubsCost * 100)}%</span>
                </div>
              ))}
            </div>
          </>
        )}
        {subs.length ? (
          <div className={styles.list}>
            {subs.map((s, i) => {
              const days = daysUntil(s.nextDate);
              const soon = days !== null && days >= 0 && days <= 7;
              const overdue = days !== null && days < 0;
              return (
                <div key={s.id} className={styles.row} style={{ animationDelay: Math.min(i * 0.022, 0.12) + 's' }}>
                  <div className={styles.rowMain} role="button" tabIndex={0} onClick={() => startEditSub(s)} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), startEditSub(s))}>
                    <div className={styles.nameRow}>
                      {subShares.length > 1 && <span className={styles.dot} style={{ background: stableColor(s.name) }} />}
                      <div>
                        <div className={styles.name}>{s.name}{overdue && <span className={styles.overdueBadge}>באיחור</span>}{soon && <span className={styles.soonBadge}>{days === 0 ? 'היום' : 'בעוד ' + days + ' ימים'}</span>}</div>
                        <div className={styles.meta}>{CYCLE_LABELS[s.cycle] || s.cycle}{s.nextDate ? ' · חידוש ' + formatDate(s.nextDate) : ''}</div>
                      </div>
                    </div>
                    <div className={styles.amount}>{fmt(s.amount || 0)}<span className={styles.amountSuffix}>{CYCLE_AMOUNT_SUFFIX[s.cycle] || ''}</span></div>
                  </div>
                  <ActionMenu><EditButton title={`ערוך · ${s.name}`} onClick={() => startEditSub(s)} /><DeleteButton title={`מחק · ${s.name}`} onClick={() => removeItem(save, 'subscriptions', s.id, `${s.name} נמחק`)} /></ActionMenu>
                </div>
              );
            })}
          </div>
        ) : null}
      </CollapsibleSection>
      </div>}

      {(!only || only === 'insurances') && <div className={styles.section + (insurances.length ? '' : ' ' + styles.sectionEmptyCard)}>
        <CollapsibleSection title={<>ביטוחים<span className={styles.countBadge}>{insurances.length}</span>{insurancesMonthly > 0 ? ` · ${fmt(insurancesMonthly)} לחודש` : ''}</>}>
        {!insurances.length && <div className={styles.sectionEmpty}>אין ביטוחים רשומים</div>}
        <AddForm label="הוסף ביטוח" open={editingInsId != null} className={styles.form}>
          <input className={styles.input} placeholder="שם הביטוח" aria-label="שם הביטוח" value={insForm.name} onChange={e => setInsForm({ ...insForm, name: e.target.value })} />
          <select aria-label="סוג הביטוח" className={styles.input} value={insForm.type} onChange={e => setInsForm({ ...insForm, type: e.target.value })}>
            {INSURANCE_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
          <input className={styles.input} type="number" inputMode="decimal" placeholder="סכום חודשי" aria-label="סכום חודשי לביטוח" value={insForm.monthly} onChange={e => setInsForm({ ...insForm, monthly: e.target.value })} />
          {saveError === 'insurance' && <p className={styles.saveError} role="alert">הפריט לא נשמר. הפרטים נשארו בטופס — אפשר לנסות שוב.</p>}
          <Button disabled={!!saving} onClick={submitInsurance}>{saving === 'insurance' ? 'שומר…' : editingInsId != null ? 'שמור' : 'הוסף ביטוח'}</Button>
          {editingInsId != null && <Button variant="ghost" disabled={!!saving} onClick={resetInsForm}>ביטול</Button>}
        </AddForm>
        {insurances.length ? (
          <div className={styles.list}>
            {insurances.map((x, i) => (
              <div key={x.id} className={styles.row} style={{ animationDelay: Math.min(i * 0.022, 0.12) + 's' }}>
                <div className={styles.rowMain} role="button" tabIndex={0} onClick={() => startEditInsurance(x)} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), startEditInsurance(x))}>
                  <div>
                    <div className={styles.name}>{x.name}</div>
                    {x.type && <div className={styles.meta}>{x.type}</div>}
                  </div>
                  <div className={styles.amount}>{fmt(x.monthly || 0)}</div>
                </div>
                <ActionMenu><EditButton title={`ערוך · ${x.name}`} onClick={() => startEditInsurance(x)} /><DeleteButton title={`מחק · ${x.name}`} onClick={() => removeItem(save, 'insurances', x.id, `${x.name} נמחק`)} /></ActionMenu>
              </div>
            ))}
          </div>
        ) : null}
      </CollapsibleSection>
      </div>}

      {(!only || only === 'grooming') && <div className={styles.section + (grooming.length ? '' : ' ' + styles.sectionEmptyCard)}>
        <CollapsibleSection title={<>טיפוח וקוסמטיקה<span className={styles.countBadge}>{grooming.length}</span>{groomingMonthly > 0 ? ` · ${fmt(groomingMonthly)} לחודש` : ''}</>}>
        {!grooming.length && <div className={styles.sectionEmpty}>אין פריטים רשומים</div>}
        <AddForm label="הוסף פריט" open={editingGroomId != null} className={styles.form}>
          <input className={styles.input} placeholder="שם הפריט" aria-label="שם הפריט" value={groomForm.name} onChange={e => setGroomForm({ ...groomForm, name: e.target.value })} />
          <input className={styles.input} type="number" inputMode="decimal" placeholder="סכום חודשי" aria-label="סכום חודשי" value={groomForm.monthly} onChange={e => setGroomForm({ ...groomForm, monthly: e.target.value })} />
          {saveError === 'groom' && <p className={styles.saveError} role="alert">הפריט לא נשמר. הפרטים נשארו בטופס — אפשר לנסות שוב.</p>}
          <Button disabled={!!saving} onClick={submitGroom}>{saving === 'groom' ? 'שומר…' : editingGroomId != null ? 'שמור' : 'הוסף'}</Button>
          {editingGroomId != null && <Button variant="ghost" disabled={!!saving} onClick={resetGroomForm}>ביטול</Button>}
        </AddForm>
        {grooming.length ? (
          <div className={styles.list}>
            {grooming.map((x, i) => (
              <div key={x.id} className={styles.row} style={{ animationDelay: Math.min(i * 0.022, 0.12) + 's' }}>
                <div className={styles.rowMain} role="button" tabIndex={0} onClick={() => startEditGroom(x)} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), startEditGroom(x))}>
                  <div className={styles.name}>{x.name}</div>
                  <div className={styles.amount}>{fmt(x.monthly || 0)}</div>
                </div>
                <ActionMenu><EditButton title={`ערוך · ${x.name}`} onClick={() => startEditGroom(x)} /><DeleteButton title={`מחק · ${x.name}`} onClick={() => removeItem(save, 'grooming', x.id, `${x.name} נמחק`)} /></ActionMenu>
              </div>
            ))}
          </div>
        ) : null}
      </CollapsibleSection>
      </div>}

      {(!only || only === 'events') && <div className={styles.section + (events.length ? '' : ' ' + styles.sectionEmptyCard)}>
        <CollapsibleSection title={<>אירועים ומתנות<span className={styles.countBadge}>{events.length}</span>{eventsMonthly > 0 ? ` · ${fmt(eventsMonthly)} לחודש` : ''}</>}>
        {!events.length && <div className={styles.sectionEmpty}>אין אירועים רשומים</div>}
        <AddForm label="הוסף אירוע" open={editingEventId != null} className={styles.form}>
          <input className={styles.input} placeholder="שם האירוע" aria-label="שם האירוע" value={eventForm.name} onChange={e => setEventForm({ ...eventForm, name: e.target.value })} />
          <input className={styles.input} type="number" inputMode="decimal" placeholder="עלות שנתית" aria-label="עלות שנתית" value={eventForm.annual} onChange={e => setEventForm({ ...eventForm, annual: e.target.value })} />
          {saveError === 'event' && <p className={styles.saveError} role="alert">הפריט לא נשמר. הפרטים נשארו בטופס — אפשר לנסות שוב.</p>}
          <Button disabled={!!saving} onClick={submitEvent}>{saving === 'event' ? 'שומר…' : editingEventId != null ? 'שמור' : 'הוסף'}</Button>
          {editingEventId != null && <Button variant="ghost" disabled={!!saving} onClick={resetEventForm}>ביטול</Button>}
        </AddForm>
        {events.length ? (
          <div className={styles.list}>
            {events.map((x, i) => (
              <div key={x.id} className={styles.row} style={{ animationDelay: Math.min(i * 0.022, 0.12) + 's' }}>
                <div className={styles.rowMain} role="button" tabIndex={0} onClick={() => startEditEvent(x)} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), startEditEvent(x))}>
                  <div className={styles.name}>{x.name}</div>
                  <div className={styles.amount}>{fmt(x.annual || 0)}</div>
                </div>
                <ActionMenu><EditButton title={`ערוך · ${x.name}`} onClick={() => startEditEvent(x)} /><DeleteButton title={`מחק · ${x.name}`} onClick={() => removeItem(save, 'events', x.id, `${x.name} נמחק`)} /></ActionMenu>
              </div>
            ))}
          </div>
        ) : null}
      </CollapsibleSection>
      </div>}

      {(!only || only === 'education') && <div className={styles.section + (education.length ? '' : ' ' + styles.sectionEmptyCard)}>
        <CollapsibleSection title={<>חינוך וחוגים<span className={styles.countBadge}>{education.length}</span>{educationMonthly > 0 ? ` · ${fmt(educationMonthly)} לחודש` : ''}</>}>
        {!education.length && <div className={styles.sectionEmpty}>אין פריטים רשומים</div>}
        <AddForm label="הוסף פריט" open={editingEduId != null} className={styles.form}>
          <input className={styles.input} placeholder="שם הפריט" aria-label="שם הפריט" value={eduForm.name} onChange={e => setEduForm({ ...eduForm, name: e.target.value })} />
          <input className={styles.input} type="number" inputMode="decimal" placeholder="סכום חודשי" aria-label="סכום חודשי" value={eduForm.monthly} onChange={e => setEduForm({ ...eduForm, monthly: e.target.value })} />
          {saveError === 'edu' && <p className={styles.saveError} role="alert">הפריט לא נשמר. הפרטים נשארו בטופס — אפשר לנסות שוב.</p>}
          <Button disabled={!!saving} onClick={submitEdu}>{saving === 'edu' ? 'שומר…' : editingEduId != null ? 'שמור' : 'הוסף'}</Button>
          {editingEduId != null && <Button variant="ghost" disabled={!!saving} onClick={resetEduForm}>ביטול</Button>}
        </AddForm>
        {education.length ? (
          <div className={styles.list}>
            {education.map((x, i) => (
              <div key={x.id} className={styles.row} style={{ animationDelay: Math.min(i * 0.022, 0.12) + 's' }}>
                <div className={styles.rowMain} role="button" tabIndex={0} onClick={() => startEditEdu(x)} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), startEditEdu(x))}>
                  <div className={styles.name}>{x.name}</div>
                  <div className={styles.amount}>{fmt(x.monthly || 0)}</div>
                </div>
                <ActionMenu><EditButton title={`ערוך · ${x.name}`} onClick={() => startEditEdu(x)} /><DeleteButton title={`מחק · ${x.name}`} onClick={() => removeItem(save, 'education', x.id, `${x.name} נמחק`)} /></ActionMenu>
              </div>
            ))}
          </div>
        ) : null}
      </CollapsibleSection>
      </div>}

      {(!only || only === 'annual') && <div className={styles.section + (annualExpenses.length ? '' : ' ' + styles.sectionEmptyCard)}>
        <CollapsibleSection title={<>הוצאות שנתיות<span className={styles.countBadge}>{annualExpenses.length}</span>{annualExpensesMonthly > 0 ? ` · ${fmt(annualExpensesMonthly)} לחודש` : ''}</>}>
        {!annualExpenses.length && <div className={styles.sectionEmpty}>אין הוצאות רשומות</div>}
        <AddForm label="הוסף הוצאה" open={editingAnnualExpId != null} className={styles.form}>
          <input className={styles.input} placeholder="שם ההוצאה" aria-label="שם ההוצאה" value={annualExpForm.name} onChange={e => setAnnualExpForm({ ...annualExpForm, name: e.target.value })} />
          <input className={styles.input} type="number" inputMode="decimal" placeholder="עלות שנתית" aria-label="עלות שנתית" value={annualExpForm.annual} onChange={e => setAnnualExpForm({ ...annualExpForm, annual: e.target.value })} />
          {saveError === 'annual' && <p className={styles.saveError} role="alert">הפריט לא נשמר. הפרטים נשארו בטופס — אפשר לנסות שוב.</p>}
          <Button disabled={!!saving} onClick={submitAnnualExp}>{saving === 'annual' ? 'שומר…' : editingAnnualExpId != null ? 'שמור' : 'הוסף'}</Button>
          {editingAnnualExpId != null && <Button variant="ghost" disabled={!!saving} onClick={resetAnnualExpForm}>ביטול</Button>}
        </AddForm>
        {annualExpenses.length ? (
          <div className={styles.list}>
            {annualExpenses.map((x, i) => (
              <div key={x.id} className={styles.row} style={{ animationDelay: Math.min(i * 0.022, 0.12) + 's' }}>
                <div className={styles.rowMain} role="button" tabIndex={0} onClick={() => startEditAnnualExp(x)} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), startEditAnnualExp(x))}>
                  <div className={styles.name}>{x.name}</div>
                  <div className={styles.amount}>{fmt(x.annual || 0)}</div>
                </div>
                <ActionMenu><EditButton title={`ערוך · ${x.name}`} onClick={() => startEditAnnualExp(x)} /><DeleteButton title={`מחק · ${x.name}`} onClick={() => removeItem(save, 'annualExpenses', x.id, `${x.name} נמחק`)} /></ActionMenu>
              </div>
            ))}
          </div>
        ) : null}
      </CollapsibleSection>
      </div>}
      </div>
    </div>
  );
}
