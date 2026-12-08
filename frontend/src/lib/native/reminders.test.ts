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
  getDeliveredNotifications: vi.fn().mockResolvedValue({ notifications: [] }),
  removeDeliveredNotifications: vi.fn().mockResolvedValue(undefined),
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
const r0 = { REMINDER_TITLE: 'Event reminder', REMINDER_BODY: 'Tap to check the time of an event you registered for.' };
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

  describe('tapping a reminder', () => {
    const reminder = (ownerId?: string) => ({ notification: { id: 7, extra: { kind: 'event-reminder', ...(ownerId ? { ownerId } : {}), eventId: 'ev-1', link: '/events/odun-ifa' } } });
    const tap = async (signedIn: string | null, n: unknown) => {
      const { r, links } = await load();
      r.initReminderTaps(() => signedIn);
      const seen: string[] = [];
      links.onAppLink((l) => seen.push(l.path));
      ln.addListener.mock.calls.find(([e]) => e === 'localNotificationActionPerformed')![1](n);
      return seen;
    };
    beforeEach(() => localStorage.clear());

    it('opens its event for the member it belongs to', async () => {
      expect(await tap('m1', reminder('m1'))).toEqual(['/events/odun-ifa']);
    });
    it('does not open it while another member is signed in (it would show which event the first registered for)', async () => {
      localStorage.setItem('event-catch-up.v1', JSON.stringify([{ ownerId: 'm1', eventId: 'ev-1', dueAt: 1, shown: false }]));
      expect(await tap('m2', reminder('m1'))).toEqual([]);
      expect(JSON.parse(localStorage.getItem('event-catch-up.v1')!)[0].shown).toBe(false); // not marked seen by someone else's tap
    });
    it('does not open it when nobody is signed in', async () => {
      expect(await tap(null, reminder('m1'))).toEqual([]);
    });
    it('does not open a reminder with no owner', async () => {
      expect(await tap('m1', reminder())).toEqual([]);
    });
    it('other notifications with a link still open', async () => {
      expect(await tap(null, { notification: { extra: { link: '/forum' } } })).toEqual(['/forum']);
    });
  });

  describe('account change: only the signed-in member\'s reminders stay (keepOnlyRemindersOf)', () => {
    const KEY = 'event-catch-up.v1';
    type Held = { id: number; extra: Record<string, unknown> };
    type InTray = { id: number; tag: string; title: string; body: string; extra?: Record<string, unknown> };
    const held = (id: number, ownerId: string | undefined, eventId = 'ev-1'): Held => ({ id, extra: { kind: 'event-reminder', ownerId, eventId, startDate: event.startDate, link: '/events/odun-ifa' } });
    const inTray = (id: number, text = true): InTray => ({ id, tag: 'x', title: text ? 'Event reminder' : 'Forum reply', body: text ? 'Tap to check the time of an event you registered for.' : 'Someone answered' });
    /**
     * The plugin as Android 8.3.1 behaves (LocalNotificationManager.cancel): cancel() deletes the record of a reminder
     * that isn't showing and keeps the record of one that is. removeDeliveredNotifications takes it out of the tray.
     */
    const device = (pending: Held[], tray: InTray[]) => {
      const d = { pending: [...pending], tray: [...tray] };
      ln.getPending.mockImplementation(async () => ({ notifications: [...d.pending] }));
      ln.getDeliveredNotifications.mockImplementation(async () => ({ notifications: [...d.tray] }));
      ln.removeDeliveredNotifications.mockImplementation(async ({ notifications }: { notifications: InTray[] }) => {
        d.tray = d.tray.filter((n) => !notifications.some((x) => x.id === n.id));
      });
      ln.cancel.mockImplementation(async ({ notifications }: { notifications: Array<{ id: number }> }) => {
        d.pending = d.pending.filter((n) => !notifications.some((x) => x.id === n.id) || d.tray.some((t) => t.id === n.id));
      });
      return d;
    };
    beforeEach(() => {
      localStorage.clear();
      ln.getPending.mockReset();
      ln.getDeliveredNotifications.mockReset().mockResolvedValue({ notifications: [] });
      ln.removeDeliveredNotifications.mockReset().mockResolvedValue(undefined);
      ln.cancel.mockReset().mockResolvedValue(undefined);
    });

    it('cancels another member\'s reminders, keeps this member\'s, and confirms it by reading back', async () => {
      const d = device([held(1, 'm1'), held(2, 'm2'), held(3, 'm1', 'ev-2'), held(4, undefined), { id: 9, extra: { kind: 'other' } }], []);
      const { r } = await load();
      await expect(r.keepOnlyRemindersOf('m2')).resolves.toBe(true);
      expect(ln.cancel).toHaveBeenCalledTimes(1);
      expect(ln.cancel).toHaveBeenCalledWith({ notifications: [{ id: 1 }, { id: 3 }, { id: 4 }] }); // one with no owner isn't this member's
      expect(d.pending.map((n) => n.id)).toEqual([2, 9]);
      expect(ln.getPending).toHaveBeenCalledTimes(2);
    });
    it('the same member signing in again keeps everything', async () => {
      const d = device([held(1, 'm1'), held(3, 'm1', 'ev-2')], [inTray(1)]);
      localStorage.setItem(KEY, JSON.stringify([{ ownerId: 'm1', eventId: 'ev-1', dueAt: 1, shown: false }]));
      const { r } = await load();
      await expect(r.keepOnlyRemindersOf('m1')).resolves.toBe(true);
      expect(ln.cancel).not.toHaveBeenCalled();
      expect(ln.removeDeliveredNotifications).not.toHaveBeenCalled();
      expect(d.tray).toEqual([inTray(1)]);
      expect(JSON.parse(localStorage.getItem(KEY)!)).toHaveLength(1);
    });
    it('takes another member\'s shown reminder out of the tray first (Android keeps the record of one still showing)', async () => {
      const d = device([held(1, 'm1'), held(2, 'm2')], [inTray(1), inTray(2), inTray(5, false)]);
      const { r } = await load();
      await expect(r.keepOnlyRemindersOf('m2')).resolves.toBe(true);
      expect(ln.removeDeliveredNotifications).toHaveBeenCalledWith({ notifications: [inTray(1)] });
      expect(ln.removeDeliveredNotifications.mock.invocationCallOrder[0]).toBeLessThan(ln.cancel.mock.invocationCallOrder[0]);
      expect(d.tray).toEqual([inTray(2), inTray(5, false)]);
      expect(d.pending.map((n) => n.id)).toEqual([2]);
    });
    it('a reminder in the tray that the plugin no longer knows is removed by its text', async () => {
      const d = device([held(2, 'm2')], [inTray(8), inTray(2)]);
      const { r } = await load();
      await expect(r.keepOnlyRemindersOf('m2')).resolves.toBe(true);
      expect(ln.removeDeliveredNotifications).toHaveBeenCalledWith({ notifications: [inTray(8)] });
      expect(d.tray).toEqual([inTray(2)]);
    });
    it('iOS: a shown notification carries its owner, so this member\'s stays and another\'s goes, whatever the text', async () => {
      const mine = { ...inTray(11), extra: { kind: 'event-reminder', ownerId: 'm2', eventId: 'ev-1' } };
      const theirs = { ...inTray(12), title: 'changed', body: 'changed', extra: { kind: 'event-reminder', ownerId: 'm1', eventId: 'ev-1' } };
      const forum = { ...inTray(13, false), extra: { kind: 'forum' } };
      device([], [mine, theirs, forum]); // iOS lists only reminders not yet shown
      const { r } = await load();
      await expect(r.keepOnlyRemindersOf('m2')).resolves.toBe(true);
      expect(ln.removeDeliveredNotifications).toHaveBeenCalledWith({ notifications: [theirs] });
    });
    it('a reminder that arrives during the cleanup is caught by the second pass', async () => {
      const d = device([held(1, 'm1')], []);
      ln.cancel.mockImplementationOnce(async () => {
        d.tray.push(inTray(1)); // shown just before cancel(): Android keeps its record
      });
      const { r } = await load();
      await expect(r.keepOnlyRemindersOf('m2')).resolves.toBe(true);
      expect(d.tray).toEqual([]);
      expect(d.pending).toEqual([]);
      expect(ln.cancel).toHaveBeenCalledTimes(2);
    });
    it('false if another member\'s reminder is still there after two passes', async () => {
      device([held(1, 'm1')], []);
      ln.cancel.mockResolvedValue(undefined); // resolves, but nothing goes
      const { r } = await load();
      await expect(r.keepOnlyRemindersOf('m2')).resolves.toBe(false);
      expect(ln.cancel).toHaveBeenCalledTimes(2);
    });
    it('false if another member\'s reminder stays in the tray', async () => {
      device([], [inTray(8)]);
      ln.removeDeliveredNotifications.mockResolvedValue(undefined);
      const { r } = await load();
      await expect(r.keepOnlyRemindersOf('m2')).resolves.toBe(false);
    });
    it('a plugin error is never "nothing to remove": false when the plugin cannot list reminders, and nothing is touched', async () => {
      device([held(1, 'm1')], [inTray(1)]);
      ln.getPending.mockRejectedValue(new Error('no'));
      const { r } = await load();
      await expect(r.keepOnlyRemindersOf('m2')).resolves.toBe(false);
      expect(ln.cancel).not.toHaveBeenCalled();
      expect(ln.removeDeliveredNotifications).not.toHaveBeenCalled();
    });
    it('false when the tray cannot be read', async () => {
      device([held(1, 'm1')], []);
      ln.getDeliveredNotifications.mockRejectedValue(new Error('no'));
      const { r } = await load();
      await expect(r.keepOnlyRemindersOf('m2')).resolves.toBe(false);
    });
    it('false when taking a reminder out of the tray fails: the error ends the attempt, it is not retried as if nothing happened', async () => {
      device([held(1, 'm1')], [inTray(1)]);
      ln.removeDeliveredNotifications.mockRejectedValue(new Error('no'));
      const { r } = await load();
      await expect(r.keepOnlyRemindersOf('m2')).resolves.toBe(false);
      expect(ln.removeDeliveredNotifications).toHaveBeenCalledTimes(1);
      expect(ln.getPending).toHaveBeenCalledTimes(1);
    });
    it('false when cancelling fails: the error ends the attempt', async () => {
      device([held(1, 'm1')], []);
      ln.cancel.mockRejectedValue(new Error('no'));
      const { r } = await load();
      await expect(r.keepOnlyRemindersOf('m2')).resolves.toBe(false);
      expect(ln.cancel).toHaveBeenCalledTimes(1);
      expect(ln.getPending).toHaveBeenCalledTimes(1);
    });
    it('forgets another member\'s catch-up records, keeps this member\'s', async () => {
      device([], []);
      localStorage.setItem(KEY, JSON.stringify([{ ownerId: 'm1', eventId: 'ev-1', dueAt: 1, shown: false }, { ownerId: 'm2', eventId: 'ev-9', dueAt: 1, shown: false }]));
      const { r } = await load();
      await expect(r.keepOnlyRemindersOf('m2')).resolves.toBe(true);
      expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual([{ ownerId: 'm2', eventId: 'ev-9', dueAt: 1, shown: false }]);
    });
    it('false if another member\'s catch-up records could not be removed', async () => {
      device([], []);
      localStorage.setItem(KEY, JSON.stringify([{ ownerId: 'm1', eventId: 'ev-1', dueAt: 1, shown: false }]));
      const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
      const removeItem = vi.spyOn(localStorage, 'removeItem').mockImplementation(() => { throw new Error('full'); });
      try {
        const { r } = await load();
        await expect(r.keepOnlyRemindersOf('m2')).resolves.toBe(false);
      } finally {
        setItem.mockRestore();
        removeItem.mockRestore();
      }
    });
    it('never rejects, even when every plugin call fails', async () => {
      ln.getPending.mockRejectedValue(new Error('no'));
      ln.getDeliveredNotifications.mockRejectedValue(new Error('no'));
      const { r } = await load();
      await expect(r.keepOnlyRemindersOf('m2')).resolves.toBe(false);
    });
    it('the website has nothing to check; without a member it is not confirmed', async () => {
      device([held(1, 'm1')], []);
      const web = await load(false);
      await expect(web.r.keepOnlyRemindersOf('m2')).resolves.toBe(true);
      const app = await load();
      await expect(app.r.keepOnlyRemindersOf('')).resolves.toBe(false);
      expect(ln.getPending).not.toHaveBeenCalled();
      expect(ln.cancel).not.toHaveBeenCalled();
    });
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

    it('logout also takes shown reminders out of the tray, and leaves other notifications there', async () => {
      const shown = { id: pendingFor(event).id, title: r0.REMINDER_TITLE, body: r0.REMINDER_BODY };
      const unknownReminder = { id: 4242, title: r0.REMINDER_TITLE, body: r0.REMINDER_BODY };
      const forum = { id: 77, title: 'Forum reply', body: 'Someone answered' };
      const iosShown = { id: 4343, title: 'x', body: 'y', extra: { kind: 'event-reminder', ownerId: 'm1', eventId: 'ev-9' } };
      ln.getPending.mockResolvedValue({ notifications: [pendingFor(event)] });
      ln.getDeliveredNotifications.mockResolvedValue({ notifications: [shown, forum, unknownReminder, iosShown] });
      const { r } = await load();
      await r.cancelAllEventReminders();
      expect(ln.removeDeliveredNotifications).toHaveBeenCalledWith({ notifications: [shown, unknownReminder, iosShown] });
    });
  });

  describe('keeps the catch-up record in step (event-catch-up.ts)', () => {
    const KEY = 'event-catch-up.v1';
    const rec = () => JSON.parse(localStorage.getItem(KEY) ?? '[]') as Array<{ ownerId: string; eventId: string; dueAt: number; shown: boolean }>;
    const pend = (startDate: string, ownerId = 'm1') => ({ id: 7, extra: { kind: 'event-reminder', ownerId, eventId: 'ev-1', startDate, link: '/events/odun-ifa' } });
    beforeEach(() => {
      localStorage.clear();
      ln.checkPermissions.mockResolvedValue({ display: 'granted' });
    });

    it('setting a reminder records when it is due, two hours before', async () => {
      const { r } = await load();
      await r.scheduleEventReminder('m1', event, NOW);
      expect(rec()).toEqual([{ ownerId: 'm1', eventId: 'ev-1', dueAt: NOW + 3 * 3600_000, shown: false }]);
    });
    it('a reminder that could not be set records nothing', async () => {
      const { r } = await load();
      ln.schedule.mockRejectedValueOnce(new Error('no'));
      await r.scheduleEventReminder('m1', event, NOW);
      ln.checkPermissions.mockResolvedValue({ display: 'denied' });
      await r.scheduleEventReminder('m1', event, NOW);
      expect(rec()).toEqual([]);
    });
    it('turning it off forgets it', async () => {
      const { r } = await load();
      await r.scheduleEventReminder('m1', event, NOW);
      await r.cancelEventReminder('m1', 'ev-1');
      expect(rec()).toEqual([]);
    });
    it('sign-out clears it even if the plugin never answers', async () => {
      const { r } = await load();
      await r.scheduleEventReminder('m1', event, NOW);
      ln.getPending.mockReturnValue(new Promise(() => {}));
      void r.cancelAllEventReminders();
      expect(rec()).toEqual([]);
    });
    it('opening the reminder itself marks it as seen', async () => {
      const { r } = await load();
      await r.scheduleEventReminder('m1', event, NOW);
      r.initReminderTaps(() => 'm1');
      ln.addListener.mock.calls.find(([e]) => e === 'localNotificationActionPerformed')![1]({ notification: pend(event.startDate) });
      expect(rec()[0].shown).toBe(true);
    });
    it('leaving an upcoming event forgets it', async () => {
      const { r } = await load();
      await r.scheduleEventReminder('m1', event, NOW);
      ln.getPending.mockResolvedValue({ notifications: [pend(event.startDate)] });
      await r.reconcileEventReminders('m1', [], NOW);
      expect(rec()).toEqual([]);
    });
    it('a long event Calendar no longer lists (begun over six hours ago) is kept', async () => {
      const { r } = await load();
      await r.scheduleEventReminder('m1', event, NOW);
      ln.getPending.mockResolvedValue({ notifications: [pend(event.startDate)] });
      await r.reconcileEventReminders('m1', [], NOW + 12 * 3600_000);
      expect(rec()).toHaveLength(1);
    });
    it('a moved event records its new time', async () => {
      const { r } = await load();
      await r.scheduleEventReminder('m1', event, NOW);
      ln.getPending.mockResolvedValue({ notifications: [pend(event.startDate)] });
      await r.reconcileEventReminders('m1', [{ ...event, startDate: new Date(NOW + 9 * 3600_000).toISOString() }], NOW);
      expect(rec().map((e) => e.dueAt)).toEqual([NOW + 7 * 3600_000]);
    });
    it('the website records nothing', async () => {
      const { r } = await load(false);
      await r.scheduleEventReminder('m1', event, NOW);
      expect(rec()).toEqual([]);
    });
  });
});
