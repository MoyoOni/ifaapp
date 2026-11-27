import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { getAppTabs, tabForPath } from './tab-config';
import { rememberPath, destinationForTab, resetTab, saveScroll, scrollFor, clearTabStacks } from './tab-stacks';

// ── Pure rules ──────────────────────────────────────────────────────────────

describe('tab configuration (OD-1/OD-2)', () => {
  const labels = (role?: string) => getAppTabs(role).map((t) => t.label);

  it.each([
    ['CLIENT', 'Calendar'],
    ['BABALAWO', 'Calendar'],
    ['VENDOR', 'Shop'],
    ['ADMIN', 'Queue'],
    ['ADVISORY_BOARD_MEMBER', 'Queue'],
    [undefined, 'Calendar'],
  ])('%s gets Home · Explore · Community · %s · Me', (role, fourth) => {
    expect(labels(role)).toEqual(['Home', 'Explore', 'Community', fourth, 'Me']);
  });

  it('members get the native Home; other roles keep their dashboard; a visitor\'s Me goes to sign-in', () => {
    expect(getAppTabs('CLIENT')[0].root).toBe('/app/home');
    expect(getAppTabs('BABALAWO')[0].root).toBe('/practitioner/dashboard');
    expect(getAppTabs('VENDOR')[0].root).toBe('/vendor/dashboard');
    expect(getAppTabs(undefined)[0].root).toBe('/');
    expect(getAppTabs(undefined)[4].root).toBe('/login');
  });

  it('never exposes a paused feature as a tab or root', () => {
    for (const role of ['CLIENT', 'BABALAWO', 'VENDOR', 'ADMIN', 'ADVISORY_BOARD_MEMBER', undefined]) {
      for (const t of getAppTabs(role)) expect(t.root).not.toMatch(/messages|booking|consultation/);
    }
  });

  it.each([
    ['/forum/abc', 'CLIENT', 'community'],
    ['/circles/grief', 'CLIENT', 'community'],
    ['/events/odun', 'CLIENT', 'explore'],
    ['/academy/course-1', 'CLIENT', 'explore'], // academy stays in Explore (no schedule)
    ['/mentorship', 'CLIENT', 'calendar'],
    ['/wallet', 'CLIENT', 'me'],
    ['/vendor/orders/o1', 'VENDOR', 'shop'],
    ['/vendor/dashboard', 'VENDOR', 'home'],
    ['/admin/verification', 'ADMIN', 'queue'],
    ['/admin/advisory-board', 'ADVISORY_BOARD_MEMBER', 'home'], // their dashboard is Home
    ['/vendor/orders', 'CLIENT', 'home'], // not this role's tab → Home
    ['/client/dashboard', 'CLIENT', 'home'],
    ['/app/home', 'CLIENT', 'home'],
    ['/admin/users', 'ADMIN', 'queue'], // every admin screen is Queue work…
    ['/admin/temples', 'ADMIN', 'queue'],
    ['/admin/health', 'ADMIN', 'queue'],
    ['/admin', 'ADMIN', 'home'], // …except the admin's own dashboard
    ['/admin/dashboard', 'ADMIN', 'home'],
    ['/admin/verification', 'ADVISORY_BOARD_MEMBER', 'queue'],
    ['/practitioner/my-seekers', 'BABALAWO', 'home'],
    ['/practitioner/service-offering', 'BABALAWO', 'me'],
    ['/messages', 'CLIENT', 'home'], // paused: never a tab of its own
  ])('%s belongs to %s → %s', (path, role, tab) => {
    expect(tabForPath(path, role)).toBe(tab);
  });
});

describe('per-tab memory (UX-02)', () => {
  beforeEach(() => clearTabStacks());

  it('returns to the last screen of a tab, and the active tab pops to its root', () => {
    expect(destinationForTab('community', '/app/community')).toBe('/app/community');
    rememberPath('community', '/forum/t1');
    expect(destinationForTab('community', '/app/community')).toBe('/forum/t1');
    expect(resetTab('community', '/app/community')).toBe('/app/community');
    expect(destinationForTab('community', '/app/community')).toBe('/app/community');
  });

  it('keeps scroll positions per screen and forgets everything on sign-out', () => {
    saveScroll('/forum', 840.6);
    expect(scrollFor('/forum')).toBe(841);
    clearTabStacks();
    expect(scrollFor('/forum')).toBe(0);
  });
});

// ── The shell, rendered as in the app ───────────────────────────────────────

const authState = { user: { id: 'u1', role: 'CLIENT', name: 'Adé' } as Record<string, unknown> | null, isAuthenticated: true };
vi.mock('@/shared/hooks/use-auth', () => ({ useAuth: () => authState }));
vi.mock('@/lib/api', () => ({ default: { get: vi.fn().mockResolvedValue({ data: { count: 3 } }) } }));
const backHandlers: Array<(() => boolean) | null> = [];
vi.mock('@/lib/native', () => ({
  tapHaptic: vi.fn(),
  setBackHandler: (h: (() => boolean) | null) => backHandlers.push(h),
  onAppLink: () => () => {},
}));

import { NativeAppShell } from './native-app-shell';

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname}{l.search}</p>;
}

function renderShell(initial: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initial]}>
        <Routes>
          <Route path="*" element={<NativeAppShell><Where /></NativeAppShell>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('NativeAppShell', () => {
  beforeEach(() => {
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo; // jsdom has no scrolling
    clearTabStacks();
    backHandlers.length = 0;
    authState.user = { id: 'u1', role: 'CLIENT', name: 'Adé' };
    authState.isAuthenticated = true;
  });

  it('shows the five tabs with the active one marked, and the unread count on the bell', async () => {
    renderShell('/forum/t1');
    const tabs = screen.getAllByRole('button').filter((b) => b.closest('nav'));
    expect(tabs.map((b) => b.textContent)).toEqual(['Home', 'Explore', 'Community', 'Calendar', 'Me']);
    expect(screen.getByRole('button', { name: 'Community' })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByRole('button', { name: 'Notifications, 3 unread' })).toBeInTheDocument();
  });

  it('switching tabs restores each tab\'s last screen; tapping the active tab returns to its root', () => {
    renderShell('/forum/t1'); // Community is on a thread
    fireEvent.click(screen.getByRole('button', { name: 'Explore' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/app/explore');
    fireEvent.click(screen.getByRole('button', { name: 'Community' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/forum/t1');
    fireEvent.click(screen.getByRole('button', { name: 'Community' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/app/community');
  });

  it('Android back: from a tab root other than Home it goes Home; at Home it lets the OS close the app', () => {
    renderShell('/app/calendar');
    let handler = backHandlers.filter(Boolean).at(-1)!;
    act(() => { expect(handler()).toBe(true); });
    expect(screen.getByTestId('where')).toHaveTextContent('/app/home'); // members' native Home
    handler = backHandlers.filter(Boolean).at(-1)!;
    expect(handler()).toBe(false);
  });

  it('a signed-out visitor sees Calendar and a sign-in Me, and no bell', () => {
    authState.user = null;
    authState.isAuthenticated = false;
    renderShell('/');
    expect(screen.queryByRole('button', { name: /Notifications/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Me' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/login');
  });
});
