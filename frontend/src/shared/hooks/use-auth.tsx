import { createContext, useContext, useState, useEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { UserRole, AdminSubRole } from '@common';
import api from '@/lib/api';
import { DEMO_USERS } from '@/demo';
import { logger, setLogContext, clearLogContext } from '@/shared/utils/logger';
import { reportError } from '@/shared/config/sentry';
import { registerPushNotifications, deregisterPushNotifications } from '@/lib/firebase-messaging';
import { isDevModeActive } from '@/shared/utils/dev-mode';
import { decodeJwtPayload } from '@/shared/utils/jwt';
import type { User } from '@/types/user';
import type { AuthResponse } from '@/types/api/auth';
import { mapAuthUserToUser, mapDemoUserToUser } from '@/types/api/mappers/auth.mapper';
import { tokenStore, type AuthPayload } from '@/lib/token-store';
import { cancelAllEventReminders, keepOnlyRemindersOf, REMINDER_CLEANUP_SLOW_MS } from '@/lib/native/reminders';
import { isNativeApp } from '@/lib/native/platform';
import { ReminderCheckScreen } from '@/shared/components/reminder-check-screen';

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
}

type AuthContextValue = AuthState & {
  login: (email: string, password: string) => Promise<void>;
  quickAccess: (email: string) => Promise<void>;
  register: (email: string, password: string, name: string, role: UserRole, phone?: string, referredByCode?: string) => Promise<void>;
  logout: () => void;
  setUser: (user: User | null) => void;
  setTokenCheck: (authenticated: boolean) => void;
  devLogin: (role: UserRole) => void;
  impersonate: (userId: string, reason: string) => Promise<void>;
  /** App only: set while the reminder check is slow or has failed. AuthProvider then shows ReminderCheckScreen. */
  reminderProblem?: { problem: 'slow' | 'failed'; busy: boolean; retry: () => void };
};

/** App only: the check that this device holds none of another member's event reminders (keepOnlyRemindersOf). */
interface ReminderCheck {
  /** Which sign-in it is for. */
  cycle: number;
  ready: boolean;
  /** Set once the check has been slow or has failed; stays until it succeeds, so Try again keeps the screen up. */
  problem: 'slow' | 'failed' | null;
  /** The latest attempt started less than REMINDER_CLEANUP_SLOW_MS ago and hasn't answered. */
  busy: boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

/**
 * All the actual auth state/logic — a plain hook, not exported. Every
 * previous call site of `useAuth()` ran this independently, each with its
 * own isolated `useState`, so a login completed in one component (e.g. the
 * login form) was invisible to a different component's own `useAuth()` call
 * (e.g. the page deciding whether to redirect) until a full page refresh
 * remounted everything and re-read localStorage from scratch. `AuthProvider`
 * below runs this exactly once per app; every `useAuth()` call now reads the
 * same shared value via context instead.
 */
function useAuthState(): AuthContextValue {
  const [user, setUser] = useState<User | null>(null);
  const [tokenCheck, setTokenCheck] = useState(() => tokenStore.hasSession());
  const [isInitializing, setIsInitializing] = useState(true);
  const isAuthenticated = tokenCheck;
  const userId = user?.id || localStorage.getItem('userId');

  logger.info(`[useAuth] Render. tokenCheck: ${tokenCheck}, userId: ${userId}, isAuthenticated: ${isAuthenticated}`);

  // Fetch user data if authenticated
  const { data: userData, isLoading } = useQuery<User | null>({
    queryKey: ['user', userId],
    queryFn: async () => {
      logger.info(`[useAuth] Fetching user ${userId}`);
      if (!userId) return null;
      try {
        // P2-01: GET /users/:id returns a much richer, relational shape
        // (babalawoReviews, templesJoined, circleMemberships, etc.) than the
        // auth endpoints' embedded `user` object — it doesn't have a mapper
        // yet. Left as an untyped passthrough rather than force-fitting it
        // through mapAuthUserToUser, which would silently drop those fields.
        const response = await api.get(`/users/${userId}`);
        logger.info(`[useAuth] Fetched user data:`, response.data);
        return response.data;
      } catch (error: any) {
        logger.error(`[useAuth] Fetch error:`, error);

        // Always capture errors to Sentry
        reportError(error, 'auth_user_fetch');

        // Only an authoritative "this session is gone" answer may end the
        // session. A 401 here means the api client's refresh already failed;
        // 403/404 mean the account can't be used. Anything else -- a 429 rate
        // limit, a 5xx, a dropped connection -- is transient, and wiping the
        // tokens for it silently logged people out. Rethrow so react-query
        // retries and the tokens survive.
        const status = error?.response?.status;
        if (status === 401 || status === 403 || status === 404) {
          tokenStore.clear();
          localStorage.removeItem('userId');
          setTokenCheck(false);
          return null;
        }
        throw error;
      }
    },
    enabled: isAuthenticated && !!userId && !isDevModeActive(),
  });

  // Update user state when data is fetched; set user in log context for tracing
  useEffect(() => {
    if (userData) {
      // isImpersonated/impersonatorId are session claims, not persisted User
      // fields — GET /users/:id can never return them. (Until November 2026 this
      // read a claim named `impersonatedBy`, which the server never issues.)
      const claims = tokenStore.getClaims();
      setUser({
        ...userData,
        isImpersonated: claims?.isImpersonated ?? false,
        impersonatorId: claims?.impersonatorId,
      });
      localStorage.setItem('userId', userData.id);
      setLogContext({ userId: userData.id });
    }
  }, [userData]);

  // App only: before any signed-in screen, this device must hold no other member's event reminders. A session can end
  // without a sign-out (it expires) and someone else can then sign in on the same phone: the previous member's reminder
  // would still arrive, and tapping it would show which event they registered for. Same member: theirs are kept.
  // Fails closed: only a confirmed cleanup lets the member in. A slow or failing plugin keeps them on ReminderCheckScreen
  // (Try again, Sign out), never on a signed-in screen. A reminder tap is still checked again (reminders.ts).
  const memberId = user?.id;
  const [reminderCheck, setReminderCheck] = useState<ReminderCheck | null>(null);
  const [reminderAttempt, setReminderAttempt] = useState(0);
  // Results count only for the member, and the sign-in, they were started for: a member signing out and in again starts over.
  const reminderCycle = useRef<{ member: string | undefined; id: number }>({ member: undefined, id: 0 });
  const latestReminderRun = useRef(0);
  useEffect(() => {
    if (reminderCycle.current.member !== memberId) reminderCycle.current = { member: memberId, id: reminderCycle.current.id + 1 };
    if (!isNativeApp || !memberId) {
      setReminderCheck(null);
      return;
    }
    const cycle = reminderCycle.current.id;
    const run = ++latestReminderRun.current;
    const current = () => reminderCycle.current.id === cycle;
    // A retry keeps the screen up (problem stays); a new member starts with none.
    setReminderCheck((c) => (c?.cycle === cycle ? { ...c, busy: true } : { cycle, ready: false, problem: null, busy: true }));
    let answered = false;
    const slow = setTimeout(() => {
      if (answered || !current() || latestReminderRun.current !== run) return;
      logger.warn('[useAuth] reminder check is slow; keeping signed-in screens closed');
      setReminderCheck((c) => (c?.cycle === cycle && !c.ready ? { ...c, busy: false, problem: c.problem ?? 'slow' } : c));
    }, REMINDER_CLEANUP_SLOW_MS);
    void keepOnlyRemindersOf(memberId)
      .catch(() => false)
      .then((ok) => {
        answered = true;
        clearTimeout(slow);
        if (!current()) return;
        // Any attempt that succeeds for this sign-in lets the member in, including one that was slow.
        if (ok) setReminderCheck({ cycle, ready: true, problem: null, busy: false });
        else if (latestReminderRun.current === run) {
          logger.warn('[useAuth] reminder check failed; keeping signed-in screens closed');
          setReminderCheck((c) => (c?.cycle === cycle && !c.ready ? { ...c, busy: false, problem: 'failed' } : c));
        }
      });
    return () => clearTimeout(slow);
  }, [memberId, reminderAttempt]);
  // Decided from this render, not from the effect: a new member is shut out from their very first render.
  const reminderCheckCurrent = reminderCheck?.cycle === reminderCycle.current.id && reminderCycle.current.member === memberId ? reminderCheck : null;
  const remindersPending = isNativeApp && !!memberId && !reminderCheckCurrent?.ready;
  const reminderProblem =
    remindersPending && reminderCheckCurrent?.problem
      ? { problem: reminderCheckCurrent.problem, busy: reminderCheckCurrent.busy, retry: () => setReminderAttempt((n) => n + 1) }
      : undefined;

  // Handle initialization state
  useEffect(() => {
    if (!isLoading) {
      setIsInitializing(false);
    }
  }, [isLoading]);

  // Check localStorage on mount (only once)
  useEffect(() => {
    const storedUserId = localStorage.getItem('userId');
    if (storedUserId && tokenStore.hasSession() && !tokenCheck) {
      setTokenCheck(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Only run on mount

  const login = async (email: string, password: string) => {
    try {
      const response = await api.post<AuthResponse>('/auth/login', { email, password });
      const { user: userResponse } = response.data;
      const mappedUser = mapAuthUserToUser(userResponse);

      tokenStore.saveSession(response.data);
      localStorage.setItem('userId', mappedUser.id);

      setTokenCheck(true);
      setUser(mappedUser);
      setLogContext({ userId: mappedUser.id });
      registerPushNotifications().catch(() => {});
    } catch (error: any) {
      // Always capture authentication errors to Sentry
      reportError(error, 'auth_login');
      const errorMessage = error.response?.data?.message || error.message || 'Login failed';
      throw new Error(errorMessage);
    }
  };

  const quickAccess = async (email: string) => {
    try {
      logger.log('Quick Access: Attempting login for', email);
      const response = await api.post<AuthResponse>('/auth/quick-access', { email });
      logger.log('Quick Access: Response received', response.data);

      const { user: userResponse } = response.data;

      // Validate response has required fields
      if (!userResponse || !userResponse.id || !(response.data.accessToken || response.data.session)) {
        throw new Error('Invalid response from server');
      }

      // mapAuthUserToUser already defaults hasOnboarded via the DTO's
      // required field — quickAccessLogin always sets it server-side now,
      // but this stays defensive against older seeded rows.
      const mappedUser = { ...mapAuthUserToUser(userResponse), hasOnboarded: userResponse.hasOnboarded ?? true };

      tokenStore.saveSession(response.data);
      localStorage.setItem('userId', mappedUser.id);

      setTokenCheck(true);
      setUser(mappedUser);
      setLogContext({ userId: mappedUser.id });
      registerPushNotifications().catch(() => {});

      logger.log('Quick Access: Successfully logged in', mappedUser);
    } catch (error: any) {
      logger.error('Quick Access Error:', error);
      const errorMessage = error.response?.data?.message || error.message || 'Quick access failed';
      throw new Error(errorMessage);
    }
  };

  const register = async (email: string, password: string, name: string, role: UserRole, phone?: string, referredByCode?: string) => {
    try {
      const response = await api.post<AuthResponse>('/auth/register', {
        email, password, name, role,
        ...(phone ? { phone } : {}),
        ...(referredByCode ? { referredByCode } : {}),
      });
      const { user: userResponse } = response.data;
      const mappedUser = mapAuthUserToUser(userResponse);

      tokenStore.saveSession(response.data);
      localStorage.setItem('userId', mappedUser.id);

      setTokenCheck(true);
      setUser(mappedUser);
      setLogContext({ userId: mappedUser.id });
      registerPushNotifications().catch(() => {});
    } catch (error: any) {
      const errorMessage = error.response?.data?.message || error.message || 'Registration failed';
      throw new Error(errorMessage);
    }
  };

  const logout = () => {
    // Best-effort server-side revocation — fire and forget so a network blip
    // never blocks the user from clearing their local session. Local
    // logout below is what actually matters for this device.
    //
    // The token is read and passed explicitly *before* localStorage is cleared
    // below: api's request interceptor reads localStorage when the request is
    // actually sent (a tick later), so relying on it here sent the request with
    // no Authorization header, 401'd, and the server-side revocation never
    // happened -- every logout left its tokens valid until they expired.
    // On the website the tokens are httpOnly cookies the browser sends itself;
    // the server revokes the session and clears them.
    const accessToken = tokenStore.getAccessToken();
    const refreshToken = tokenStore.getRefreshToken();
    if (accessToken || refreshToken || tokenStore.hasSession()) {
      // Send the refresh token too: the access token only lives 15 minutes, and
      // once it has expired the server can still revoke the session from the
      // (7-day) refresh token alone.
      api
        .post(
          '/auth/logout',
          refreshToken ? { refreshToken } : undefined,
          accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : undefined
        )
        .catch(() => {});
    }
    clearLogContext();
    deregisterPushNotifications().catch(() => {});
    // App only (no-op on the website): this member's event reminders end with their session.
    cancelAllEventReminders().catch(() => {});
    tokenStore.clear();
    localStorage.removeItem('userId');
    setTokenCheck(false);
    setUser(null);
  };

  // Dev mode Mock Users mapped from single source of truth via mapDemoUserToUser
  // (P2-01) — DemoUser doesn't structurally satisfy User (missing hasOnboarded,
  // optional email/verified where User requires them), so this is the one
  // explicit mapping boundary instead of the `as any` casts it replaces.
  // Derived entirely from the static DEMO_USERS constant, so this is memoized
  // with an empty dep array to give it a stable reference across renders --
  // otherwise a fresh object every render would defeat the mount-only effect
  // below that depends on it.
  const MOCK_USERS: Record<string, User> = useMemo(() => {
    const vendorDemoUser =
      Object.values(DEMO_USERS).find((u) => u.role === UserRole.VENDOR) || DEMO_USERS['demo-vendor-1'];
    return {
      [UserRole.ADMIN]: mapDemoUserToUser(DEMO_USERS['demo-admin-1'], { adminSubRole: AdminSubRole.SUPER }),
      [UserRole.BABALAWO]: mapDemoUserToUser(DEMO_USERS['demo-baba-1']),
      [UserRole.CLIENT]: mapDemoUserToUser(DEMO_USERS['demo-client-1']),
      [UserRole.VENDOR]: mapDemoUserToUser(vendorDemoUser),
    };
  }, []);

  const devLogin = (role: UserRole) => {
    // EMG (P0-02): devLogin fabricates a fully "authenticated" session
    // entirely client-side — a fake accessToken, a mock User object, no
    // backend call at all. It must never run in production. Previously only
    // the /quick-access route's UI widget checked NODE_ENV; devLogin itself
    // and the route registration in App.tsx did not, and QuickAccessPage's
    // catch-block fallback would call this even after the backend correctly
    // rejected /auth/quick-access via ENABLE_QUICK_ACCESS!=true.
    if (process.env.NODE_ENV === 'production') {
      logger.error('devLogin blocked: not available in production');
      return;
    }
    const mockUser = MOCK_USERS[role];
    if (mockUser) {
      logger.log('Orisa dev mode activated:', role);
      // Ensure hasOnboarded is true for dev mode to bypass onboarding
      const devUser = { ...mockUser, hasOnboarded: true };
      setUser(devUser);
      setTokenCheck(true);
      setLogContext({ userId: devUser.id });
      localStorage.setItem('userId', devUser.id);
      localStorage.setItem('dev_mode_role', role);
      // Mark a client-side session so standard checks pass (no backend tokens)
      tokenStore.markDevSession(devUser.id, role);

      // No reload needed - React will handle state updates
    }
  };

  // Check for dev mode on mount (never rehydrate a fake session in production
  // — see devLogin above)
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    const devRole = localStorage.getItem('dev_mode_role');
    if (devRole && MOCK_USERS[devRole]) {
      const devUser = { ...MOCK_USERS[devRole], hasOnboarded: true };
      setUser(devUser);
      setTokenCheck(true);
      setLogContext({ userId: devUser.id });
    }
  }, [MOCK_USERS]);

  return {
    user,
    isAuthenticated,
    isLoading: isInitializing || remindersPending || (isLoading && !user && !isDevModeActive()),
    reminderProblem,
    login,
    quickAccess,
    register,
    logout: () => {
      logout();
      localStorage.removeItem('dev_mode_role');
    },
    setUser,
    setTokenCheck,
    devLogin,
    impersonate: async (userId: string, reason: string) => {
      try {
        // P2-01 discovery: this used to call POST /admin/impersonate/:userId
        // expecting { user, accessToken, refreshToken } back — but that route
        // (admin.service.ts::impersonateUser) only logs an audit event and
        // returns { impersonationLogged: true }, no tokens at all. The route
        // that actually establishes an impersonation session is
        // POST /auth/impersonate, which returns a single short-lived
        // (30 min) { token } — no refresh token, by design.
        const response = await api.post<AuthPayload>('/auth/impersonate', { userId, reason });
        // Bearer transport returns { token }; cookie transport sets the cookie
        // and returns { session }.
        const targetId = response.data.session?.userId
          ?? (response.data.token ? decodeJwtPayload<{ sub: string }>(response.data.token)?.sub : undefined);
        if (!targetId) {
          throw new Error('Invalid impersonation response from server');
        }

        // No refresh token for an impersonation session — leaving the
        // original admin's refresh token in place would let the axios 401
        // interceptor silently swap back to the admin's own identity the
        // moment the 30-minute impersonation token expires, without
        // surfacing that transition anywhere. saveSession drops it (and the
        // server clears the refresh cookie). Ending impersonation is a full
        // logout (see ImpersonationBanner's onStop) until a proper
        // session-restore flow exists.
        tokenStore.saveSession(response.data);
        localStorage.setItem('userId', targetId);
        localStorage.setItem('impersonationStartedAt', new Date().toISOString());

        setTokenCheck(true);
        setLogContext({ userId: targetId });

        // Force a page reload to the root to clear any admin-specific states
        window.location.href = '/';
      } catch (error: any) {
        const errorMessage = error.response?.data?.message || error.message || 'Impersonation failed';
        throw new Error(errorMessage);
      }
    },
  };
}

/**
 * Wraps the app once (see main.tsx) so every `useAuth()` call site shares
 * one real auth state instead of each maintaining its own independent copy.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const value = useAuthState();
  const problem = value.reminderProblem;
  return (
    <AuthContext.Provider value={value}>
      {children}
      {problem && <ReminderCheckScreen problem={problem.problem} busy={problem.busy} onRetry={problem.retry} onSignOut={value.logout} />}
    </AuthContext.Provider>
  );
}

/**
 * Authentication Hook
 * Reads the shared auth state from AuthProvider. Every component gets the
 * same `user`/`isAuthenticated` — a state change from any one of them (e.g.
 * a login form) is immediately visible to all the others (e.g. the page
 * that redirects once logged in), with no refresh required.
 */
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth() must be used within an <AuthProvider>');
  }
  return ctx;
}

