import { describe, it, expect } from 'vitest';
import { meetingRenames, markHeld, undoHeld, syncJourneyMeetings, meetingNumbers } from './journeyMath.js';

const now = new Date(2026, 11, 12, 12);
const row = (notes, extra = {}) => ({ id: 'next', scheduled_at: new Date(2026, 11, 20, 10).toISOString(), status: 'pending', for_client: true, notes, ...extra });

describe('upcoming meeting name', () => {
  it('follows the number after a meeting is marked by hand', () => {
    const rows = [row('פגישה 1: מיפוי')];
    const journey = markHeld(syncJourneyMeetings(null, rows, now), null, now);
    expect(meetingRenames(journey, rows, now)).toEqual([{ id: 'next', notes: 'פגישה 2: בניית תוכנית כלכלית' }]);
  });

  it('follows a switch to the business track', () => {
    expect(meetingRenames({ type: 'business' }, [row('פגישה 1: מיפוי')], now)).toEqual([{ id: 'next', notes: 'מפגש 1' }]);
  });

  it('leaves custom names, matching names, past and declined meetings alone', () => {
    expect(meetingRenames({ type: 'business' }, [row('פגישה אישית')], now)).toEqual([]);
    expect(meetingRenames(null, [row('פגישה 1: מיפוי')], now)).toEqual([]);
    expect(meetingRenames({ type: 'business' }, [row(null)], now)).toEqual([]);
    expect(meetingRenames({ type: 'business' }, [row('פגישה 1: מיפוי', { status: 'declined' })], now)).toEqual([]);
    expect(meetingRenames({ type: 'business' }, [row('פגישה 1: מיפוי', { scheduled_at: new Date(2026, 11, 1, 10).toISOString() })], now)).toEqual([]);
  });

  it('returns the booked meeting to the current number after undo', () => {
    const rows = [row('פגישה 1: מיפוי')];
    const held = syncJourneyMeetings(markHeld(syncJourneyMeetings(null, rows, now), null, now), rows, now);
    const undone = undoHeld(held);
    expect([...meetingNumbers(undone, rows, now)]).toEqual([['next', 1]]);
    expect(syncJourneyMeetings(undone, rows, now).meetings.m2.meetingId).toBeFalsy();
  });
});
