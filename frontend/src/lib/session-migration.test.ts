/**
 * H1 — the website's one-time legacy-session migration (localStorage refresh
 * token → httpOnly cookies) must be the ONLY user of the legacy refresh token.
 *
 * These tests drive the real token store + api client against a fake server
 * that models what the backend actually does:
 *   - a refresh token is single-use: /auth/refresh revokes it (rotation), and
 *     the legacy access token shares its jti, so it is revoked too;
 *   - Bearer is checked BEFORE the cookie (an invalid Bearer header is a 401
 *     even when a valid cookie is present);
 *   - the browser applies Set-Cookie when a response arrives, in arrival order.
 *
 * They are black-box: they only use tokenStore/api's existing public surface,
 * fetch (the migration's transport) and axios.post (the api client's refresh),
 * so they run against the current code and against the fix unchanged.
 *
 * Endpoint gate scope (auth requests that can SET session cookies, held while a
 * migration is unsettled): register, login, google/token, quick-access,
 * impersonate, change-password. NOT gated: logout (must stay immediate; it
 * carries only the cookies present when it is sent), refresh (owned by the
 * migration / api refresh), and endpoints that never touch cookies
 * (forgot-password, reset-password, set-password, change-email,
 * confirm-email-change, end-impersonation, GET verify-email).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ---------------------------------------------------------------------------
// Fake legacy session
// ---------------------------------------------------------------------------
const b64url = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const LEGACY_ACCESS = `${b64url({ alg: 'none' })}.${b64url({ sub: 'u1', role: 'CLIENT', exp: 1 })}.sig`;
const LEGACY_REFRESH = 'legacy-r';
const WAIT_CAP_MS = 15_000; // the approved design's cap on waiting for the migration
const RENDER_CAP_MS = 2_500; // existing INIT_TIMEOUT_MS in token-store.ts

type MigrationStep = 'auto' | 'manual' | 'network' | 'hang' | 'unreadable';

interface ResultOk { ok: true; value: any }
interface ResultErr { ok: false; error: any }
type Result = ResultOk | ResultErr;
const settleOf = (p: Promise<any>): Promise<Result> =>
  p.then((value) => ({ ok: true as const, value }), (error) => ({ ok: false as const, error }));

// ---------------------------------------------------------------------------
// Fake server + browser cookie jar
// ---------------------------------------------------------------------------
class FakeServer {
  n = 0;
  log: string[] = [];
  /** Session ids whose cookies are currently valid on the server. */
  valid = new Set<string>();
  /** Bearer access tokens the server accepts (old-backend responses). */
  bearerValid = new Set<string>();
  /** The browser's cookie jar: which session's cookies it holds, if any. */
  jar: string | null = null;
  legacySpent = false;
  /** The legacy session was already dead before the migration (expired/revoked). */
  legacyDead = false;
  legacyAccessExpired = true;
  /** Server without cookie support: returns tokens in the body, sets no cookie. */
  oldBackend = false;
  lastLogin: string | null = null;
  lastMigrationSession: string | null = null;

  mint(): string {
    const s = `S${++this.n}`;
    this.valid.add(s);
    return s;
  }

  /** POST /auth/refresh with the legacy refresh token (either client path). */
  exchangeLegacy(by: string): { status: number; body?: any; cookie?: string } {
    this.log.push(`legacy-exchange:${by}`);
    if (this.legacyDead || this.legacySpent) return { status: 401 };
    this.legacySpent = true; // rotation: the presented token is now revoked
    const s = this.mint();
    if (this.oldBackend) {
      const a = `A-${s}`;
      this.bearerValid.add(a);
      return { status: 200, body: { accessToken: a, refreshToken: `R-${s}` } };
    }
    return { status: 200, body: { session: { userId: 'u1', role: 'CLIENT' } }, cookie: s };
  }

  /** POST /auth/refresh with an empty body: rotate the cookie session. */
  refreshCookie(): { status: number; body?: any; cookie?: string } {
    this.log.push('cookie-refresh');
    if (!this.jar || !this.valid.has(this.jar)) return { status: 401 };
    this.valid.delete(this.jar);
    const s = this.mint();
    return { status: 200, body: { session: { userId: 'u1', role: 'CLIENT' } }, cookie: s };
  }

  bearerOk(token: string): boolean {
    if (token === LEGACY_ACCESS) return !this.legacyAccessExpired && !this.legacySpent && !this.legacyDead;
    return this.bearerValid.has(token);
  }
}

const unauthorized = (config: any) => {
  const err: any = new Error('Request failed with status code 401');
  err.isAxiosError = true;
  err.config = config;
  err.response = { status: 401, data: {}, headers: {}, config, statusText: 'Unauthorized' };
  return err;
};
const networkError = (config?: any) => {
  const err: any = new Error('Network Error');
  err.isAxiosError = true;
  err.code = 'ERR_NETWORK';
  err.config = config;
  return err;
};
const ok = (config: any, data: any) => ({ data, status: 200, statusText: 'OK', headers: {}, config });

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------
const keychain = new Map<string, unknown>();
const secureStorage = {
  setDefaultKeychainAccess: vi.fn(async () => {}),
  get: vi.fn(async (key: string) => (keychain.has(key) ? keychain.get(key) : null)),
  set: vi.fn(async (key: string, value: unknown) => { keychain.set(key, value); }),
  remove: vi.fn(async (key: string) => keychain.delete(key)),
};

let server: FakeServer;
let plan: MigrationStep[];
let pending: { process: () => void; deliver: () => void } | null;
let holdLegacyBearer: Promise<void> | null;
let releaseLegacyBearer: () => void;
let axiosRefreshNetworkDown: boolean;
const fetchMock = vi.fn();
const originalLocation = window.location;

const flush = () => vi.advanceTimersByTimeAsync(5);
const legacyExchanges = () => server.log.filter((l) => l.startsWith('legacy-exchange'));
const axiosRefreshCalls = (axiosPost: ReturnType<typeof vi.fn>) =>
  axiosPost.mock.calls.filter(([url]) => String(url).endsWith('/auth/refresh'));
const migrationFetches = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/auth/refresh'));

function migrationResponse(r: { status: number; body?: any; cookie?: string }, unreadable = false) {
  if (r.cookie) server.jar = r.cookie; // the browser applies Set-Cookie on arrival
  if (r.status === 200 && r.cookie) server.lastMigrationSession = r.cookie;
  return {
    ok: r.status >= 200 && r.status < 300,
    status: r.status,
    json: async () => {
      if (unreadable) throw new SyntaxError('Unexpected end of JSON input');
      return r.body ?? {};
    },
  };
}

function installFetch() {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init: any) => {
    const path = String(url);
    if (path.endsWith('/auth/logout')) {
      // A cookie logout sent with raw fetch (e.g. cleaning up a session the
      // member already logged out of): revoke whatever the jar holds.
      server.log.push('fetch-logout');
      if (server.jar) server.valid.delete(server.jar);
      server.jar = null;
      return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
    }
    if (!path.endsWith('/auth/refresh')) return Promise.reject(new Error(`unexpected fetch ${path}`));
    expect(JSON.parse(init.body)).toEqual({ refreshToken: LEGACY_REFRESH });
    const step = plan.length > 1 ? plan.shift()! : plan[0];
    switch (step) {
      case 'auto':
        return Promise.resolve(migrationResponse(server.exchangeLegacy('fetch')));
      case 'unreadable':
        return Promise.resolve(migrationResponse(server.exchangeLegacy('fetch'), true));
      case 'network':
        return Promise.reject(new TypeError('Failed to fetch')); // never reached the server
      case 'hang':
        server.log.push('migration-hanging');
        return new Promise(() => {});
      case 'manual':
      default:
        return new Promise((resolve) => {
          let result: { status: number; body?: any; cookie?: string } | null = null;
          pending = {
            process: () => { if (!result) result = server.exchangeLegacy('fetch'); },
            deliver: () => { if (!result) result = server.exchangeLegacy('fetch'); resolve(migrationResponse(result)); },
          };
        });
    }
  });
  vi.stubGlobal('fetch', fetchMock);
}

async function load(native = false) {
  vi.resetModules();
  vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native } }));
  vi.doMock('@aparajita/capacitor-secure-storage', () => ({
    SecureStorage: secureStorage,
    KeychainAccess: { afterFirstUnlockThisDeviceOnly: 3 },
  }));
  vi.doMock('@sentry/react', () => ({ captureException: vi.fn(), setUser: vi.fn(), setContext: vi.fn(), addBreadcrumb: vi.fn() }));
  // These tests cover the deferred website cookie-session mode, which is off in
  // this release (session-config.ts); enable it for this harness only.
  vi.doMock('./session-config', () => ({ WEB_COOKIE_SESSIONS: true }));
  const axios = (await import('axios')).default;
  const { tokenStore } = await import('./token-store');
  const api = (await import('./api')).default;
  // Stub after the imports: axios reads the real location when it loads.
  Object.defineProperty(window, 'location', { value: { href: '/current' }, writable: true });

  // The api client's own refresh goes through axios.post (not the api instance).
  const axiosPost = vi.spyOn(axios, 'post').mockImplementation(async (url: string, body: any, config: any) => {
    if (!String(url).endsWith('/auth/refresh')) throw new Error(`unexpected axios.post ${url}`);
    if (axiosRefreshNetworkDown) throw networkError(config);
    const r = body?.refreshToken === LEGACY_REFRESH
      ? server.exchangeLegacy('axios')
      : body?.refreshToken
        ? (() => { server.log.push('bearer-refresh'); const s = server.mint(); const a = `A-${s}`; server.bearerValid.add(a); return { status: 200, body: { accessToken: a, refreshToken: `R-${s}` } }; })()
        : server.refreshCookie();
    if (r.status !== 200) throw unauthorized(config);
    if (r.cookie) server.jar = r.cookie;
    return ok(config, r.body);
  }) as unknown as ReturnType<typeof vi.fn>;

  api.defaults.adapter = (async (config: any) => {
    const url = String(config.url);
    const headers = config.headers as Record<string, string>;
    const auth = headers.Authorization;
    if (config.method === 'post' && url.startsWith('/auth/')) {
      const endpoint = url.slice('/auth/'.length);
      server.log.push(`auth:${endpoint}`);
      if (endpoint === 'logout') {
        // Revokes the session behind the presented refresh token and whatever
        // cookie the browser attached when this request was SENT.
        const body = typeof config.data === 'string' ? JSON.parse(config.data || '{}') : config.data ?? {};
        if (body.refreshToken === LEGACY_REFRESH) server.legacySpent = true;
        if (server.jar) server.valid.delete(server.jar);
        server.jar = null;
        return ok(config, { message: 'Logged out successfully' });
      }
      if (['login', 'register', 'google/token', 'quick-access', 'impersonate', 'change-password'].includes(endpoint)) {
        const s = server.mint();
        server.jar = s;
        server.lastLogin = s;
        return ok(config, { user: { id: 'u2', email: 'u2@simulator.amazonses.com', role: 'CLIENT' }, session: { userId: 'u2', role: 'CLIENT' } });
      }
      return ok(config, { message: 'ok' });
    }
    if (auth === `Bearer ${LEGACY_ACCESS}` && holdLegacyBearer) await holdLegacyBearer;
    if (auth) {
      // Bearer first, exactly like JwtStrategy: a bad Bearer is a 401 whatever the cookie.
      if (server.bearerOk(auth.replace(/^Bearer /, ''))) return ok(config, { ok: true });
      throw unauthorized(config);
    }
    if (headers['X-Auth-Transport'] === 'cookie' && server.jar && server.valid.has(server.jar)) return ok(config, { ok: true });
    throw unauthorized(config);
  }) as any;

  return { tokenStore, api, axiosPost };
}

function seedLegacySession() {
  localStorage.setItem('accessToken', LEGACY_ACCESS);
  localStorage.setItem('refreshToken', LEGACY_REFRESH);
  localStorage.setItem('userId', 'u1');
}

/** What main.tsx does: init, render once it resolves (capped at 2.5s). */
async function bootWebApp(tokenStore: { init(): Promise<void> }) {
  let rendered = false;
  void tokenStore.init().finally(() => { rendered = true; });
  await vi.advanceTimersByTimeAsync(RENDER_CAP_MS + 100);
  expect(rendered).toBe(true); // the existing 2.5s render cap is preserved
}

/** Mirrors use-auth.tsx logout(): fire-and-forget revoke, then clear at once. */
function logoutLikeUseAuth(api: any, tokenStore: any) {
  const accessToken = tokenStore.getAccessToken();
  const refreshToken = tokenStore.getRefreshToken();
  if (accessToken || refreshToken || tokenStore.hasSession()) {
    api.post('/auth/logout', refreshToken ? { refreshToken } : undefined,
      accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : undefined).catch(() => {});
  }
  tokenStore.clear();
  localStorage.removeItem('userId');
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.unstubAllGlobals();
  keychain.clear();
  localStorage.clear();
  vi.clearAllMocks();
  server = new FakeServer();
  plan = ['manual'];
  pending = null;
  holdLegacyBearer = null;
  axiosRefreshNetworkDown = false;
  installFetch();
});

afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(window, 'location', { value: originalLocation, writable: true });
});

// ---------------------------------------------------------------------------
// Original race (must fail on the current implementation)
// ---------------------------------------------------------------------------
describe('H1 — the original race', () => {
  it('R1: never presents the legacy refresh token again while the migration is still pending', async () => {
    seedLegacySession();
    const { tokenStore, api } = await load();
    await bootWebApp(tokenStore); // migration still in flight after the render cap

    const request = settleOf(api.get('/users/u1')); // expired legacy Bearer → 401
    await flush();
    expect(legacyExchanges()).toEqual([]); // the pending migration hasn't reached the server; nobody else may spend it

    pending!.deliver();
    await flush();
    const r = await request;
    expect(r.ok).toBe(true);
    expect(legacyExchanges()).toEqual(['legacy-exchange:fetch']);
  });

  it('R2: a member is not signed out when the migration wins the race on the server', async () => {
    seedLegacySession();
    const { tokenStore, api } = await load();
    await bootWebApp(tokenStore);
    pending!.process(); // the server has rotated the legacy token; the response is still on its way

    const request = settleOf(api.get('/users/u1'));
    await flush();
    pending!.deliver();
    await flush();
    const r = await request;

    expect(window.location.href).toBe('/current');
    expect(r.ok).toBe(true);
    expect(tokenStore.hasSession()).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Revised behaviour
// ---------------------------------------------------------------------------
describe('H1 — migration outcomes', () => {
  it('T1: three concurrent 401s during a successful migration cause zero extra refreshes', async () => {
    seedLegacySession();
    const { tokenStore, api, axiosPost } = await load();
    await bootWebApp(tokenStore);

    const requests = [api.get('/a'), api.get('/b'), api.get('/c')].map(settleOf);
    await flush();
    pending!.deliver();
    await flush();
    const results = await Promise.all(requests);

    expect(results.map((r) => r.ok)).toEqual([true, true, true]);
    expect(axiosRefreshCalls(axiosPost)).toHaveLength(0);
    expect(migrationFetches()).toHaveLength(1);
    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(localStorage.getItem('refreshToken')).toBeNull();
  });

  it('T2: a request sent with the legacy Bearer that 401s after the migration succeeded is retried without a refresh', async () => {
    seedLegacySession();
    server.legacyAccessExpired = false; // still valid when sent; the rotation then revokes it (shared jti)
    holdLegacyBearer = new Promise<void>((r) => { releaseLegacyBearer = r; });
    const { tokenStore, api, axiosPost } = await load();
    await bootWebApp(tokenStore);

    const request = settleOf(api.get('/slow'));
    await flush();
    pending!.deliver(); // migration settles while that request is still in flight
    await flush();
    releaseLegacyBearer(); // its 401 arrives now
    await flush();
    const r = await request;

    expect(r.ok).toBe(true);
    expect(axiosRefreshCalls(axiosPost)).toHaveLength(0);
  });

  it('T3: an invalid legacy session ends in /login with nothing left behind', async () => {
    seedLegacySession();
    server.legacyDead = true;
    const { tokenStore, api } = await load();
    await bootWebApp(tokenStore);

    const request = settleOf(api.get('/users/u1'));
    await flush();
    pending!.deliver(); // 401
    await flush();
    const r = await request;

    expect(r.ok).toBe(false);
    expect(window.location.href).toBe('/login');
    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(localStorage.getItem('refreshToken')).toBeNull();
    expect(tokenStore.hasSession()).toBe(false);
  });

  it('T4: a network failure keeps the legacy session, and one later exchange establishes the cookie session', async () => {
    seedLegacySession();
    plan = ['network', 'auto'];
    const { tokenStore, api } = await load();
    await bootWebApp(tokenStore);
    expect(localStorage.getItem('refreshToken')).toBe(LEGACY_REFRESH); // not treated as invalid

    const r = await (async () => { const p = settleOf(api.get('/users/u1')); await flush(); return p; })();

    expect(r.ok).toBe(true);
    expect(window.location.href).toBe('/current');
    expect(legacyExchanges()).toHaveLength(1); // the token reached the server exactly once
    expect(tokenStore.hasSession()).toBe(true);
  });

  it('T5: repeated network failures never sign the member out and never surface as a 401', async () => {
    seedLegacySession();
    plan = ['network'];
    axiosRefreshNetworkDown = true;
    const { tokenStore, api } = await load();
    await bootWebApp(tokenStore);

    const request = settleOf(api.get('/users/u1'));
    await vi.advanceTimersByTimeAsync(WAIT_CAP_MS + 1);
    const r = await request;

    expect(r.ok).toBe(false);
    // use-auth.tsx signs the member out on a 401 from /users/:id, so this must not be one
    expect((r as ResultErr).error?.response?.status).not.toBe(401);
    expect(window.location.href).toBe('/current');
    expect(localStorage.getItem('refreshToken')).toBe(LEGACY_REFRESH);
    expect(migrationFetches().length).toBeLessThanOrEqual(2); // at most one retry
  });

  it('T6: a migration still pending after the wait cap fails the request transiently, without a second exchange', async () => {
    seedLegacySession();
    plan = ['hang'];
    const { tokenStore, api, axiosPost } = await load();
    await bootWebApp(tokenStore);

    const request = settleOf(api.get('/users/u1'));
    await flush();
    expect(axiosRefreshCalls(axiosPost)).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(WAIT_CAP_MS + 1);
    const r = await request;

    expect(r.ok).toBe(false);
    expect((r as ResultErr).error?.response?.status).not.toBe(401);
    expect(migrationFetches()).toHaveLength(1);
    expect(axiosRefreshCalls(axiosPost)).toHaveLength(0);
    expect(localStorage.getItem('refreshToken')).toBe(LEGACY_REFRESH);
    expect(window.location.href).toBe('/current');
  });

  it('T9: a second tab losing the race on the server does not sign this tab out', async () => {
    seedLegacySession();
    const { tokenStore, api } = await load();
    await bootWebApp(tokenStore);
    // Another tab spent the same legacy token first and wrote the shared marker + cookies.
    server.legacySpent = true;
    server.jar = server.mint();
    localStorage.setItem('session', JSON.stringify({ userId: 'u1', role: 'CLIENT' }));
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');

    pending!.deliver(); // this tab's migration: 401
    await flush();
    const r = await (async () => { const p = settleOf(api.get('/users/u1')); await flush(); return p; })();

    expect(r.ok).toBe(true);
    expect(window.location.href).toBe('/current');
    expect(tokenStore.hasSession()).toBe(true);
  });

  it('T10: an old backend (tokens in the body) still works, without spending the legacy token twice', async () => {
    seedLegacySession();
    server.oldBackend = true;
    const { tokenStore, api, axiosPost } = await load();
    await bootWebApp(tokenStore);

    const first = settleOf(api.get('/users/u1'));
    await flush();
    pending!.deliver();
    await flush();
    expect((await first).ok).toBe(true);
    expect(axiosRefreshCalls(axiosPost)).toHaveLength(0);
    expect(tokenStore.getAccessToken()).toBe('A-S1');

    const second = settleOf(api.get('/users/u1'));
    await flush();
    expect((await second).ok).toBe(true);
  });

  it('T11: a 200 whose body cannot be read still counts as an established cookie session', async () => {
    seedLegacySession();
    plan = ['unreadable'];
    const { tokenStore, api } = await load();
    await bootWebApp(tokenStore);

    const r = await (async () => { const p = settleOf(api.get('/users/u1')); await flush(); return p; })();

    expect(r.ok).toBe(true);
    expect(window.location.href).toBe('/current');
    expect(tokenStore.hasSession()).toBe(true);
    expect(tokenStore.getClaims()?.userId).toBe('u1');
    expect(localStorage.getItem('refreshToken')).toBeNull();
  });

  it('T12: init() called repeatedly still sends one migration request', async () => {
    seedLegacySession();
    plan = ['auto'];
    const { tokenStore } = await load();
    await Promise.all([tokenStore.init(), tokenStore.init(), tokenStore.init()]);
    expect(migrationFetches()).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Auth actions while a migration is unsettled
// ---------------------------------------------------------------------------
describe('H1 — login and logout during a migration', () => {
  it.each(['login', 'register', 'google/token', 'quick-access', 'impersonate', 'change-password'])(
    'T7a: POST /auth/%s waits for the migration to settle before it is sent',
    async (endpoint) => {
      seedLegacySession();
      const { tokenStore, api } = await load();
      await bootWebApp(tokenStore);

      const request = settleOf(api.post(`/auth/${endpoint}`, {}));
      await flush();
      expect(server.log).not.toContain(`auth:${endpoint}`);

      pending!.deliver();
      await flush();
      const r = await request;
      expect(r.ok).toBe(true);
      expect(server.log).toContain(`auth:${endpoint}`);
      expect(server.jar).toBe(server.lastLogin); // the new session's cookies are the ones left
    },
  );

  it('T7b: a login is refused, not sent, if the migration is still unsettled at the cap', async () => {
    seedLegacySession();
    plan = ['hang'];
    const { tokenStore, api } = await load();
    await bootWebApp(tokenStore);

    const request = settleOf(api.post('/auth/login', { email: 'x', password: 'y' }));
    await vi.advanceTimersByTimeAsync(WAIT_CAP_MS + 1);
    const r = await request;

    expect(r.ok).toBe(false);
    expect(server.log).not.toContain('auth:login');
  });

  it.each(['forgot-password', 'reset-password', 'change-email', 'confirm-email-change', 'set-password'])(
    'T7c: POST /auth/%s (never sets cookies) is not delayed by a pending migration',
    async (endpoint) => {
      seedLegacySession();
      const { tokenStore, api } = await load();
      await bootWebApp(tokenStore);

      const request = settleOf(api.post(`/auth/${endpoint}`, {}));
      await flush();
      expect(server.log).toContain(`auth:${endpoint}`);
      expect((await request).ok).toBe(true);
    },
  );

  it('T8: logout during a migration is immediate, and the late migration response cannot restore the session', async () => {
    seedLegacySession();
    const { tokenStore, api } = await load();
    await bootWebApp(tokenStore);
    pending!.process(); // server already minted the new cookie session; response in flight

    logoutLikeUseAuth(api, tokenStore);
    expect(tokenStore.hasSession()).toBe(false); // the UI is signed out at once
    await flush();
    expect(server.log).toContain('auth:logout'); // logout itself is not held by the gate

    pending!.deliver(); // late 200: the browser now holds the migration's cookies
    await flush();

    expect(tokenStore.hasSession()).toBe(false);
    expect(server.valid.has(server.lastMigrationSession!)).toBe(false); // revoked, not left alive
    expect(server.jar).toBeNull();
  });

  it('T8b: a fresh login after that logout keeps its own cookies, not the late migration\'s', async () => {
    seedLegacySession();
    const { tokenStore, api } = await load();
    await bootWebApp(tokenStore);
    pending!.process();

    logoutLikeUseAuth(api, tokenStore);
    await flush();
    const login = settleOf(api.post('/auth/login', { email: 'x', password: 'y' }));
    await flush();
    pending!.deliver(); // the old migration's Set-Cookie arrives last
    await flush();
    const r = await login;

    expect(r.ok).toBe(true);
    expect(server.jar).toBe(server.lastLogin);
    expect(server.valid.has(server.lastMigrationSession!)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Native (Bearer, Keychain) must be untouched
// ---------------------------------------------------------------------------
describe('H1 — native app unchanged', () => {
  it('N1: refreshes with the Keychain token over Bearer, with no migration, gate or transport header', async () => {
    keychain.set('accessToken', 'native-expired');
    keychain.set('refreshToken', 'native-r');
    const { tokenStore, api, axiosPost } = await load(true);
    await tokenStore.init();

    const r = await (async () => { const p = settleOf(api.get('/users/u1')); await flush(); return p; })();
    expect(r.ok).toBe(true);
    expect(axiosPost).toHaveBeenCalledWith(expect.stringMatching(/\/auth\/refresh$/), { refreshToken: 'native-r' },
      { headers: {}, withCredentials: false });
    expect(fetchMock).not.toHaveBeenCalled();

    const login = settleOf(api.post('/auth/login', {}));
    await flush();
    expect(server.log).toContain('auth:login'); // sent at once
    expect((await login).ok).toBe(true);
  });
});
