import { describe, it, expect } from 'vitest';
import { toast, clearToasts, subscribeToast } from './toast.js';

describe('toast', () => {
  it('tells listeners to clear every toast', () => {
    const seen = [];
    const off = subscribeToast(item => seen.push(item));
    toast('נמחק', 'success', { label: 'בטל', onClick() {} });
    clearToasts();
    off();
    expect(seen[1]).toEqual({ clear: true });
  });
});
