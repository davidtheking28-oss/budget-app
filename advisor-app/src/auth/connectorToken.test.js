import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isConnectorToken } from '../../../supabase/functions/_shared/connector.js';

const request = (authorization) => new Request('https://test.local/', { headers: authorization ? { authorization } : {} });
const token = (claims) => `Bearer h.${btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(claims)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')}.s`;

describe('connector token guard', () => {
  it('spots a token issued to a connector', () => {
    expect(isConnectorToken(request(token({ sub: 'u', client_id: 'c', name: 'דוד' })))).toBe(true);
  });
  it('lets ordinary sessions and scheduled calls through', () => {
    expect(isConnectorToken(request(token({ sub: 'u', name: 'דוד' })))).toBe(false);
    expect(isConnectorToken(request())).toBe(false);
    expect(isConnectorToken(request('Bearer sb_publishable_x'))).toBe(false);
  });
  it('refuses a token it cannot read', () => {
    expect(isConnectorToken(request('Bearer h.%%%.s'))).toBe(true);
  });
  it.each(['delete-account', 'parse-expense', 'parse-statement', 'summarize-meeting', 'send-agreement-copy', 'budget-push'])('%s uses the guard', (name) => {
    expect(readFileSync(`../supabase/functions/${name}/index.ts`, 'utf8')).toContain('isConnectorToken(req)');
  });
});
