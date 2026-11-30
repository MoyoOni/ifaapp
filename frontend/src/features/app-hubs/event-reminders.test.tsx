import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const scheduleEventReminder = vi.fn();
const reminderPermission = vi.fn();
vi.mock('@/lib/native', () => ({
  isNativeApp: true,
  tapHaptic: vi.fn(),
  enableNotifications: vi.fn(),
  permissions: { check: vi.fn() },
  scheduleEventReminder: (o: string, e: unknown) => scheduleEventReminder(o, e),
  cancelEventReminder: vi.fn(),
  scheduledReminderIds: vi.fn().mockResolvedValue(new Set()),
  reminderId: (o: string, id: string) => `${o}${id}`.length,
  reconcileEventReminders: vi.fn().mockResolvedValue({ cancelled: [], rescheduled: [] }),
  reminderPermission: () => reminderPermission(),
}));
const success = vi.fn();
vi.mock('@/shared/components/toast', () => ({ useToast: () => ({ success, error: vi.fn() }) }));
vi.mock('@/shared/hooks/use-auth', () => ({ useAuth: () => ({ user: null, isAuthenticated: false, logout: vi.fn() }) }));

import { EventReminders } from './app-hubs';

const ev = { id: 'ev-1', title: 'Ọdún Ifá gathering', slug: 'odun-ifa', startDate: new Date(Date.now() + 5 * 3600_000).toISOString() };

describe('EventReminders (Calendar)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('explains first; the system prompt only follows "Continue"', async () => {
    reminderPermission.mockResolvedValue('prompt');
    scheduleEventReminder.mockResolvedValue({ status: 'ok', value: new Date() });
    render(<MemoryRouter><EventReminders ownerId="m1" events={[ev]} /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Remind me' }));
    expect(await screen.findByText(/won’t show the event’s name/)).toBeInTheDocument();
    expect(scheduleEventReminder).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(scheduleEventReminder).toHaveBeenCalledWith('m1', ev));
  });

  it('never promises an exact time', async () => {
    reminderPermission.mockResolvedValue('prompt');
    scheduleEventReminder.mockResolvedValue({ status: 'ok', value: new Date() });
    render(<MemoryRouter><EventReminders ownerId="m1" events={[ev]} /></MemoryRouter>);
    expect(screen.getByText(/aim for about an hour before.*may deliver them later/)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Remind me' }));
    expect(await screen.findByText(/don’t rely on it for exact timing/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(success).toHaveBeenCalledWith(expect.stringContaining('aim to remind you about an hour before')));
  });

  it('skips the explanation once notifications are already allowed', async () => {
    reminderPermission.mockResolvedValue('granted');
    scheduleEventReminder.mockResolvedValue({ status: 'ok', value: new Date() });
    render(<MemoryRouter><EventReminders ownerId="m1" events={[ev]} /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Remind me' }));
    await waitFor(() => expect(scheduleEventReminder).toHaveBeenCalledWith('m1', ev));
    expect(screen.getByRole('button', { name: 'Reminder on' })).toHaveAttribute('aria-pressed', 'true');
  });
});
