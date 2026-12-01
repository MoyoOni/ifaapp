import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const reconcile = vi.fn().mockResolvedValue({ cancelled: [], rescheduled: [] });
vi.mock('@/lib/native', () => ({
  isNativeApp: true,
  tapHaptic: vi.fn(),
  enableNotifications: vi.fn(),
  permissions: { check: vi.fn() },
  REMINDER_LEAD_MS: 2 * 3600_000,
  scheduleEventReminder: vi.fn(),
  cancelEventReminder: vi.fn(),
  scheduledReminderIds: vi.fn().mockResolvedValue(new Set()),
  reminderId: (o: string, id: string) => `${o}${id}`.length,
  reconcileEventReminders: (o: string, e: unknown) => reconcile(o, e),
  reminderPermission: vi.fn(),
}));
vi.mock('@/shared/components/toast', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock('@/shared/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'm1', role: 'VENDOR' }, isAuthenticated: true, logout: vi.fn() }) }));
const get = vi.fn();
vi.mock('@/lib/api', () => ({ default: { get: (...a: unknown[]) => get(...a) } }));

import { CalendarHub } from './app-hubs';

const ev = { id: 'ev-1', title: 'Ọdún Ifá gathering', slug: 'odun-ifa', startDate: new Date(Date.now() + 30 * 3600_000).toISOString() };
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><CalendarHub /></MemoryRouter>
    </QueryClientProvider>,
  );
const registrations = (reply: () => Promise<unknown>) =>
  get.mockImplementation((url: string) => (url.includes('/registrations') ? reply() : Promise.resolve({ data: [] })));

describe('Calendar only reconciles reminders against registrations it actually has', () => {
  beforeEach(() => vi.clearAllMocks());

  it('does not reconcile while registrations are loading (an empty list would cancel every reminder)', async () => {
    let answer!: (v: unknown) => void;
    registrations(() => new Promise((r) => (answer = r)));
    show();
    await waitFor(() => expect(get).toHaveBeenCalledWith('/events/user/m1/registrations'));
    expect(reconcile).not.toHaveBeenCalled();
    answer({ data: [{ id: 'r1', status: 'REGISTERED', event: ev }] });
    await waitFor(() => expect(reconcile).toHaveBeenCalledWith('m1', [ev]));
    expect(reconcile).toHaveBeenCalledTimes(1);
  });

  it('does not reconcile when registrations could not be loaded (offline, server error)', async () => {
    registrations(() => Promise.reject(new Error('offline')));
    show();
    await screen.findByRole('button', { name: /try again|retry/i });
    expect(reconcile).not.toHaveBeenCalled();
  });

  it('control: a member who really has no registrations is still reconciled', async () => {
    registrations(() => Promise.resolve({ data: [] }));
    show();
    await waitFor(() => expect(reconcile).toHaveBeenCalledWith('m1', []));
  });
});
