import { describe, expect, it } from 'vitest';
import { compareBy, isComplete, measureDate, savedPerThousand, videoState, watchRate } from './videoStats.js';

const full = { publishedAt: '2026-12-01', seconds: 40, views: 2000, watch: 10, saves: 30, shares: 10, follows: 5, leads: 0, topic: 'טיפים' };

describe('videoStats', () => {
  it('asks for numbers seven days after publishing', () => {
    const video = { publishedAt: '2026-12-28' };
    expect(measureDate('2026-12-28')).toBe('2027-01-04');
    expect(videoState(video, '2027-01-03')).toBe('waiting');
    expect(videoState(video, '2027-01-04')).toBe('due');
    expect(videoState({}, '2027-01-04')).toBe('undated');
    expect(videoState(full, '2026-12-02')).toBe('done');
  });

  it('counts zero as a filled number', () => {
    expect(isComplete(full)).toBe(true);
    expect(isComplete({ ...full, leads: null })).toBe(false);
  });

  it('computes rates only when the numbers exist', () => {
    expect(watchRate(full)).toBe(0.25);
    expect(watchRate({ ...full, seconds: null })).toBeNull();
    expect(savedPerThousand(full)).toBe(20);
    expect(savedPerThousand({ ...full, views: 0 })).toBeNull();
    expect(savedPerThousand({ ...full, shares: null })).toBeNull();
  });

  it('compares averages and leaves out boosted and incomplete videos', () => {
    const rows = compareBy([
      full,
      { ...full, views: 4000, follows: 15, leads: 1 },
      { ...full, boost: 50, leads: 90 },
      { ...full, views: null },
      { ...full, topic: 'סיפורים', leads: 3 },
      { ...full, topic: '' }
    ], 'topic');
    expect(rows).toEqual([
      { name: 'סיפורים', count: 1, views: 2000, follows: 5, leads: 3 },
      { name: 'טיפים', count: 2, views: 3000, follows: 10, leads: 0.5 }
    ]);
  });
});
