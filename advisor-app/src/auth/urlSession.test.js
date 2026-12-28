import { afterEach, describe, expect, it, vi } from 'vitest';
import { acceptUrlSession } from './urlSession.js';

const token = (sub) => `h.${btoa(JSON.stringify({ sub }))}.s`;
const setup = (userId) => {
  const replaceState = vi.fn();
  vi.stubGlobal('localStorage', { getItem: () => userId ? JSON.stringify({ user: { id: userId } }) : null });
  vi.stubGlobal('window', { history: { replaceState }, location: { pathname: '/advisor/', search: '' } });
  return replaceState;
};
const accept = acceptUrlSession('key');

describe('session from a link', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('refuses a link that would swap the signed-in account', () => {
    const replaceState = setup('me');
    expect(accept(null, { access_token: token('attacker') })).toBe(false);
    expect(replaceState).toHaveBeenCalledWith(null, '', '/advisor/');
  });
  it('accepts a link for the same account or when signed out', () => {
    setup('me');
    expect(accept(null, { access_token: token('me') })).toBe(true);
    setup(null);
    expect(accept(null, { access_token: token('me') })).toBe(true);
  });
  it('ignores ordinary addresses and passes errors through', () => {
    setup(null);
    expect(accept(null, {})).toBe(false);
    expect(accept(null, { error_code: 'otp_expired' })).toBe(true);
  });
});
