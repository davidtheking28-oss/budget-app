import { supabase } from '../supabaseClient.js';
import { toast } from '../toast.js';
import { meetingsOf } from './journeyMath.js';

export async function scheduleJourneyMeeting(advisorId, clientId, journey, key, date, time) {
  let meetingId = journey.meetings[key].meetingId || null;
  const at = date ? time || journey.meetings[key].time || '10:00' : '';
  if (!date) {
    if (meetingId) {
      const { error } = await supabase.from('advisor_meetings').delete().eq('id', meetingId).eq('advisor_id', advisorId);
      if (error) { toast('שגיאה בעדכון הפגישה', 'error'); return null; }
      meetingId = null;
    }
  } else {
    const scheduledAt = new Date(date + 'T' + at + ':00').toISOString();
    const title = meetingsOf(journey).find(m => m.key === key).title;
    if (meetingId) {
      const { error } = await supabase.from('advisor_meetings').update({ scheduled_at: scheduledAt, notes: title, status: 'pending', requested_by_client: false }).eq('id', meetingId).eq('advisor_id', advisorId);
      if (error) { toast(error.code === '23P01' ? 'כבר יש פגישה בשעה הזו' : 'שגיאה בעדכון הפגישה', 'error'); return null; }
    } else {
      const { data, error } = await supabase.from('advisor_meetings').insert({ advisor_id: advisorId, client_id: clientId, scheduled_at: scheduledAt, notes: title, for_client: true }).select().single();
      if (error) { toast(error.code === '23P01' ? 'כבר יש פגישה בשעה הזו' : 'שגיאה בקביעת הפגישה', 'error'); return null; }
      meetingId = data.id;
    }
  }
  return { ...journey, meetings: { ...journey.meetings, [key]: { ...journey.meetings[key], date, time: at, meetingId } } };
}
