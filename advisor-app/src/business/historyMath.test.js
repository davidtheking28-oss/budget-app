import { describe, expect, it } from 'vitest';
import { restorePayload } from './historyMath.js';

describe('historyMath', () => {
  it('keeps the restore payload free of identity and business fields', () => {
    const row = { id: 5, advisor_id: 'a', client_id: 'c', updated_at: 't', business: { x: 1 }, last_upload_error: 'e', transactions: [1], skip_auto: false, auto_frozen: null };
    expect(restorePayload(row)).toEqual({ transactions: [1], skip_auto: false, auto_frozen: null });
    expect(restorePayload(null)).toEqual({});
  });
});
