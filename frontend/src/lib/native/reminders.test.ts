import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const ln = {
  checkPermissions: vi.fn(),
  requestPermissions: vi.fn(),
  schedule: vi.fn().mockResolvedValue({}),
  cancel: vi.fn().mockResolvedValue(undefined),
  getPending: vi.fn(),
  addListener: vi.fn().mockResolvedValue({}),
};

async function load(native = true) {
  vi.resetModules();
  vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native, getPlatform: () => (native ? 'ios' : 'web') } }));
  vi.doMock('@capacitor/local-notifications', () => ({ LocalNotifications: ln }));
  vi.doMock('@capacitor/push-notifications', () => ({ PushNotifications: {} }));
  vi.doMock('@capacitor/camera', () => ({ Camera: {} }));
  vi.doMock('@capacitor/app', () => ({ App: { addListener: vi.fn().mockResolvedValue({}), getLaunchUrl: vi.fn().mockResolvedValue({}) } }));
  return { r: await import('./reminders'), links: await import('./links') };
}

const NOW = Date.UTC(2026, 10, 24, 12, 0, 0);
const event = { id: 'ev-1', title: 'Ọdún Ifá gathering', slug: 'odun-ifa', startDate: new Date(NOW + 5 * 3600_000).toISOString() };

describe('event reminders (NT-06)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('asks permission only when the member taps Remind me, then schedules two hours before with a link', async () => {
    ln.checkPermissions.mockResolvedValue({ display: 'prompt' });
    ln.requestPermissions.mockResolvedValue({ display: 'granted' });
    const { r } = await load();
    const res = await r.scheduleEventReminder('m1', event, NOW);
    expect(res).toEqual({ status: 'ok', value: new Date(NOW + 3 * 3600_000) });
    expect(ln.requestPermissions).toHaveBeenCalledTimes(1);
    const n = ln.schedule.mock.calls[0][0].notifications[0];
    expect(n).toMatchObject({ id: r.reminderId('m1', 'ev-1'), title: r.REMINDER_TITLE, body: r.REMINDER_BODY, channelId: 'events', extra: { kind: 'event-reminder', ownerId: 'm1', eventId: 'ev-1', link: '/events/odun-ifa' } });
    // The lock screen never shows what the event is.
    expect(`${n.title} ${n.body}`).not.toContain('Ọdún Ifá');
  });

  it('asks for an inexact alarm, so Android never opens its exact-alarm settings screen', async () => {
    ln.checkPermissions.mockResolvedValue({ display: 'granted' });
    const { r } = await load();
    await r.scheduleEventReminder('m1', event, NOW);
    const n = ln.schedule.mock.calls[0][0].notifications[0];
    expect(n.isExactNotification).toBe(false); // the plugin's default is true
    expect(n.isExactMandatory ?? false).toBe(false);
    expect(n.schedule.allowWhileIdle).toBe(true);
  });

  it('a rescheduled reminder is inexact too', async () => {
    ln.getPending.mockResolvedValue({ notifications: [{ id: 5, extra: { kind: 'event-reminder', ownerId: 'm1', eventId: event.id, startDate: new Date(NOW + 2 * 3600_000).toISOString() } }] });
    ln.checkPermissions.mockResolvedValue({ display: 'granted' });
    const { r } = await load();
    await r.reconcileEventReminders('m1', [event], NOW);
    expect(ln.schedule.mock.calls[0][0].notifications[0].isExactNotification).toBe(false);
  });

  it('the notification text promises no time: delivery can be late', async () => {
    const { r } = await load();
    expect(`${r.REMINDER_TITLE} ${r.REMINDER_BODY}`).not.toMatch(/hour|minute|soon|starts|starting|now|\d/i);
  });

  it('the Android manifest removes the exact-alarm permission the plugin adds, and adds no other', () => {
    const manifest = readFileSync(resolve(process.cwd(), 'android/app/src/main/AndroidManifest.xml'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const uses = manifest.match(/<uses-permission[^>]*EXACT_ALARM[^>]*>/g) ?? [];
    expect(uses).toEqual(['<uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" tools:node="remove" />']);
  });

  it('reports a refusal and schedules nothing', async () => {
    ln.checkPermissions.mockResolvedValue({ display: 'denied' });
    const { r } = await load();
    await expect(r.scheduleEventReminder('m1', event, NOW)).resolves.toEqual({ status: 'blocked' });
    expect(ln.schedule).not.toHaveBeenCalled();
  });

  it('won\'t schedule a reminder that would already be in the past', async () => {
    const { r } = await load();
    const soon = { ...event, startDate: new Date(NOW + 119 * 60_000).toISOString() };
    await expect(r.scheduleEventReminder('m1', soon, NOW)).resolves.toEqual({ status: 'error', message: 'too-late' });
    expect(ln.checkPermissions).not.toHaveBeenCalled();
  });

  it('is unsupported on the website', async () => {
    const { r } = await load(false);
    await expect(r.scheduleEventReminder('m1', event, NOW)).resolves.toEqual({ status: 'unsupported' });
  });

  it('ids are stable positive integers per event', async () => {
    const { r } = await load();
    expect(r.reminderId('m1', 'ev-1')).toBe(r.reminderId('m1', 'ev-1'));
    expect(r.reminderId('m1', 'ev-1')).not.toBe(r.reminderId('m1', 'ev-2'));
    expect(Number.isInteger(r.reminderId('m1', 'x')) && r.reminderId('m1', 'x') > 0).toBe(true);
  });

  it('tapping a reminder opens its event', async () => {
    const { r, links } = await load();
    r.initReminderTaps();
    const seen: string[] = [];
    links.onAppLink((l) => seen.push(l.path));
    const handler = ln.addListener.mock.calls.find(([e]) => e === 'localNotificationActionPerformed')![1];
    handler({ notification: { extra: { link: '/events/odun-ifa' } } });
    expect(seen).toEqual(['/events/odun-ifa']);
  });

  it('scheduling the same event twice uses one id (replaces, never duplicates)', async () => {
    ln.checkPermissions.mockResolvedValue({ display: 'granted' });
    const { r } = await load();
    await r.scheduleEventReminder('m1', event, NOW);
    await r.scheduleEventReminder('m1', event, NOW);
    const ids = ln.schedule.mock.calls.map((c) => c[0].notifications[0].id);
    expect(new Set(ids).size).toBe(1);
  });

  describe('reconciling with current registrations', () => {
    const pendingFor = (e: typeof event, start = e.startDate, ownerId = 'm1') => ({ id: 1 + e.id.length + ownerId.length, extra: { kind: 'event-reminder', ownerId, eventId: e.id, startDate: start, link: `/events/${e.slug}` } });
    const other = { id: 'ev-2', title: 'Ìtàn evening', slug: 'itan', startDate: new Date(NOW + 8 * 3600_000).toISOString() };

    it('cancels reminders for events the member left, keeps the rest untouched', async () => {
      ln.getPending.mockResolvedValue({ notifications: [pendingFor(event), pendingFor(other), { id: 99, extra: { kind: 'something-else' } }] });
      const { r } = await load();
      const res = await r.reconcileEventReminders('m1', [other], NOW);
      expect(res).toEqual({ cancelled: ['ev-1'], rescheduled: [] });
      expect(ln.cancel).toHaveBeenCalledTimes(1);
      expect(ln.cancel).toHaveBeenCalledWith({ notifications: [{ id: pendingFor(event).id }] });
      expect(ln.schedule).not.toHaveBeenCalled();
    });

    it('moves a reminder when the event time changed', async () => {
      ln.getPending.mockResolvedValue({ notifications: [pendingFor(event, new Date(NOW + 2 * 3600_000).toISOString())] });
      ln.checkPermissions.mockResolvedValue({ display: 'granted' });
      const { r } = await load();
      const res = await r.reconcileEventReminders('m1', [event], NOW);
      expect(res).toEqual({ cancelled: [], rescheduled: ['ev-1'] });
      expect(ln.schedule.mock.calls[0][0].notifications[0].schedule.at).toEqual(new Date(NOW + 3 * 3600_000));
      expect(ln.requestPermissions).not.toHaveBeenCalled(); // reconciliation never prompts
    });

    it('cancels a reminder whose event moved into the past', async () => {
      const moved = { ...event, startDate: new Date(NOW + 10 * 60_000).toISOString() };
      ln.getPending.mockResolvedValue({ notifications: [pendingFor(event)] });
      const { r } = await load();
      expect(await r.reconcileEventReminders('m1', [moved], NOW)).toEqual({ cancelled: ['ev-1'], rescheduled: [] });
      expect(ln.schedule).not.toHaveBeenCalled();
    });

    it('an event whose old date passed but was moved to the future gets a new reminder', async () => {
      const oldPast = new Date(NOW - 2 * 86400_000).toISOString(); // was Monday, now gone
      const movedFuture = { ...event, startDate: new Date(NOW + 3 * 86400_000).toISOString() }; // moved to Friday
      ln.getPending.mockResolvedValue({ notifications: [pendingFor(event, oldPast)] });
      ln.checkPermissions.mockResolvedValue({ display: 'granted' });
      const { r } = await load();
      expect(await r.reconcileEventReminders('m1', [movedFuture], NOW)).toEqual({ cancelled: [], rescheduled: ['ev-1'] });
      expect(ln.cancel).toHaveBeenCalledWith({ notifications: [{ id: pendingFor(event).id }] });
      const scheduled = ln.schedule.mock.calls[0][0].notifications[0];
      expect(scheduled.schedule.at).toEqual(new Date(new Date(movedFuture.startDate).getTime() - 2 * 3600_000));
      expect(scheduled.extra.startDate).toBe(movedFuture.startDate);
      expect(ln.requestPermissions).not.toHaveBeenCalled();
    });

    it('cancels a reminder for an unchanged event that has already started', async () => {
      const startedEvent = { ...event, startDate: new Date(NOW - 5 * 60_000).toISOString() };
      ln.getPending.mockResolvedValue({ notifications: [pendingFor(startedEvent)] });
      const { r } = await load();
      expect(await r.reconcileEventReminders('m1', [startedEvent], NOW)).toEqual({ cancelled: ['ev-1'], rescheduled: [] });
    });

    it('cancels the previous member\'s reminders after an account switch, even with identical event lists', async () => {
      ln.getPending.mockResolvedValue({ notifications: [pendingFor(event, event.startDate, 'm1')] });
      const { r } = await load();
      expect(await r.reconcileEventReminders('m2', [event], NOW)).toEqual({ cancelled: ['ev-1'], rescheduled: [] });
      expect(r.reminderId('m1', 'ev-1')).not.toBe(r.reminderId('m2', 'ev-1')); // no collisions between accounts
    });

    it('cancels a reminder when the member unregisters (event no longer in their registrations)', async () => {
      ln.getPending.mockResolvedValue({ notifications: [pendingFor(event)] });
      const { r } = await load();
      expect(await r.reconcileEventReminders('m1', [], NOW)).toEqual({ cancelled: ['ev-1'], rescheduled: [] });
    });

    it('logout cancels every event reminder on the device (and nothing else)', async () => {
      ln.getPending.mockResolvedValue({ notifications: [pendingFor(event, event.startDate, 'm1'), pendingFor(other, other.startDate, 'm2'), { id: 99, extra: { kind: 'other' } }] });
      const { r } = await load();
      expect(await r.cancelAllEventReminders()).toBe(2);
      expect(ln.cancel).toHaveBeenCalledWith({ notifications: [{ id: pendingFor(event).id }, { id: pendingFor(other, other.startDate, 'm2').id }] });
    });
  });
});