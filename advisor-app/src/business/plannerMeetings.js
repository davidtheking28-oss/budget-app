import { meetingStatusLabel, meetingPresentationStatus, meetingNumbers } from './journeyMath.js';

const pad = n => String(n).padStart(2, '0');

export function meetingEvents(meetings, clients, now = new Date(), deals = []) {
  const names = new Map(clients.map(c => [c.client_id, c.name || c.client_email]));
  const journeys = new Map(deals.map(d => [d.link_id, d.journey]));
  const numbers = new Map(clients.filter(c => c.client_id).flatMap(c => [...meetingNumbers(journeys.get(c.id), meetings.filter(m => m.client_id === c.client_id), now)]));
  return meetings.filter(m => m.status !== 'declined' && Number.isFinite(new Date(m.scheduled_at).getTime())).map(m => {
    const start = new Date(m.scheduled_at);
    const minute = start.getHours() * 60 + start.getMinutes();
    const end = Math.min(1440, minute + 60);
    const status = meetingPresentationStatus(m, now);
    return {
      id: 'meeting-' + m.id, meetingId: m.id, clientId: m.client_id, byClient: !!m.requested_by_client,
      date: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
      s: `${pad(start.getHours())}:${pad(start.getMinutes())}`,
      e: `${pad(Math.floor(end / 60))}:${pad(end % 60)}`,
      t: 'client', n: (numbers.has(m.id) ? 'פגישה ' + numbers.get(m.id) : 'פגישה') + ' · ' + (names.get(m.client_id) || 'לקוח'), o: m.notes || '',
      status, statusLabel: meetingStatusLabel(status)
    };
  });
}
