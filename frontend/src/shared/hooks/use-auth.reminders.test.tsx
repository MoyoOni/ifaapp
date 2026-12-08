/**
 * App only: no signed-in screen until this device is confirmed to hold no other member's event reminders (reminders.ts,
 * keepOnlyRemindersOf). A session can expire without a sign-out, and someone else can then sign in on the same phone.
 * Fails closed: a slow or failing check keeps the member on ReminderCheckScreen (Try again, Sign out), never lets them in.
 */
import React from 'react';
import { render, screen, act, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { UserRole } from '@common';

const native = vi.hoisted(() => ({ on: true }));
const keep = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock('@/lib/native/platform', () => ({ get isNativeApp() { return native.on; }, currentPlatform: () => 'android', apiPlatform: () => 'android' }));
vi.mock('@/lib/native/reminders', () => ({
  keepOnlyRemindersOf: (id: string) => keep.fn(id),
  cancelAllEventReminders: vi.fn().mockResolvedValue(0),
  REMINDER_CLEANUP_SLOW_MS: 3000,
}));
vi.mock('@/lib/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('@/lib/firebase-messaging', () => ({ registerPushNotifications: vi.fn().mockResolvedValue(undefined), deregisterPushNotifications: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@sentry/react', () => ({ setUser: vi.fn(), setContext: vi.fn(), captureException: vi.fn() }));
vi.mock('@/shared/utils/server-reachability', () => ({ useServerUnreachable: () => false }));

import api from '@/lib/api';
import { AuthProvider, useAuth } from './use-auth';
import { ProtectedRoute } from '@/shared/components/protected-route';

const member = (id: string) => ({ id, email: `${id}@device-test.invalid`, name: id, role: 'CLIENT', verified: true, hasOnboarded: true });
const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '');
const tokenFor = (id: string) => `${b64({ alg: 'HS256' })}.${b64({ sub: id, role: 'CLIENT', exp: 4102444800 })}.x`;
const loginResponse = (id: string) => ({ data: { user: member(id), accessToken: tokenFor(id), refreshToken: tokenFor(id) } });

let signIn: (id: string) => Promise<void>;
let signOut: () => void;
const Controls = () => {
  const auth = useAuth();
  const navigate = useNavigate();
  // As the login page does: sign in, then go to the signed-in screen.
  signIn = async (id) => {
    await auth.login(`${id}@device-test.invalid`, 'x');
    navigate('/app/home');
  };
  signOut = auth.logout;
  return null;
};
/** Every render of the signed-in screen, with the member it rendered for: even one render, never painted, counts. */
const renders: Array<string | undefined> = [];
const SignedInScreen = () => {
  renders.push(useAuth().user?.id);
  return <p>signed-in screen</p>;
};
const renderApp = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthProvider>
        <MemoryRouter initialEntries={['/app/home']}>
          <Controls />
          <Routes>
            <Route path="/app/home" element={<ProtectedRoute allowedRoles={[UserRole.CLIENT]}><SignedInScreen /></ProtectedRoute>} />
            <Route path="/login" element={<p>login screen</p>} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );

describe('sign-in waits until other members\' reminders are gone (app)', () => {
  beforeEach(() => {
    localStorage.clear();
    renders.length = 0;
    native.on = true;
    keep.fn.mockReset();
    vi.mocked(api.post).mockImplementation(async (url: string, body?: unknown) => (url === '/auth/login' ? loginResponse(String((body as { email: string }).email).split('@')[0]) : { data: {} }) as never);
    vi.mocked(api.get).mockImplementation(async (url: string) => ({ data: member(url.split('/').pop()!) }) as never);
  });
  afterEach(() => vi.useRealTimers());

  it('a second member signing in sees no signed-in screen until the first member\'s reminders are cleared', async () => {
    let finish!: () => void;
    keep.fn.mockImplementation(() => new Promise<boolean>((r) => { finish = () => r(true); }));
    renderApp();
    await act(() => signIn('m2'));
    expect(keep.fn).toHaveBeenCalledWith('m2');
    expect(screen.queryByText('signed-in screen')).toBeNull();
    await act(async () => finish());
    await screen.findByText('signed-in screen');
  });

  it('runs again for each new member, and for the same member signing in again', async () => {
    keep.fn.mockResolvedValue(true);
    renderApp();
    await act(() => signIn('m1'));
    await screen.findByText('signed-in screen');
    act(() => signOut());
    await act(() => signIn('m2'));
    await screen.findByText('signed-in screen');
    act(() => signOut());
    await act(() => signIn('m1'));
    await screen.findByText('signed-in screen');
    expect(keep.fn.mock.calls.map((c) => c[0])).toEqual(['m1', 'm2', 'm1']);
  });

  it('a sign-in without a sign-out in between (the previous session expired): the new member waits too', async () => {
    keep.fn.mockResolvedValue(true);
    renderApp();
    await act(() => signIn('m1'));
    await screen.findByText('signed-in screen');
    let finish!: () => void;
    keep.fn.mockImplementation(() => new Promise<boolean>((r) => { finish = () => r(true); }));
    await act(() => signIn('m2'));
    expect(keep.fn).toHaveBeenLastCalledWith('m2');
    expect(screen.queryByText('signed-in screen')).toBeNull();
    await act(async () => finish());
    await screen.findByText('signed-in screen');
  });

  it('app start with a saved session: runs before the first signed-in screen', async () => {
    let finish!: () => void;
    keep.fn.mockImplementation(() => new Promise<boolean>((r) => { finish = () => r(true); }));
    localStorage.setItem('userId', 'm1');
    localStorage.setItem('accessToken', tokenFor('m1'));
    renderApp();
    await waitFor(() => expect(keep.fn).toHaveBeenCalledWith('m1'));
    expect(screen.queryByText('signed-in screen')).toBeNull();
    await act(async () => finish());
    await screen.findByText('signed-in screen');
  });

  const checkScreen = () => screen.queryByRole('alertdialog');
  const deferred = () => {
    let settle!: (ok: boolean) => void;
    const promise = new Promise<boolean>((r) => { settle = r; });
    return { promise, settle };
  };

  it('a check slower than three seconds never lets the member in on its own: the screen says so, and they enter once it is confirmed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const slow = deferred();
    keep.fn.mockReturnValue(slow.promise);
    renderApp();
    await act(() => signIn('m2'));
    expect(checkScreen()).toBeNull(); // first three seconds: the usual loading screen
    await act(async () => { vi.advanceTimersByTime(3000); });
    expect(checkScreen()).not.toBeNull();
    expect(screen.getByText('Still getting ready')).toBeTruthy();
    expect(screen.queryByText('signed-in screen')).toBeNull();
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(screen.queryByText('signed-in screen')).toBeNull(); // still closed a minute later
    await act(async () => slow.settle(true));
    await screen.findByText('signed-in screen');
    expect(checkScreen()).toBeNull();
  });

  it('a failed check (the plugin rejected, or cancelling or the tray failed) keeps the member out until Try again succeeds', async () => {
    keep.fn.mockResolvedValueOnce(false).mockResolvedValueOnce(false);
    renderApp();
    await act(() => signIn('m2'));
    await screen.findByText('The app couldn’t finish getting ready');
    expect(screen.queryByText('signed-in screen')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(keep.fn).toHaveBeenCalledTimes(2));
    await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByText('signed-in screen')).toBeNull();
    const third = deferred();
    keep.fn.mockReturnValueOnce(third.promise);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('button', { name: 'Checking…' }); // the screen stays up while it checks
    expect(screen.queryByText('signed-in screen')).toBeNull();
    await act(async () => third.settle(true));
    await screen.findByText('signed-in screen');
    expect(checkScreen()).toBeNull();
    expect(keep.fn.mock.calls.map((c) => c[0])).toEqual(['m2', 'm2', 'm2']);
  });

  it('a check that never answers: Try again starts a new one, and that one can let the member in', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    keep.fn.mockReturnValueOnce(new Promise(() => {}));
    renderApp();
    await act(() => signIn('m2'));
    await act(async () => { vi.advanceTimersByTime(3000); });
    keep.fn.mockResolvedValueOnce(true);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText('signed-in screen');
  });

  it('Sign out from the screen signs the member out', async () => {
    keep.fn.mockResolvedValue(false);
    renderApp();
    await act(() => signIn('m2'));
    await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await screen.findByText('login screen');
    expect(checkScreen()).toBeNull();
    expect(localStorage.getItem('userId')).toBeNull();
  });

  it('the screen names no member and no event', async () => {
    keep.fn.mockResolvedValue(false);
    renderApp();
    await act(() => signIn('m2'));
    const text = (await screen.findByRole('alertdialog')).textContent ?? '';
    expect(text).not.toMatch(/m1|m2|event/i);
  });

  it('a late answer from an earlier sign-in does not open the next one', async () => {
    const first = deferred();
    keep.fn.mockReturnValueOnce(first.promise);
    renderApp();
    await act(() => signIn('m1'));
    const second = deferred();
    keep.fn.mockReturnValueOnce(second.promise);
    await act(() => signIn('m2')); // m1's session expired; m2 signs in while m1's check is still running
    await act(async () => first.settle(true));
    expect(screen.queryByText('signed-in screen')).toBeNull();
    await act(async () => second.settle(true));
    await screen.findByText('signed-in screen');
  });

  it('switching member without a sign-out: the signed-in screen does not render even once for the new member before the check', async () => {
    keep.fn.mockResolvedValueOnce(true);
    renderApp();
    await act(() => signIn('m1'));
    await screen.findByText('signed-in screen');
    const pending = deferred();
    keep.fn.mockReturnValueOnce(pending.promise);
    await act(() => signIn('m2'));
    expect(renders).not.toContain('m2');
    await act(async () => pending.settle(true));
    await screen.findByText('signed-in screen');
    expect(renders).toContain('m2');
  });

  it('a late answer from an earlier sign-in does not clear the next member\'s check screen', async () => {
    const first = deferred();
    keep.fn.mockReturnValueOnce(first.promise);
    renderApp();
    await act(() => signIn('m1'));
    keep.fn.mockResolvedValueOnce(false);
    await act(() => signIn('m2'));
    await screen.findByRole('alertdialog');
    await act(async () => first.settle(true));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(renders).not.toContain('m2');
  });

  it('a late answer from before a sign-out does not open the same member\'s next sign-in', async () => {
    const first = deferred();
    keep.fn.mockReturnValueOnce(first.promise);
    renderApp();
    await act(() => signIn('m1'));
    act(() => signOut());
    keep.fn.mockResolvedValueOnce(false);
    await act(() => signIn('m1'));
    await screen.findByRole('alertdialog');
    await act(async () => first.settle(true));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(renders).not.toContain('m1');
  });

  it('a check confirmed for a member does not carry over once they sign out and in again', async () => {
    keep.fn.mockResolvedValueOnce(true);
    renderApp();
    await act(() => signIn('m1'));
    await screen.findByText('signed-in screen');
    act(() => signOut());
    keep.fn.mockResolvedValueOnce(false);
    await act(() => signIn('m1'));
    await screen.findByRole('alertdialog');
    expect(screen.queryByText('signed-in screen')).toBeNull();
  });

  it('the website never waits for it', async () => {
    native.on = false;
    keep.fn.mockReturnValue(new Promise(() => {}));
    renderApp();
    await act(() => signIn('m2'));
    await screen.findByText('signed-in screen');
    expect(keep.fn).not.toHaveBeenCalled();
  });
});
