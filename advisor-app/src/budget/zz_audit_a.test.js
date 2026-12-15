import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { loanAt, deferLoanPatch, loanEditPatch, loanMoneyPatch, scheduledPayment } from './loanMath.js';
import { loanMonthsLeft, loansNow } from './monthUtils.js';
const bal = (l, ks) => ks.map(k => k + ':' + loanAt(l, k).remaining + '/' + loanAt(l, k).monthly).join(' ');
const M = ['2026-11','2026-12','2027-01','2027-02','2027-03','2027-04'];
const ap = (l, p) => ({ ...l, ...p });
const T = '2026-12-15';
it('audit', () => {
  const out=[]; const log = (...a) => out.push(a.join(' ')); 
  let base = { remaining: 1000, monthly: 500, asOf: '2026-11-10', rate: 0, monthsLeft: 2, monthsLeftAnchor: '2026-11' };
  log('BASE', bal(base, M));
  let d1 = ap(base, deferLoanPatch(base, '2026-12'));
  log('DEFER DEC', bal(d1, M), JSON.stringify(d1.schedule), JSON.stringify(d1.deferShown));
  log('monthsLeft', M.map(k => k + ':' + loanMonthsLeft(d1, k)).join(' '));
  let d2 = ap(d1, deferLoanPatch(d1, '2027-01'));
  log('DEFER JAN TOO', bal(d2, M), JSON.stringify(d2.schedule), JSON.stringify(d2.deferShown));
  log('monthsLeft', M.map(k => k + ':' + loanMonthsLeft(d2, k)).join(' '));
  // next already scheduled
  let pre = ap(base, { schedule: { '2027-01': 300 } });
  let d3 = ap(pre, deferLoanPatch(pre, '2026-12'));
  log('NEXT HAS OVERRIDE 300', bal(pre, M), '=>', bal(d3, M), 'monthsLeft', M.map(k => loanMonthsLeft(d3, k)).join(','));
  // ending in deferred month
  let end = { remaining: 500, monthly: 500, asOf: '2026-11-10', rate: 0, monthsLeft: 1, monthsLeftAnchor: '2026-11' };
  let e1 = ap(end, deferLoanPatch(end, '2026-12'));
  log('END IN DEC base', bal(end, M), 'deferred', bal(e1, M), JSON.stringify(e1.deferShown), 'ML', M.map(k => loanMonthsLeft(e1, k)).join(','));
  // rate>0
  let r = { remaining: 1000, monthly: 100, asOf: '2026-11-10', rate: 12 };
  let r1 = ap(r, deferLoanPatch(r, '2026-12'));
  log('RATE base', bal(r, M)); log('RATE deferred', bal(r1, M));
  // stale held: defer Jan, then raise Dec payment
  let f = { remaining: 1000, monthly: 100, asOf: '2026-11-10', rate: 0 };
  let f1 = ap(f, deferLoanPatch(f, '2027-01'));
  log('FUT DEFER', bal(f1, M));
  let p = loanEditPatch(f1, { monthly: 500, remaining: '900', rate: 0, asOf: '2026-11-10' }, '2026-12', T);
  log('patch raise Dec pay (form remaining=shown)', JSON.stringify(p));
  let f2 = ap(f1, p); log('after raise Dec', bal(f2, M));
  let p2 = loanEditPatch(f1, { monthly: 500, remaining: String(loanAt(f1,'2026-12').remaining), rate: 0, asOf: f1.asOf }, '2026-12', T);
  log('patch2', JSON.stringify(p2)); log('after', bal(ap(f1,p2), M));
  // rate change after deferral (future)
  let r2 = ap(f1, loanEditPatch(f1, { monthly: 100, remaining: '900', rate: 12, asOf: f1.asOf }, '2026-12', T));
  log('RATE CHANGE after future defer', bal(r2, M), JSON.stringify(r2.deferShown), JSON.stringify(r2.schedule), r2.asOf);
  // current-month deferral then rebase in Dec
  let c1 = ap({ ...f, rate: 12 }, deferLoanPatch({ ...f, rate: 12 }, '2026-12'));
  log('CUR DEFER rate12', bal(c1, M));
  let c2 = ap(c1, loanEditPatch(c1, { monthly: 100, remaining: '950', rate: 12, asOf: c1.asOf }, '2026-12', T));
  log('REBASE in Dec', bal(c2, M), JSON.stringify(c2.deferShown), JSON.stringify(c2.schedule), c2.asOf);
  // restore via edit
  let rs = ap(d1, loanEditPatch(d1, { monthly: 500, remaining: '1000', rate: 0, asOf: d1.asOf }, '2026-12', T));
  log('RESTORE DEC', bal(rs, M), JSON.stringify(rs.schedule), JSON.stringify(rs.deferShown), 'ML', M.map(k => loanMonthsLeft(rs, k)).join(','));
  // edit later month after defer
  let ed = ap(d1, loanEditPatch(d1, { monthly: 200, remaining: '', rate:0, asOf: d1.asOf }, '2027-01', T));
  log('EDIT JAN 200', bal(ed, M), JSON.stringify(ed.schedule));
  // future restore Jan deferral with 0->500
  let fr = ap(f1, loanEditPatch(f1, { monthly: 100 }, '2027-01', T));
  log('FUT RESTORE JAN', bal(fr, M), JSON.stringify(fr.schedule), JSON.stringify(fr.deferShown));
  // legacy no deferShown
  let lg = { ...base, schedule: { '2026-12': 0, '2027-01': 500 }, rate: 12 };
  log('LEGACY rate12', bal(lg, M));
  // asOf after deferred month
  let a = { remaining: 1000, monthly: 500, asOf: '2027-02-01', rate: 0, monthsLeft: 4, monthsLeftAnchor: '2026-11' };
  let a1 = ap(a, deferLoanPatch(a, '2026-12'));
  log('ASOF AFTER', bal(a1, M), 'ML', M.map(k => loanMonthsLeft(a1, k)).join(','), 'base ML', M.map(k => loanMonthsLeft(a, k)).join(','));
  // untracked
  let u = { monthly: 500, monthsLeft: 3, monthsLeftAnchor: '2026-11' };
  let u1 = ap(u, deferLoanPatch(u, '2026-12'));
  log('UNTRACKED', bal(u1, M), JSON.stringify(u1.deferShown), 'ML', M.map(k => loanMonthsLeft(u1, k)).join(','), 'base', M.map(k => loanMonthsLeft(u, k)).join(','));
  // year rollover
  let y = { remaining: 3000, monthly: 500, asOf: '2026-11-10', rate: 0 };
  let y1 = ap(y, deferLoanPatch(y, '2026-12')); let y2 = ap(y1, deferLoanPatch(y1, '2027-01'));
  log('ROLL', bal(y2, M), JSON.stringify(y2.schedule));
  let dec = ap(y, deferLoanPatch(y, '2026-12'));
  log('DEC->JAN key', Object.keys(dec.schedule).join());
  // defer when next is 0 override
  let z = ap(base, { schedule: { '2027-01': 0 } });
  let z1 = ap(z, deferLoanPatch(z, '2026-12'));
  log('NEXT ZERO', bal(z, M), '=>', bal(z1, M));
  // double defer same month
  log('DOUBLE SAME', JSON.stringify(deferLoanPatch(d1, '2026-12')));
  // balance zero deferral shown
  // later asOf before FIRST_ANCHOR
  let o = { remaining: 1000, monthly: 500, asOf: '2026-05-01', rate: 0 };
  log('OLD ASOF', bal(ap(o, deferLoanPatch(o, '2026-12')), M));
  // defer Nov (anchor)
  let n = ap(base, deferLoanPatch(base, '2026-11'));
  log('DEFER ANCHOR NOV', bal(n, M), JSON.stringify(n.deferShown));
writeFileSync('C:/Users/david/AppData/Local/Temp/claude/s/258973422122/scratchpad/out.txt', out.join('\n'));
});
