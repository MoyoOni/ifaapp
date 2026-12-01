import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';

const env = vi.hoisted(() => ({ native: true, resume: null as null | (() => void), removed: 0 }));
vi.mock('@/lib/native/platform', () => ({ get isNativeApp() { return env.native; }, currentPlatform: () => 'android', apiPlatform: () => 'android' }));
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: (name: string, cb: (s: { isActive: boolean }) => void) => {
      if (name === 'appStateChange') env.resume = () => cb({ isActive: true });
      return Promise.resolve({ remove: () => { env.removed++; } });
    },
  },
}));
vi.mock('@/lib/native', async () => ({
  ...(await vi.importActual<object>('@/lib/native/event-catch-up')),
  get isNativeApp() { return env.native; },
  REMINDER_LEAD_MS: 2 * 3600_000,
}));
const auth = { user: { id: 'm1' } as { id: string } | null, isAuthenticated: true };
vi.mock('@/shared/hooks/use-auth', () => ({ useAuth: () => ({ ...auth }) }));
const get = vi.fn();
vi.mock('@/lib/api', () => ({ default: { get: (...a: unknown[]) => get(...a) } }));

import { recordReminder, clearCatchUps } from '@/lib/native/event-catch-up';
import { EventCatchUpNotice } from './event-catch-up-notice';

const H = 3600_000;
const reg = (id = 'ev-1', title = 'Ọdún Ifá', startIn = H) => ({ status: 'REGISTERED', event: { id, title, slug: `slug-${id}`, startDate: new Date(Date.now() + startIn).toISOString(), endDate: new Date(Date.now() + startIn + 2 * H).toISOString() } });
const Where = () => <p data-testid="where">{useLocation().pathname}</p>;
const ui = (strict = false) => {
  const tree = <MemoryRouter><EventCatchUpNotice /><Where /></MemoryRouter>;
  return strict ? <React.StrictMode>{tree}</React.StrictMode> : tree;
};
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

describe('EventCatchUpNotice', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    env.native = true;
    env.resume = null;
    auth.user = { id: 'm1' };
    auth.isAuthenticated = true;
    get.mockResolvedValue({ data: [reg()] });
    recordReminder('m1', 'ev-1', Date.now() - 1000);
  });

  it('shows the event, opens it, and does not come back', async () => {
    const { unmount } = render(ui());
    fireEvent.click(await screen.findByRole('button', { name: /Ọdún Ifá.*Starts/ }));
    expect(screen.getByTestId('where')).toHaveTextContent('/events/slug-ev-1');
    unmount();
    render(ui());
    await settle();
    expect(screen.queryByText('Ọdún Ifá')).toBeNull();
  });

  it('never claims the phone missed, failed to show or lost anything', async () => {
    render(ui());
    await screen.findByText('Ọdún Ifá');
    expect(document.body.textContent).toContain('You asked to be reminded about this event.');
    expect(document.body.textContent).not.toMatch(/miss|fail|lost|didn.t|did not|couldn.t|notification|late/i);
  });

  it('says "Started" for an event under way', async () => {
    get.mockResolvedValue({ data: [reg('ev-1', 'Ọdún Ifá', -H)] });
    render(ui());
    expect(await screen.findByRole('button', { name: /Started/ })).toBeInTheDocument();
  });

  it('one notice under React StrictMode\'s double mount', async () => {
    render(ui(true));
    expect(await screen.findAllByText('Ọdún Ifá')).toHaveLength(1);
    await settle();
    expect(screen.getAllByText('Ọdún Ifá')).toHaveLength(1);
  });

  it('two checks at once (launch and resume) show it once', async () => {
    let answer!: (v: unknown) => void;
    const reply = new Promise((r) => (answer = r));
    get.mockReturnValue(reply);
    render(ui());
    act(() => env.resume!());
    expect(get).toHaveBeenCalledTimes(2);
    answer({ data: [reg()] });
    await settle();
    expect(screen.getAllByText('Ọdún Ifá')).toHaveLength(1);
  });

  it('appears on coming back to the app, not only on a cold start', async () => {
    localStorage.clear();
    render(ui());
    await settle();
    expect(get).not.toHaveBeenCalled(); // nothing to check: no request
    recordReminder('m1', 'ev-1', Date.now() - 1);
    act(() => env.resume!());
    expect(await screen.findByText('Ọdún Ifá')).toBeInTheDocument();
  });

  it('offline or a server error: shows nothing, forgets nothing, tries again next time', async () => {
    get.mockRejectedValueOnce(new Error('offline'));
    render(ui());
    await settle();
    expect(screen.queryByText('Ọdún Ifá')).toBeNull();
    act(() => env.resume!());
    expect(await screen.findByText('Ọdún Ifá')).toBeInTheDocument();
  });

  it('an unexpected answer shows nothing and forgets nothing', async () => {
    get.mockResolvedValueOnce({ data: { error: 'x' } });
    render(ui());
    await settle();
    expect(localStorage.getItem('event-catch-up.v1')).toContain('ev-1');
  });

  it('a member who left the event sees nothing', async () => {
    get.mockResolvedValue({ data: [] });
    render(ui());
    await settle();
    expect(screen.queryByText('Ọdún Ifá')).toBeNull();
    expect(localStorage.getItem('event-catch-up.v1')).toBeNull();
  });

  it('account switch while the request is on its way: the answer is dropped', async () => {
    let answer!: (v: unknown) => void;
    get.mockReturnValueOnce(new Promise((r) => (answer = r)));
    const { rerender } = render(ui());
    auth.user = { id: 'm2' };
    rerender(ui());
    answer({ data: [reg()] });
    await settle();
    expect(screen.queryByText('Ọdún Ifá')).toBeNull();
    expect(localStorage.getItem('event-catch-up.v1')).toBeNull(); // m1's record is gone
  });

  it('account switch while the notice is open: it closes at once', async () => {
    const { rerender } = render(ui());
    await screen.findByText('Ọdún Ifá');
    auth.user = { id: 'm2' };
    rerender(ui());
    await waitFor(() => expect(screen.queryByText('Ọdún Ifá')).toBeNull());
  });

  it('sign-out while the notice is open closes it; while a request is on its way, drops it', async () => {
    let answer!: (v: unknown) => void;
    get.mockReturnValueOnce(new Promise((r) => (answer = r)));
    const { rerender } = render(ui());
    auth.user = null;
    auth.isAuthenticated = false;
    clearCatchUps();
    rerender(ui());
    answer({ data: [reg()] });
    await settle();
    expect(screen.queryByText('Ọdún Ifá')).toBeNull();
    expect(env.removed).toBeGreaterThan(0);
  });

  it('several events share one notice', async () => {
    recordReminder('m1', 'ev-2', Date.now() - 1);
    get.mockResolvedValue({ data: [reg(), reg('ev-2', 'Ìtàn evening')] });
    render(ui());
    expect(await screen.findByText('Ìtàn evening')).toBeInTheDocument();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);
    await waitFor(() => expect(screen.queryByText('Ìtàn evening')).toBeNull());
  });

  it('asks the server only for this member', async () => {
    render(ui());
    await settle();
    expect(get.mock.calls).toEqual([['/events/user/m1/registrations']]);
  });

  it('does nothing on the website', async () => {
    env.native = false;
    render(ui());
    await settle();
    expect(get).not.toHaveBeenCalled();
    expect(localStorage.getItem('event-catch-up.v1')).toContain('"shown":false');
  });

  it('does nothing when signed out, even if a member is still remembered', async () => {
    auth.isAuthenticated = false;
    render(ui());
    await settle();
    expect(get).not.toHaveBeenCalled();
  });

  it('a session that ended while the request was on its way does not use up the notice', async () => {
    let answer!: (v: unknown) => void;
    get.mockReturnValueOnce(new Promise((r) => (answer = r)));
    const { rerender } = render(ui());
    auth.isAuthenticated = false; // expired: no sign-out, so the record is still there
    rerender(ui());
    answer({ data: [reg()] });
    await settle();
    expect(localStorage.getItem('event-catch-up.v1')).toContain('"shown":false');
    auth.isAuthenticated = true;
    rerender(ui());
    expect(await screen.findByText('Ọdún Ifá')).toBeInTheDocument();
  });

  it('an event that becomes due while a notice is open joins it', async () => {
    render(ui());
    await screen.findByText('Ọdún Ifá');
    recordReminder('m1', 'ev-2', Date.now() - 1);
    get.mockResolvedValue({ data: [reg(), reg('ev-2', 'Ìtàn evening')] });
    act(() => env.resume!());
    expect(await screen.findByText('Ìtàn evening')).toBeInTheDocument();
    expect(screen.getByText('Ọdún Ifá')).toBeInTheDocument();
  });
});
