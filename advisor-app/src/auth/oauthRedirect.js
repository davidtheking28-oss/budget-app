export function isClaudeRedirect(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ['claude.ai', 'claude.com'].includes(url.hostname) && url.pathname === '/api/mcp/auth_callback';
  } catch {
    return false;
  }
}
