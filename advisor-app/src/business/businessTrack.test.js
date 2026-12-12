import { describe, it, expect } from 'vitest';
import { meetingsOf, meetingPosition, markHeld, nextMeeting, currentStage, journeyProgress, meetingNumbers, readJourney } from './journeyMath.js';

const now = new Date(2026, 11, 12, 12);
const business = { type: 'business' };

describe('business track', () => {
  it('keeps existing clients on the four meeting process', () => {
    expect(meetingsOf(null)).toHaveLength(4);
    expect(meetingPosition({ meetings: {} })).toEqual({ number: 1, total: 4 });
  });

  it('runs six meetings without follow-ups', () => {
    expect(meetingPosition(business)).toEqual({ number: 1, total: 6 });
    expect(nextMeeting(business).title).toBe('מפגש 1');
    expect(journeyProgress(business).total).toBe(11);
  });

  it('advances through all six meetings', () => {
    let j = business;
    for (let i = 0; i < 6; i++) j = markHeld(j, null, now);
    expect(meetingPosition(j)).toEqual({ number: null, total: 6 });
    expect(currentStage(j)).toBe('בקשת המלצה');
  });

  it('numbers calendar meetings past the fourth', () => {
    let j = business;
    for (let i = 0; i < 4; i++) j = markHeld(j, null, now);
    const rows = [{ id: 'fifth', scheduled_at: new Date(2026, 11, 20, 10).toISOString(), status: 'pending', for_client: true }];
    expect([...meetingNumbers(j, rows, now)]).toEqual([['fifth', 5]]);
  });

  it('keeps the fifth meeting when switching tracks back and forth', () => {
    const j = readJourney({ type: 'business', meetings: { m5: { done: true, summary: 'סיכום' } } });
    const back = readJourney({ ...j, type: 'economic' });
    expect(readJourney({ ...back, type: 'business' }).meetings.m5.summary).toBe('סיכום');
  });
});
