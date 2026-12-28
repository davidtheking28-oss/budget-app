import { describe, expect, it } from 'vitest';
import { isClaudeRedirect } from './oauthRedirect.js';

describe('isClaudeRedirect', () => {
  it('accepts only the Claude callback', () => {
    expect(isClaudeRedirect('https://claude.ai/api/mcp/auth_callback?code=1')).toBe(true);
    expect(isClaudeRedirect('https://claude.com/api/mcp/auth_callback')).toBe(true);
    expect(isClaudeRedirect('https://claude.ai.evil.com/api/mcp/auth_callback')).toBe(false);
    expect(isClaudeRedirect('http://claude.ai/api/mcp/auth_callback')).toBe(false);
    expect(isClaudeRedirect('https://claude.ai/other')).toBe(false);
    expect(isClaudeRedirect(undefined)).toBe(false);
  });
});
