import { describe, it, expect, vi, beforeEach } from 'vitest';

// The module as the native app loads it: Capacitor reports a native platform.
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));

async function loadWith(url: string | undefined) {
  vi.resetModules();
  vi.stubEnv('VITE_API_URL', url as string);
  vi.stubEnv('DEV', false);
  return import('./api-base');
}

describe('api-base in a native build', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  it('a valid https address is used and no error is recorded', async () => {
    const m = await loadWith('https://iluase.com/api');
    expect(m.apiConfigError()).toBeNull();
    expect(m.apiUrl('/auth/login')).toBe('https://iluase.com/api/auth/login');
  });

  it.each(['/api', '', 'http://localhost:8080/api'])(
    'a bad address (%s) records the error for main.tsx and never falls back to /api',
    async (bad) => {
      const m = await loadWith(bad);
      expect(m.apiConfigError()).toMatch(/VITE_API_URL/);
      expect(m.API_BASE_URL).not.toBe('/api');
      expect(m.apiUrl('/auth/login').startsWith('https://api-not-configured.invalid/')).toBe(true);
    },
  );
});
