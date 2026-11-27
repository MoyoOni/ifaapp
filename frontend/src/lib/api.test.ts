import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';

vi.mock('@sentry/react', () => ({ captureException: vi.fn(), setUser: vi.fn(), setContext: vi.fn(), addBreadcrumb: vi.fn() }));
// This file covers the deferred website cookie-session mode (off in this release,
// see session-config.ts); the release's Bearer mode is in session-release-mode.test.ts.
vi.mock('./session-config', () => ({ WEB_COOKIE_SESSIONS: true }));

import api from './api';
import { apiUrl } from './api-base';

// A fake server behind the real interceptor chain: only the current valid
// access token gets a 200; anything else is a 401.
let validAccess = 'access-1';
const seenAuth: (string | undefined)[] = [];

function fakeAdapter(config: InternalAxiosRequestConfig) {
  const auth = (config.headers as Record<string, string>)?.Authorization;
  seenAuth.push(auth);
  if (auth === `Bearer ${validAccess}`) {
    return Promise.resolve({ data: { ok: true }, status: 200, statusText: 'OK', headers: {}, config });
  }
  const err: any = new Error('Request failed with status code 401');
  err.isAxiosError = true;
  err.config = config;
  err.response = { status: 401, data: {}, headers: {}, config, statusText: 'Unauthorized' };
  return Promise.reject(err);
}

describe('api client — token refresh', () => {
  let refreshPost: ReturnType<typeof vi.spyOn>;
  const originalLocation = window.location;

  beforeEach(() => {
    localStorage.clear();
    seenAuth.length = 0;
    validAccess = 'access-1';
    api.defaults.adapter = fakeAdapter as any;
    Object.defineProperty(window, 'location', { value: { href: '/current' }, writable: true });
    refreshPost = vi.spyOn(axios, 'post');
  });

  afterEach(() => {
    refreshPost.mockRestore();
    Object.defineProperty(window, 'location', { value: originalLocation, writable: true });
  });

  it('stores the ROTATED refresh token as well as the new access token, and retries the request', async () => {
    localStorage.setItem('accessToken', 'stale');
    localStorage.setItem('refreshToken', 'refresh-1');
    refreshPost.mockResolvedValue({ data: { accessToken: 'access-1', refreshToken: 'refresh-2' } });

    const res = await api.get('/anything');

    expect(res.data).toEqual({ ok: true });
    expect(refreshPost).toHaveBeenCalledWith(apiUrl('/auth/refresh'), { refreshToken: 'refresh-1' }, expect.anything());
    expect(localStorage.getItem('accessToken')).toBe('access-1');
    // the server revokes the token it was given, so keeping refresh-1 would break the next refresh
    expect(localStorage.getItem('refreshToken')).toBe('refresh-2');
  });

  it('uses the rotated token on the NEXT refresh (about 30 minutes later), not the spent original', async () => {
    localStorage.setItem('accessToken', 'stale');
    localStorage.setItem('refreshToken', 'refresh-1');
    refreshPost.mockResolvedValueOnce({ data: { accessToken: 'access-1', refreshToken: 'refresh-2' } });
    await api.get('/first');

    validAccess = 'access-2'; // access-1 has now "expired"
    refreshPost.mockResolvedValueOnce({ data: { accessToken: 'access-2', refreshToken: 'refresh-3' } });
    await api.get('/second');

    expect(refreshPost).toHaveBeenNthCalledWith(2, apiUrl('/auth/refresh'), { refreshToken: 'refresh-2' }, expect.anything());
    expect(localStorage.getItem('refreshToken')).toBe('refresh-3');
  });

  it('shares ONE refresh across concurrent 401s instead of spending the single-use token repeatedly', async () => {
    localStorage.setItem('accessToken', 'stale');
    localStorage.setItem('refreshToken', 'refresh-1');
    refreshPost.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return { data: { accessToken: 'access-1', refreshToken: 'refresh-2' } };
    });

    const results = await Promise.all([api.get('/a'), api.get('/b'), api.get('/c')]);

    expect(results.map((r) => r.data)).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(refreshPost).toHaveBeenCalledTimes(1);
    expect(window.location.href).toBe('/current'); // nobody was bounced to /login
  });

  it('clears the session and sends the user to /login only when the refresh itself fails', async () => {
    localStorage.setItem('accessToken', 'stale');
    localStorage.setItem('refreshToken', 'revoked');
    refreshPost.mockRejectedValue(new Error('Invalid refresh token'));

    await expect(api.get('/anything')).rejects.toBeTruthy();

    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(localStorage.getItem('refreshToken')).toBeNull();
    expect(window.location.href).toBe('/login');
  });

  const refreshFailure = (status?: number) => {
    const err = new AxiosError(status ? `Request failed with status code ${status}` : 'Network Error', status ? 'ERR_BAD_RESPONSE' : 'ERR_NETWORK');
    if (status) err.response = { status, data: {}, headers: {}, statusText: '', config: {} as InternalAxiosRequestConfig };
    return err;
  };

  it('signs out when the server rejects the refresh (401)', async () => {
    localStorage.setItem('accessToken', 'stale');
    localStorage.setItem('refreshToken', 'revoked');
    refreshPost.mockRejectedValue(refreshFailure(401));

    await expect(api.get('/anything')).rejects.toBeTruthy();
    expect(localStorage.getItem('refreshToken')).toBeNull();
    expect(window.location.href).toBe('/login');
  });

  it.each([503, 500, undefined])('keeps the session when the refresh fails for an outage (%s), not a rejection', async (status) => {
    localStorage.setItem('accessToken', 'stale');
    localStorage.setItem('refreshToken', 'still-valid');
    refreshPost.mockRejectedValue(refreshFailure(status));

    await expect(api.get('/anything')).rejects.toBeTruthy();
    expect(localStorage.getItem('refreshToken')).toBe('still-valid');
    expect(window.location.href).toBe('/current');
  });
});

// The website's session lives in httpOnly cookies: no token in JS, and every
// request opts into cookie transport with a header (the backend's CSRF guard).
describe('api client — cookie session (website)', () => {
  let refreshPost: ReturnType<typeof vi.spyOn>;
  let cookieValid = false;
  const seenTransport: (string | undefined)[] = [];
  const originalLocation = window.location;

  function cookieAdapter(config: InternalAxiosRequestConfig) {
    const headers = config.headers as Record<string, string>;
    seenTransport.push(headers['X-Auth-Transport']);
    if (!headers.Authorization && headers['X-Auth-Transport'] === 'cookie' && cookieValid) {
      return Promise.resolve({ data: { ok: true }, status: 200, statusText: 'OK', headers: {}, config });
    }
    const err: any = new Error('Request failed with status code 401');
    err.isAxiosError = true; err.config = config;
    err.response = { status: 401, data: {}, headers: {}, config, statusText: 'Unauthorized' };
    return Promise.reject(err);
  }

  beforeEach(() => {
    localStorage.clear();
    seenTransport.length = 0;
    cookieValid = false;
    localStorage.setItem('session', JSON.stringify({ userId: 'u1', role: 'CLIENT' }));
    api.defaults.adapter = cookieAdapter as any;
    Object.defineProperty(window, 'location', { value: { href: '/current' }, writable: true });
    refreshPost = vi.spyOn(axios, 'post');
  });
  afterEach(() => {
    refreshPost.mockRestore();
    Object.defineProperty(window, 'location', { value: originalLocation, writable: true });
  });

  it('marks every request for cookie transport and never sends a Bearer header', async () => {
    cookieValid = true;
    await api.get('/anything');
    expect(seenTransport).toEqual(['cookie']);
  });

  it('refreshes through the cookie (empty body) and retries without a token', async () => {
    refreshPost.mockImplementation(async () => {
      cookieValid = true; // the server rotated the cookies
      return { data: { session: { userId: 'u1', role: 'CLIENT' } } };
    });
    const res = await api.get('/anything');
    expect(res.data).toEqual({ ok: true });
    expect(refreshPost).toHaveBeenCalledWith(apiUrl('/auth/refresh'), {}, expect.objectContaining({
      headers: { 'X-Auth-Transport': 'cookie' }, withCredentials: true,
    }));
    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(localStorage.getItem('refreshToken')).toBeNull();
  });

  it('ends the session when the cookie refresh fails', async () => {
    refreshPost.mockRejectedValue(new Error('Invalid refresh token'));
    await expect(api.get('/anything')).rejects.toBeTruthy();
    expect(localStorage.getItem('session')).toBeNull();
    expect(window.location.href).toBe('/login');
  });
});

// November 6, 2026: the backend's error filter nests the reason under
// `error`, but screens read response.data.message, so members only ever saw
// "Request failed with status code 403".
type ErrorBody = { message?: string; error?: { message?: string } };

describe('api client — error reasons', () => {
  const failWith = (status: number, data: unknown) => (config: InternalAxiosRequestConfig) => {
    return Promise.reject(new AxiosError(`Request failed with status code ${status}`, undefined, config, undefined, { status, data, headers: {}, config, statusText: '' }));
  };

  it('surfaces the server\'s reason as response.data.message for a refusal', async () => {
    api.defaults.adapter = failWith(403, { success: false, error: { message: 'This account has been banned.' } });
    const err: AxiosError<ErrorBody> = await api.post('/auth/login', {}).catch((e) => e);
    expect(err.response?.data.message).toBe('This account has been banned.');
    expect(err.response?.data.error?.message).toBe('This account has been banned.');
  });

  it('keeps an unexpected server error\'s text off screen', async () => {
    api.defaults.adapter = failWith(500, { success: false, error: { message: 'Internal server error' } });
    const err: AxiosError<ErrorBody> = await api.get('/anything').catch((e) => e);
    expect(err.response?.data.message).toBeUndefined();
  });
});
