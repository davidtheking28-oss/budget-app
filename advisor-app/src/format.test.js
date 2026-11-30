import { describe, expect, it } from 'vitest';
import { fmtExact, parseAmount } from './format.js';

describe('typed amounts', () => {
  it('keeps thousands separators and decimals as the number that was meant', () => {
    expect(['1,200', '12,345.50', '₪ 900', '99,5', '0'].map(parseAmount)).toEqual([1200, 12345.5, 900, 99.5, 0]);
  });
  it('rejects text that is not a number instead of cutting it short', () => {
    expect(['', '12abc', '1.2.3'].map(v => Number.isNaN(parseAmount(v)))).toEqual([true, true, true]);
  });
  it('shows decimals as typed', () => {
    expect(fmtExact('99.5')).toBe('₪99.5');
  });
});
