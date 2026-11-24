/**
 * Session storage — the only place the client keeps anything about the session.
 *
 * Website: which transport is used is set by WEB_COOKIE_SESSIONS (session-config.ts).
 * In this release it is OFF: the website keeps tokens in localStorage and sends
 * them as Bearer, exactly as before, and nothing below about cookies or the
 * legacy migration runs. The cookie mode is kept, dormant, for a later project.
 *
 * Website (cookie transport, when enabled): the access and refresh tokens live in httpOnly
 * cookies the backend sets (see backend/src/auth/session-cookies.ts), so page
 * JavaScript never sees them. Every API request carries `X-Auth-Transport: cookie`.
 * This store only remembers that a session exists plus its public claims (user
 * id, role, impersonation) under SESSION_KEY.
 *   - Older sessions that still have tokens in localStorage are migrated once in
 *     `init()`: the refresh token is exchanged for cookies, then deleted. That
 *     exchange is the ONLY code allowed to send the legacy refresh token (it is
 *     single-use: the server revokes it on rotation). The api client waits for
 *     its outcome instead of refreshing with the same token, and holds requests
 *     that create a new session until it has settled (see lib/api.ts).
 *   - If a token ever arrives in a response body on the web (a backend without
 *     cookie support, e.g. mid-deploy), it is kept in localStorage and sent as a
 *     Bearer header exactly as before, so login never breaks on deploy order.
 *
 * iOS/Android app (Bearer transport): tokens live in the Keychain / Android
 * Keystore via @aparajita/capacitor-secure-storage. `init()` loads them into an
 * in-memory cache before the app renders; reads come from the cache, writes
 * update it at once and persist asynchronously.
 *
 * Known trade-off (native): if the app is killed between a cache update and the
 * Keychain write finishing, that write is lost and the user signs in again. A
 * synchronous Keychain write would block the UI thread.
 */
import { Capacitor } from '@capacitor/core';
import { SecureStorage, KeychainAccess } from '@aparajita/capacitor-secure-storage';
import { logger } from '@/shared/utils/logger';
import { decodeJwtPayload } from '@/shared/utils/jwt';
import { apiUrl } from './api-base';
import { WEB_COOKIE_SESSIONS } from './session-config';

const ACCESS_TOKEN = 'accessToken';
const REFRESH_TOKEN = 'refreshToken';
const SESSION_KEY = 'session';
type TokenKey = typeof ACCESS_TOKEN | typeof REFRESH_TOKEN;

export const AUTH_TRANSPORT_HEADER = 'X-Auth-Transport';

/** Public, non-secret facts about the current session. */
export interface SessionClaims {
  userId?: string;
  role?: string;
  isImpersonated?: boolean;
  impersonatorId?: string;
  expiresAt?: string;
}

/** Anything an auth endpoint returns: tokens (Bearer transport) and/or session claims (cookie transport). */
export interface AuthPayload {
  accessToken?: string;
  refreshToken?: string | null;
  /** Impersonation returns a single short-lived token and no refresh token. */
  token?: string;
  session?: SessionClaims;
}

// Never synchronise tokens to iCloud Keychain; keep them on this device only.
const ICLOUD_SYNC = false;
const KEYCHAIN_ACCESS = KeychainAccess.afterFirstUnlockThisDeviceOnly;
const INIT_TIMEOUT_MS = 2500;
/** How long a request may wait for an unsettled legacy migration before failing transiently. */
export const MIGRATION_WAIT_MS = 15_000;

/**
 * Result of exchanging a legacy localStorage session for cookies.
 *   established — the server issued a new session (cookies, or tokens from an old backend)
 *   invalid     — the server rejected the legacy session (401/403), or the member logged out meanwhile
 *   unknown     — no authoritative answer (network error, 5xx, 429): the token may or may not be spent
 *   not-needed  — native app, or no legacy session
 */
export type MigrationOutcome = 'established' | 'invalid' | 'unknown' | 'not-needed';

/**
 * A request could not be completed because the legacy session migration has not
 * settled yet. Deliberately not a 401 (no `response`): callers that end the session
 * on a 401 must not treat "still finishing" as "signed out".
 */
export class SessionPendingError extends Error {
  // Login/register forms show error.message as-is, so the message is member-facing.
  readonly userMessage = 'Still finishing your previous sign-in. Please try again in a moment.';
  constructor() {
    super('Still finishing your previous sign-in. Please try again in a moment.');
    this.name = 'SessionPendingError';
  }
}

const isNative = Capacitor.isNativePlatform();
/** Website with httpOnly cookie sessions. False in this release (see session-config.ts). */
const usesCookies = !isNative && WEB_COOKIE_SESSIONS;
const cache = new Map<TokenKey, string>();
let initPromise: Promise<void> | null = null;
// Website legacy migration: the exchange in flight (if any), its last outcome,
// and whether the one allowed retry after an `unknown` outcome has been used.
let migrationInFlight: Promise<MigrationOutcome> | null = null;
let migrationOutcome: MigrationOutcome | null = null;
let migrationRetried = false;

function read(key: TokenKey): string | null {
  return isNative ? cache.get(key) ?? null : localStorage.getItem(key);
}

function write(key: TokenKey, value: string): void {
  if (!isNative) {
    localStorage.setItem(key, value);
    return;
  }
  cache.set(key, value);
  SecureStorage.set(key, value, false, ICLOUD_SYNC, KEYCHAIN_ACCESS).catch((err) =>
    logger.warn(`[tokenStore] Keychain write failed for ${key}`, err),
  );
}

function remove(key: TokenKey): void {
  if (!isNative) {
    localStorage.removeItem(key);
    return;
  }
  cache.delete(key);
  SecureStorage.remove(key, ICLOUD_SYNC).catch((err) =>
    logger.warn(`[tokenStore] Keychain remove failed for ${key}`, err),
  );
}

function claimsFromToken(token: string | null): SessionClaims | null {
  if (!token) return null;
  const c = decodeJwtPayload<{ sub?: string; role?: string; isImpersonated?: boolean; impersonatorId?: string; impersonatedBy?: string; exp?: number }>(token);
  if (!c) return null;
  return {
    userId: c.sub,
    role: c.role,
    isImpersonated: c.isImpersonated ?? false,
    impersonatorId: c.impersonatorId ?? c.impersonatedBy,
    expiresAt: c.exp ? new Date(c.exp * 1000).toISOString() : undefined,
  };
}

function readWebSession(): SessionClaims | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as SessionClaims) : null;
  } catch {
    return null;
  }
}

async function loadFromKeychain(): Promise<void> {
  await SecureStorage.setDefaultKeychainAccess(KEYCHAIN_ACCESS);
  const [access, refresh] = await Promise.all([
    SecureStorage.get(ACCESS_TOKEN, false, ICLOUD_SYNC),
    SecureStorage.get(REFRESH_TOKEN, false, ICLOUD_SYNC),
  ]);
  if (typeof access === 'string' && access) cache.set(ACCESS_TOKEN, access);
  if (typeof refresh === 'string' && refresh) cache.set(REFRESH_TOKEN, refresh);

  // One-time migration for installs that stored tokens in localStorage.
  // The Keychain wins if it already has a session.
  const legacyAccess = localStorage.getItem(ACCESS_TOKEN);
  const legacyRefresh = localStorage.getItem(REFRESH_TOKEN);
  if (!legacyAccess && !legacyRefresh) return;
  if (cache.size === 0) {
    const writes: Promise<void>[] = [];
    if (legacyAccess) {
      cache.set(ACCESS_TOKEN, legacyAccess);
      writes.push(SecureStorage.set(ACCESS_TOKEN, legacyAccess, false, ICLOUD_SYNC, KEYCHAIN_ACCESS));
    }
    if (legacyRefresh) {
      cache.set(REFRESH_TOKEN, legacyRefresh);
      writes.push(SecureStorage.set(REFRESH_TOKEN, legacyRefresh, false, ICLOUD_SYNC, KEYCHAIN_ACCESS));
    }
    await Promise.all(writes);
    logger.info('[tokenStore] Migrated session tokens from localStorage to the Keychain');
  }
  // Only reached once the Keychain holds the session: drop the plaintext copies.
  localStorage.removeItem(ACCESS_TOKEN);
  localStorage.removeItem(REFRESH_TOKEN);
}

/**
 * Website: exchange a legacy localStorage refresh token for httpOnly cookies.
 * Never rejects; see MigrationOutcome. Not sent through the api client, so the
 * client's own request gate and 401 handling can never wait on themselves.
 */
async function exchangeLegacySession(): Promise<MigrationOutcome> {
  const legacyRefresh = localStorage.getItem(REFRESH_TOKEN);
  if (!legacyRefresh) return 'not-needed';
  const legacyAccess = localStorage.getItem(ACCESS_TOKEN);
  const headers = { 'Content-Type': 'application/json', [AUTH_TRANSPORT_HEADER]: 'cookie' };

  let response: Response;
  try {
    response = await fetch(apiUrl('/auth/refresh'), {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({ refreshToken: legacyRefresh }),
    });
  } catch (err) {
    logger.warn('[tokenStore] Session migration got no response; the legacy session is kept', err);
    return 'unknown';
  }

  if (response.status === 401 || response.status === 403) {
    localStorage.removeItem(ACCESS_TOKEN);
    localStorage.removeItem(REFRESH_TOKEN);
    // Another tab may have spent the same token first and set the shared cookies.
    return readWebSession() ? 'established' : 'invalid';
  }
  if (!response.ok) {
    logger.warn(`[tokenStore] Session migration failed with ${response.status}; the legacy session is kept`);
    return 'unknown';
  }

  // 200: the server rotated the session. On a cookie backend the browser has
  // already stored the new cookies, whether or not the body can be read.
  let payload: AuthPayload | null = null;
  try {
    payload = (await response.json()) as AuthPayload;
  } catch {
    payload = null;
  }

  // The member logged out while this was in flight (the legacy token was
  // cleared and nothing replaced it): end the session this response created.
  if (localStorage.getItem(REFRESH_TOKEN) !== legacyRefresh && !readWebSession()) {
    await fetch(apiUrl('/auth/logout'), {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(payload?.refreshToken ? { refreshToken: payload.refreshToken } : {}),
    }).catch((err) => logger.warn('[tokenStore] Could not revoke a session created after logout', err));
    return 'invalid';
  }

  if (payload && (payload.accessToken || payload.token || payload.session)) {
    tokenStore.saveSession(payload);
  } else {
    // Unreadable body: same user as the legacy session, so its claims stand in.
    tokenStore.saveSession({ session: claimsFromToken(legacyAccess) ?? {} });
  }
  logger.info('[tokenStore] Moved the website session from localStorage to httpOnly cookies');
  return 'established';
}

/**
 * Start the legacy migration, or join the one in flight. After an `unknown`
 * outcome one further exchange is allowed (it is only ever sent when no other
 * exchange is outstanding, so the two can never compete for the token).
 */
function startMigration(): Promise<MigrationOutcome> {
  if (!usesCookies) return Promise.resolve('not-needed');
  if (migrationInFlight) return migrationInFlight;
  if (migrationOutcome === 'established' || migrationOutcome === 'invalid') return Promise.resolve(migrationOutcome);
  if (!localStorage.getItem(REFRESH_TOKEN)) return Promise.resolve(migrationOutcome ?? 'not-needed');
  if (migrationOutcome === 'unknown') {
    if (migrationRetried) return Promise.resolve('unknown');
    migrationRetried = true;
  }
  const exchange = exchangeLegacySession()
    .catch(() => 'unknown' as const)
    .then((outcome) => {
      migrationOutcome = outcome;
      migrationInFlight = null;
      return outcome;
    });
  migrationInFlight = exchange;
  return exchange;
}

async function doInit(): Promise<void> {
  // Website on Bearer transport (this release): nothing to load or migrate.
  if (!isNative && !usesCookies) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      isNative ? loadFromKeychain() : startMigration(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out after ${INIT_TIMEOUT_MS}ms`)), INIT_TIMEOUT_MS);
      }),
    ]);
  } catch (err) {
    if (isNative) {
      // Never block the app on storage: continue signed out; the user signs in again.
      cache.clear();
      logger.warn('[tokenStore] Keychain read failed; continuing with no stored session', err);
    } else {
      // Render anyway; the exchange keeps running and the api client waits for it.
      logger.warn('[tokenStore] Session migration still running after the render cap', err);
    }
  } finally {
    clearTimeout(timer);
  }
}

export const tokenStore = {
  /** True only on a website with cookie sessions enabled (off in this release). */
  usesCookies,

  /** Load (native) or migrate (web) the session before first render. Never rejects. */
  init(): Promise<void> {
    if (!initPromise) initPromise = doInit();
    return initPromise;
  },

  /** Website: start the legacy migration, or join the one in flight (the single retry after `unknown`). */
  migrate: startMigration,

  /**
   * Website: the legacy migration's outcome once it settles, or 'pending' if it is
   * still unsettled after `capMs`. Never aborts the exchange.
   */
  migrationSettled(capMs: number): Promise<MigrationOutcome | 'pending'> {
    const inFlight = migrationInFlight;
    if (!inFlight) return Promise.resolve(migrationOutcome ?? 'not-needed');
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
      inFlight,
      new Promise<'pending'>((resolve) => { timer = setTimeout(() => resolve('pending'), capMs); }),
    ]).finally(() => clearTimeout(timer));
  },

  /** Website: the last settled migration outcome (null before any exchange settled). */
  migrationOutcome: (): MigrationOutcome | null => (usesCookies ? migrationOutcome : 'not-needed'),

  /** Website: tokens are still in localStorage (a legacy session, or an old backend's Bearer pair). */
  hasLegacySession: (): boolean => usesCookies && !!localStorage.getItem(REFRESH_TOKEN),

  /** Bearer token to send, if any (native always; web only for a legacy session). */
  getAccessToken: (): string | null => read(ACCESS_TOKEN),
  getRefreshToken: (): string | null => read(REFRESH_TOKEN),

  /** Whether a session exists (native: a token; web: cookie session marker or a legacy token). */
  hasSession(): boolean {
    if (!usesCookies) return !!read(ACCESS_TOKEN);
    return !!readWebSession() || !!read(ACCESS_TOKEN);
  },

  /** Whether a refresh can be attempted. */
  canRefresh(): boolean {
    if (!usesCookies) return !!read(REFRESH_TOKEN);
    return !!readWebSession() || !!read(REFRESH_TOKEN);
  },

  /** Public claims of the current session (role, impersonation, user id). */
  getClaims(): SessionClaims | null {
    if (usesCookies) {
      const session = readWebSession();
      if (session) return session;
    }
    return claimsFromToken(read(ACCESS_TOKEN));
  },

  /**
   * Store whatever an auth endpoint returned. Native keeps the tokens; the website
   * keeps only the session claims (tokens are in cookies) — unless the body still
   * carried tokens, in which case it keeps them as before (see the header comment).
   */
  saveSession(payload: AuthPayload): void {
    const access = payload.accessToken ?? payload.token;
    const isImpersonation = !payload.accessToken && !!payload.token;
    if (!usesCookies || access) {
      if (access) write(ACCESS_TOKEN, access);
      if (payload.refreshToken) write(REFRESH_TOKEN, payload.refreshToken);
      // Impersonation has no refresh token by design: drop the admin's own so an
      // expired impersonation can't silently swap back to the admin identity.
      if (isImpersonation) remove(REFRESH_TOKEN);
      if (!isNative) localStorage.removeItem(SESSION_KEY);
      return;
    }
    if (payload.session) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(payload.session));
      // Cookie session established: any legacy plaintext tokens are now stale.
      localStorage.removeItem(ACCESS_TOKEN);
      localStorage.removeItem(REFRESH_TOKEN);
    }
  },

  /** Dev/demo mode only: mark a client-side session with no backend tokens. */
  markDevSession(userId: string, role: string): void {
    if (!usesCookies) write(ACCESS_TOKEN, 'dev-token');
    else localStorage.setItem(SESSION_KEY, JSON.stringify({ userId, role, dev: true }));
  },

  /** Forget the session on this device (the server side is ended by /auth/logout). */
  clear(): void {
    remove(ACCESS_TOKEN);
    remove(REFRESH_TOKEN);
    if (!isNative) localStorage.removeItem(SESSION_KEY);
  },
};
