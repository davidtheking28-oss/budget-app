import { describe, it, expect } from 'vitest';
import { meetingPosition, markHeld, undoHeld, unconfirmedPast, meetingNumbers, syncJourneyMeetings, emptyJourney } from './journeyMath.js';
import { meetingEvents } from './plannerMeetings.js';

const now = new Date(2026, 11, 12, 12);
const at = (day, hour = 10, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
const meeting = (id, day, extra = {}) => ({ id, client_id: 'c1', scheduled_at: at(day), status: 'pending', for_client: true, ...extra });

describe('meeting tracking', () => {
  it('reports which meeting the client is at', () => {
    expect(meetingPosition(null)).toEqual({ number: 1, total: 4 });
    expect(meetingPosition(markHeld(null, null, now))).toEqual({ number: 2, total: 4 });
  });

  it('marks and unmarks a meeting by hand', () => {
    const held = markHeld(null, null, now);
    expect(held.meetings.m1).toMatchObject({ done: true, date: '2026-12-12', meetingId: null });
    expect(undoHeld(held).meetings.m1).toMatchObject({ done: false, date: '' });
  });

  it('keeps a future appointment for the following meeting when marking by hand', () => {
    const rows = [meeting('next', 20)];
    const held = markHeld(syncJourneyMeetings(null, rows, now), null, now);
    expect(held.meetings.m1).toMatchObject({ done: true, meetingId: null, date: '2026-12-12' });
    expect(syncJourneyMeetings(held, rows, now).meetings.m2.meetingId).toBe('next');
  });

  it('links the confirmed past appointment to the meeting that was held', () => {
    const held = markHeld(null, meeting('past', 8), now);
    expect(held.meetings.m1).toMatchObject({ done: true, meetingId: 'past', date: '2026-12-08' });
  });

  it('does not count an undone meeting again from the calendar', () => {
    const rows = [meeting('past', 8, { status: 'confirmed' })];
    const undone = undoHeld(syncJourneyMeetings(null, rows, now));
    expect(syncJourneyMeetings(undone, rows, now).meetings.m1.done).toBe(false);
  });

  it('asks about past meetings that nobody confirmed', () => {
    expect(unconfirmedPast([meeting('a', 8), meeting('b', 10), meeting('c', 20)], now).id).toBe('b');
    expect(unconfirmedPast([meeting('a', 8, { status: 'confirmed' }), meeting('b', 9, { status: 'declined' }), meeting('c', 9, { for_client: false })], now)).toBeNull();
  });

  it('keeps the appointment time for editing', () => {
    const rows = [{ ...meeting('next', 20), scheduled_at: at(20, 16, 30) }];
    expect(syncJourneyMeetings(emptyJourney(), rows, now).meetings.m1.time).toBe('16:30');
  });

  it('numbers calendar meetings by the client process', () => {
    const rows = [meeting('one', 8, { status: 'confirmed' }), meeting('two', 20)];
    expect([...meetingNumbers(null, rows, now)]).toEqual([['one', 1], ['two', 2]]);
    const events = meetingEvents(rows, [{ id: 'l1', client_id: 'c1', name: 'דנה' }], now, []);
    expect(events.map(e => e.n)).toEqual(['פגישה 1 · דנה', 'פגישה 2 · דנה']);
  });
});
