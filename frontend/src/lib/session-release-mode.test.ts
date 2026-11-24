/**
 * This release ships the website on Bearer-token sessions, exactly as production
 * has always run: tokens in localStorage, `Authorization: Bearer`, refresh with
 * the stored refresh token. Website cookie sessions and the legacy-session
 * migration are deferred (session-config.ts) and must stay dormant.
 *
 * Unlike the cookie-mode suites, nothing here mocks session-config: these tests
 * run the real release configuration end to end (token store + api client +
 * useAuth), against a fake server that records every request.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UserRole } from '@common';
import { WEB_COOKIE_SESSIONS } from './session-config';

const keychain = new Map<string, unknown>();
const secureStorage = {
  setDefaultKeychainAccess: vi.fn(async () => {}),
  get: vi.fn(async (key: string) => (keychain.has(key) ? keychain.get(key) : null)),
  set: vi.fn(async (key: string, value: unknown) => { keychain.set(key, value); }),
  remove: vi.fn(async (key: string) => keychain.delete(key)),
};

interface Seen { method: string; url: string; headers: Record<string, string>; withCredentials?: boolean; data: unknown }

const fetchMock = vi.fn();
const originalLocation = window.location;
let seen: Seen[];
let validAccess: Set<string>;
let n: number;

const COOKIE_HEADERS = ['X-Auth-Transport', 'x-auth-transport', 'X-Auth-Protocol', 'x-auth-protocol'];
const unauthorized = (config: any) => {
  const err: any = new Error('Request failed with status code 401');
  err.isAxiosError = true;
  err.config = config;
  err.response = { status: 401, data: {}, headers: {}, config, statusText: 'Unauthorized' };
  return err;
};
const ok = (config: any, data: unknown) => ({ data, status: 200, statusText: 'OK', headers: {}, config });
const user = (id: string) => ({ id, email: `${id}@simulator.amazonses.com`, name: 'Release Test', role: UserRole.CLIENT, verified: true, hasOnboarded: true });
const parse = (d: unknown) => (typeof d === 'string' ? JSON.parse(d || '{}') : d ?? {});

async function load(native = false) {
  vi.resetModules();
  vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native } }));
  vi.doMock('@aparajita/capacitor-secure-storage', () => ({
    SecureStorage: secureStorage,
    KeychainAccess: { afterFirstUnlockThisDeviceOnly: 3 },
  }));
  vi.doMock('@sentry/react', () => ({ captureException: vi.fn(), setUser: vi.fn(), setContext: vi.fn(), addBreadcrumb: vi.fn() }));
  vi.doMock('@/lib/firebase-messaging', () => ({
    registerPushNotifications: vi.fn().mockResolvedValue(undefined),
    deregisterPushNotifications: vi.fn().mockResolvedValue(undefined),
  }));
  const axios = (await import('axios')).default;
  const { tokenStore } = await import('./token-store');
  const api = (await import('./api')).default;
  const { useAuth, AuthProvider } = await import('@/shared/hooks/use-auth');
  Object.defineProperty(window, 'location', { value: { href: '/current' }, writable: true });

  // The api client's own refresh goes through axios.post.
  const axiosPost = vi.spyOn(axios, 'post').mockImplementation(async (url: string, body: any, config: any) => {
    seen.push({ method: 'post', url: String(url), headers: { ...(config?.headers ?? {}) }, withCredentials: config?.withCredentials, data: body });
    if (!String(url).endsWith('/auth/refresh') || !body?.refreshToken) throw unauthorized(config);
    const a = `access-${++n}`;
    validAccess.add(a);
    return ok(config, { accessToken: a, refreshToken: `refresh-${n}` });
  });

  api.defaults.adapter = (async (config: any) => {
    const headers = { ...(config.headers ?? {}) } as Record<string, string>;
    const url = String(config.url);
    seen.push({ method: config.method, url, headers, withCredentials: config.withCredentials, data: config.data });
    if (config.method === 'post' && (url === '/auth/login' || url === '/auth/register')) {
      const a = `access-${++n}`;
      validAccess.add(a);
      return ok(config, { user: user('u2'), accessToken: a, refreshToken: `refresh-${n}` });
    }
    if (config.method === 'post' && url === '/auth/logout') return ok(config, { message: 'Logged out successfully' });
    const auth = headers.Authorization;
    if (auth && validAccess.has(auth.replace(/^Bearer /, ''))) return ok(config, url.startsWith('/users/') ? user(url.split('/')[2]) : { ok: true });
    throw unauthorized(config);
  }) as any;

  function wrapper({ children }: { children: React.ReactNode }) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(AuthProvider, null, children));
  }
  return { tokenStore, api, axiosPost, useAuth, wrapper };
}

function expectNoCookieTransport() {
  for (const r of seen) {
    for (const h of COOKIE_HEADERS) expect(r.headers[h], `${r.method} ${r.url} sent ${h}`).toBeUndefined();
    expect(r.withCredentials, `${r.method} ${r.url} sent credentials`).not.toBe(true);
  }
  expect(fetchMock).not.toHaveBeenCalled(); // the legacy migration and its cleanup are the only fetch() callers
}

beforeEach(() => {
  vi.unstubAllGlobals();
  keychain.clear();
  localStorage.clear();
  vi.clearAllMocks();
  seen = [];
  validAccess = new Set();
  n = 0;
  fetchMock.mockReset();
  fetchMock.mockRejectedValue(new Error('fetch must not be called in this release'));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  Object.defineProperty(window, 'location', { value: originalLocation, writable: true });
});

describe('release configuration — website stays on Bearer sessions', () => {
  it('ships with website cookie sessions switched off', async () => {
    expect(WEB_COOKIE_SESSIONS).toBe(false);
    const { tokenStore } = await load();
    expect(tokenStore.usesCookies).toBe(false);
    expect(tokenStore.hasLegacySession()).toBe(false);
    expect(tokenStore.migrationOutcome()).toBe('not-needed');
  });

  it('R-1/R-2: startup sends no migration request and keeps the localStorage tokens', async () => {
    localStorage.setItem('accessToken', 'a-existing');
    localStorage.setItem('refreshToken', 'r-existing');
    const { tokenStore } = await load();

    await tokenStore.init();
    await tokenStore.init();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(localStorage.getItem('accessToken')).toBe('a-existing');
    expect(localStorage.getItem('refreshToken')).toBe('r-existing');
    expect(localStorage.getItem('session')).toBeNull();
    expect(tokenStore.hasSession()).toBe(true);
    expect(tokenStore.getAccessToken()).toBe('a-existing');
  });

  it('R-3/R-4: ordinary requests use Bearer and never the cookie transport or protocol headers', async () => {
    localStorage.setItem('accessToken', 'a1');
    localStorage.setItem('refreshToken', 'r1');
    const { tokenStore, api } = await load();
    await tokenStore.init();
    validAccess.add('a1');

    await api.get('/anything');
    await api.post('/forum/threads', { title: 'x' });

    expect(seen.map((r) => r.headers.Authorization)).toEqual(['Bearer a1', 'Bearer a1']);
    expectNoCookieTransport();
  });

  it('R-5/R-7: an expired token refreshes with the stored refresh token over Bearer, with no migration', async () => {
    localStorage.setItem('accessToken', 'expired');
    localStorage.setItem('refreshToken', 'r1');
    const { tokenStore, api, axiosPost } = await load();
    await tokenStore.init();

    const res = await api.get('/anything');

    expect(res.data).toEqual({ ok: true });
    expect(axiosPost).toHaveBeenCalledTimes(1);
    expect(axiosPost).toHaveBeenCalledWith(expect.stringMatching(/\/auth\/refresh$/), { refreshToken: 'r1' }, { headers: {}, withCredentials: false });
    expect(localStorage.getItem('accessToken')).toBe('access-1');
    expect(localStorage.getItem('refreshToken')).toBe('refresh-1'); // the rotated token is kept
    expect(seen.at(-1)?.headers.Authorization).toBe('Bearer access-1');
    expect(tokenStore.migrationOutcome()).toBe('not-needed');
    expectNoCookieTransport();
  });

  it('R-5: a failed refresh ends the session exactly as before (clear + /login)', async () => {
    localStorage.setItem('accessToken', 'expired');
    localStorage.setItem('refreshToken', 'r-revoked');
    const { tokenStore, api, axiosPost } = await load();
    axiosPost.mockRejectedValueOnce(new Error('Invalid refresh token'));

    await expect(api.get('/anything')).rejects.toBeTruthy();

    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(localStorage.getItem('refreshToken')).toBeNull();
    expect(window.location.href).toBe('/login');
    expect(tokenStore.hasSession()).toBe(false);
  });

  it('R-6: login and registration store the Bearer pair, are sent at once, and never use cookie transport', async () => {
    const { useAuth, wrapper } = await load();
    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => { await result.current.login('u2@simulator.amazonses.com', 'pw'); });
    expect(localStorage.getItem('accessToken')).toBe('access-1');
    expect(localStorage.getItem('refreshToken')).toBe('refresh-1');
    expect(localStorage.getItem('session')).toBeNull();
    expect(result.current.isAuthenticated).toBe(true);

    await act(async () => { await result.current.register('u3@simulator.amazonses.com', 'pw', 'New Member', UserRole.CLIENT); });
    expect(localStorage.getItem('accessToken')).toBe('access-2');
    expect(localStorage.getItem('refreshToken')).toBe('refresh-2');

    await waitFor(() => expect(seen.some((r) => r.url.startsWith('/users/'))).toBe(true));
    expect(seen.find((r) => r.url.startsWith('/users/'))?.headers.Authorization).toMatch(/^Bearer access-/);
    expectNoCookieTransport();
  });

  it('R-6: logout revokes with the Bearer pair and clears localStorage', async () => {
    localStorage.setItem('accessToken', 'a1');
    localStorage.setItem('refreshToken', 'r1');
    localStorage.setItem('userId', 'u1');
    validAccess.add('a1');
    const { useAuth, wrapper } = await load();
    const { result } = renderHook(() => useAuth(), { wrapper });

    act(() => { result.current.logout(); });
    await waitFor(() => expect(seen.some((r) => r.url === '/auth/logout')).toBe(true));

    const logout = seen.find((r) => r.url === '/auth/logout')!;
    expect(parse(logout.data)).toEqual({ refreshToken: 'r1' });
    expect(logout.headers.Authorization).toBe('Bearer a1');
    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(localStorage.getItem('refreshToken')).toBeNull();
    expectNoCookieTransport();
  });

  it('dev login (non-production only) uses the pre-cookie dev token, not a cookie session marker', async () => {
    const { useAuth, wrapper } = await load();
    const { result } = renderHook(() => useAuth(), { wrapper });

    act(() => { result.current.devLogin(UserRole.CLIENT); });

    expect(result.current.user?.role).toBe(UserRole.CLIENT);
    expect(localStorage.getItem('accessToken')).toBe('dev-token');
    expect(localStorage.getItem('session')).toBeNull();
  });

  it('R-9: no startup or auth action can reactivate the migration or cookie transport', async () => {
    localStorage.setItem('accessToken', 'expired');
    localStorage.setItem('refreshToken', 'r1');
    localStorage.setItem('session', JSON.stringify({ userId: 'stale', role: 'CLIENT' })); // a stray marker is ignored
    const { tokenStore, api, useAuth, wrapper } = await load();

    await Promise.all([tokenStore.init(), tokenStore.init()]);
    expect(await tokenStore.migrate()).toBe('not-needed');
    expect(await tokenStore.migrationSettled(15_000)).toBe('not-needed');
    await api.get('/anything'); // 401 → Bearer refresh, never the migration
    const { result } = renderHook(() => useAuth(), { wrapper });
    await act(async () => { await result.current.login('u2@simulator.amazonses.com', 'pw'); });
    act(() => { result.current.logout(); });
    await act(async () => { await result.current.login('u2@simulator.amazonses.com', 'pw'); });

    expect(tokenStore.getClaims()?.userId).not.toBe('stale');
    expect(tokenStore.usesCookies).toBe(false);
    expectNoCookieTransport();
  });
});

describe('release configuration — native app unchanged', () => {
  it('R-8: loads from the Keychain and refreshes over Bearer, with no migration and no cookie headers', async () => {
    keychain.set('accessToken', 'native-expired');
    keychain.set('refreshToken', 'native-r');
    const { tokenStore, api, axiosPost } = await load(true);
    await tokenStore.init();

    const res = await api.get('/anything');

    expect(res.data).toEqual({ ok: true });
    expect(axiosPost).toHaveBeenCalledWith(expect.stringMatching(/\/auth\/refresh$/), { refreshToken: 'native-r' }, { headers: {}, withCredentials: false });
    expect(keychain.get('accessToken')).toBe('access-1');
    expect(localStorage.getItem('accessToken')).toBeNull();
    expectNoCookieTransport();
  });
});
