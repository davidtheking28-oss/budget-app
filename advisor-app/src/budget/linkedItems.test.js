import { describe, it, expect } from 'vitest';
import { linkedItems } from './linkedItems.js';

describe('what makes up a linked fixed expense', () => {
  it('lists active subscriptions at their monthly cost', () => {
    const data = { subscriptions: [{ name: 'נטפליקס', amount: 60, active: true }, { name: 'ענן', amount: 120, cycle: 'annual', active: true }, { name: 'מושהה', amount: 30, active: false }] };
    expect(linkedItems(data, 'subscriptions')).toEqual([{ name: 'נטפליקס', amount: 60 }, { name: 'ענן', amount: 10 }]);
  });
  it('has nothing to list for a mapping source', () => {
    expect(linkedItems({}, 'mapping')).toEqual([]);
  });
});
