import { localISODate } from '../budget/monthUtils.js';

export const ONBOARDING = [
  { key: 'whatsapp', label: 'נפתחה קבוצת WhatsApp' },
  { key: 'questionnaire', label: 'מילא שאלון פתיחה' },
  { key: 'uploaded', label: 'העלה מסמכים' },
  { key: 'docsOk', label: 'מסמכים תקינים' }
];

export const MEETINGS = [
  { key: 'm1', title: 'פגישה 1: מיפוי', balance: 'נתוני המיפוי', tasks: 'משימות לאחר פגישה 1', followups: 0 },
  { key: 'm2', title: 'פגישה 2: בניית תוכנית כלכלית', balance: 'תקציב פיילוט', tasks: 'משימות לאחר פגישה 2', followups: 3 },
  { key: 'm3', title: 'פגישה 3: התאמת התוכנית הכלכלית', balance: 'תקציב חדש', tasks: 'משימות לאחר פגישה 3', followups: 3 },
  { key: 'm4', title: 'פגישה 4: מפגש סיום', balance: 'תקציב סופי', tasks: 'משימות לאחר פגישה 4', followups: 0 }
];

export const BUSINESS_MEETINGS = [1, 2, 3, 4, 5, 6].map(n => ({ key: 'm' + n, title: 'מפגש ' + n, balance: 'נתונים כספיים', tasks: 'משימות לאחר מפגש ' + n, followups: 0 }));

export const meetingsOf = raw => raw?.type === 'business' ? BUSINESS_MEETINGS : MEETINGS;

export const emptyJourney = (steps = MEETINGS) => ({
  onboarding: {},
  note: '',
  meetings: Object.fromEntries(steps.map(m => [m.key, { done: false, date: '', summary: '', income: '', expenses: '', tasks: [], followups: Array.from({ length: m.followups }, () => false) }])),
  goals: ['', ''],
  recommendation: { requested: false, received: false, text: '' }
});

export function readJourney(raw) {
  const src = raw || {};
  const steps = meetingsOf(src);
  const base = emptyJourney(steps);
  const meetings = Object.fromEntries(steps.map(m => {
    const own = src.meetings?.[m.key] || {};
    const followups = Array.isArray(own.followups) && own.followups.length >= m.followups ? own.followups : base.meetings[m.key].followups;
    return [m.key, { ...base.meetings[m.key], ...own, followups, tasks: Array.isArray(own.tasks) ? own.tasks : [] }];
  }));
  return {
    ...base,
    ...src,
    onboarding: { ...(src.onboarding || {}) },
    meetings: { ...src.meetings, ...meetings },
    goals: Array.isArray(src.goals) && src.goals.length ? src.goals : base.goals,
    recommendation: { ...base.recommendation, ...(src.recommendation || {}) }
  };
}

export function syncJourneyMeetings(raw, appointments, now = new Date()) {
  const journey = readJourney(raw);
  const steps = meetingsOf(journey);
  const rows = (appointments || []).filter(row => Number.isFinite(Date.parse(row.scheduled_at))).sort((a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at));
  const byId = new Map(rows.map(row => [row.id, row]));
  const used = new Set();
  const reserved = new Set(steps.map(step => journey.meetings[step.key].meetingId).filter(Boolean));
  const completed = steps.filter(step => journey.meetings[step.key].done);
  const past = rows.filter(row => row.status !== 'declined' && Date.parse(row.scheduled_at) <= now.getTime()).slice(-completed.length);
  const assign = (step, row) => {
    const own = journey.meetings[step.key];
    if ('summary' in row) {
      const summary = row.summary || '';
      const previousSummary = own.summary?.trim() && own.summary.trim() !== summary.trim() ? own.summary : own.previousSummary || '';
      journey.meetings[step.key] = { ...own, summary, previousSummary: previousSummary.trim() === summary.trim() ? '' : previousSummary, decisions: row.decisions || '' };
    }
    used.add(row.id);
    journey.meetings[step.key] = { ...journey.meetings[step.key], date: localISODate(new Date(row.scheduled_at)), time: new Date(row.scheduled_at).toTimeString().slice(0, 5), meetingId: row.id, meetingStatus: meetingPresentationStatus(row, now) };
  };
  completed.forEach(step => {
    const own = journey.meetings[step.key];
    const row = byId.get(own.meetingId) || past.find(item => !used.has(item.id) && !reserved.has(item.id) && (!own.date || localISODate(new Date(item.scheduled_at)) === own.date));
    if (row) assign(step, row);
  });
  const cancelled = new Set(steps.map(step => journey.meetings[step.key].notDoneId).filter(Boolean));
  rows.filter(row => meetingPresentationStatus(row, now) === 'done' && !used.has(row.id) && !cancelled.has(row.id)).forEach(row => {
    const step = steps.find(item => !journey.meetings[item.key].done && (!reserved.has(row.id) || journey.meetings[item.key].meetingId === row.id));
    if (!step) return;
    assign(step, row);
    journey.meetings[step.key].done = true;
  });
  const taken = new Set(steps.filter(step => journey.meetings[step.key].done).map(step => journey.meetings[step.key].meetingId).filter(Boolean));
  steps.filter(step => !journey.meetings[step.key].done).forEach(step => {
    const own = journey.meetings[step.key];
    const linked = used.has(own.meetingId) ? null : byId.get(own.meetingId);
    const row = linked && linked.status !== 'declined' && Date.parse(linked.scheduled_at) >= now.getTime() ? linked : rows.find(item => !used.has(item.id) && !taken.has(item.id) && item.status !== 'declined' && Date.parse(item.scheduled_at) >= now.getTime());
    if (row) assign(step, row);
    else if (own.meetingId) journey.meetings[step.key] = { ...own, date: '', time: '', meetingId: linked?.id || null, meetingStatus: linked?.status === 'declined' ? 'declined' : null };
  });
  return journey;
}

export function meetingPresentationStatus(meeting, now = new Date()) {
  const held = meeting.status === 'confirmed' || (meeting.status === 'pending' && meeting.for_client === false && !meeting.requested_by_client);
  if (held && Date.parse(meeting.scheduled_at) + 3600000 <= now.getTime()) return 'done';
  return meeting.status === 'pending' && meeting.requested_by_client ? 'pending_advisor' : meeting.status === 'pending' && meeting.for_client === false ? 'scheduled' : meeting.status || 'pending';
}

export function meetingStatusLabel(status) {
  return { pending_advisor: 'ממתינה לאישור שלך', pending: 'ממתינה לאישור הלקוח', confirmed: 'מאושרת', declined: 'נדחתה — נדרש תיאום חדש', scheduled: 'נקבעה', done: 'בוצעה' }[status] || '';
}

const num = v => { const n = Number(String(v ?? '').replace(/[^\d.-]/g, '')); return Number.isFinite(n) ? n : 0; };
export const cashflow = m => num(m.income) - num(m.expenses);

export function journeyProgress(raw) {
  const j = readJourney(raw);
  const items = [
    ...ONBOARDING.map(s => !!j.onboarding[s.key]),
    ...meetingsOf(j).flatMap(m => [!!j.meetings[m.key].done, ...j.meetings[m.key].followups.slice(0, m.followups).map(Boolean)]),
    !!j.recommendation.received
  ];
  const done = items.filter(Boolean).length;
  return { done, total: items.length, rate: items.length ? done / items.length : 0 };
}

export function currentStage(raw) {
  const j = readJourney(raw);
  const onboardingDone = ONBOARDING.every(s => j.onboarding[s.key]);
  const steps = meetingsOf(j);
  const next = steps.find(m => !j.meetings[m.key].done);
  if (!next) return j.recommendation.received ? 'התהליך הושלם' : 'בקשת המלצה';
  if (next.key === 'm1' && !onboardingDone) return 'קליטה: לפני פגישה 1';
  const prior = steps[steps.indexOf(next) - 1];
  return prior ? `אחרי ${prior.title.split(':')[0]}` : next.title;
}

export function nextMeeting(raw) {
  const j = readJourney(raw);
  const next = meetingsOf(j).find(m => !j.meetings[m.key].done);
  return next ? { title: next.title, date: j.meetings[next.key].date || '', status: j.meetings[next.key].meetingStatus || null } : null;
}

export function meetingPosition(raw) {
  const j = readJourney(raw);
  const steps = meetingsOf(j);
  const index = steps.findIndex(m => !j.meetings[m.key].done);
  return { number: index < 0 ? null : index + 1, total: steps.length };
}

export function markHeld(raw, row, now = new Date()) {
  const j = readJourney(raw);
  const step = meetingsOf(j).find(m => !j.meetings[m.key].done);
  if (!step) return j;
  const own = j.meetings[step.key];
  const today = localISODate(now);
  const link = row ? { meetingId: row.id, date: localISODate(new Date(row.scheduled_at)) }
    : own.date > today ? { meetingId: null, date: today, time: '', meetingStatus: null }
      : { date: own.date || today, meetingId: own.meetingId || null };
  return { ...j, meetings: { ...j.meetings, [step.key]: { ...own, ...link, done: true, notDoneId: null } } };
}

export function undoHeld(raw) {
  const j = readJourney(raw);
  const step = [...meetingsOf(j)].reverse().find(m => j.meetings[m.key].done);
  if (!step) return j;
  const own = j.meetings[step.key];
  return { ...j, meetings: { ...j.meetings, [step.key]: { ...own, done: false, notDoneId: own.meetingId || null, ...(own.meetingId ? {} : { date: '', time: '' }) } } };
}

export function unconfirmedPast(appointments, now = new Date()) {
  return (appointments || [])
    .filter(row => ['pending', 'pending_advisor'].includes(meetingPresentationStatus(row, now)) && Date.parse(row.scheduled_at) + 3600000 <= now.getTime())
    .sort((a, b) => Date.parse(b.scheduled_at) - Date.parse(a.scheduled_at))[0] || null;
}

export function meetingNumbers(raw, appointments, now = new Date()) {
  const j = syncJourneyMeetings(raw, appointments, now);
  return new Map(meetingsOf(j).flatMap((m, i) => j.meetings[m.key].meetingId ? [[j.meetings[m.key].meetingId, i + 1]] : []));
}

export function meetingRenames(raw, appointments, now = new Date()) {
  const j = syncJourneyMeetings(raw, appointments, now);
  const known = new Set([...MEETINGS, ...BUSINESS_MEETINGS].map(m => m.title));
  return meetingsOf(j).flatMap(m => {
    const row = (appointments || []).find(item => item.id === j.meetings[m.key].meetingId);
    const stale = row && row.status !== 'declined' && Date.parse(row.scheduled_at) > now.getTime() && known.has(row.notes) && row.notes !== m.title;
    return stale ? [{ id: row.id, notes: m.title }] : [];
  });
}

export function markUploadedDocuments(journey, uploaded) {
  return uploaded ? { ...journey, onboarding: { ...journey.onboarding, uploaded: true } } : journey;
}

export function journeyAttention(raw) {
  const j = readJourney(raw);
  const items = [];
  if (!j.onboarding.whatsapp) items.push('לפתוח קבוצת וואטסאפ');
  if (!j.onboarding.questionnaire) items.push('שאלון פתיחה');
  if (!j.onboarding.uploaded || !j.onboarding.docsOk) items.push('חסרים מסמכים');
  return items;
}
