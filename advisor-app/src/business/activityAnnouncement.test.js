import { describe, it, expect } from 'vitest';
import { activityAnnouncements } from './activityAnnouncement.js';

describe('what the client did since the advisor last looked', () => {
  it('groups uploads per client and lists each finished task', () => {
    const out = activityAnnouncements([{ client_id: 'a' }, { client_id: 'a' }], [{ client_id: 'b', title: 'תעודת זהות' }], new Map([['a', 'דנה'], ['b', 'גיא']]));
    expect(out.map(item => item.body)).toEqual(['דנה העלה 2 מסמכים', 'גיא סימן כהושלמה: תעודת זהות']);
  });
});
