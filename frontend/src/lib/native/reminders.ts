/**
 * Event reminders as local notifications (audit NT-06): no server, no
 * credentials — they fire even offline. Asked for only when the member taps
 * "Remind me" (same notification permission as push). Tapping a reminder
 * opens the event. Website: unsupported (the .ics download covers it).
 *
 * Privacy: the lock screen shows generic text only — an event title can reveal
 * someone's spiritual practice. The event lives in the reminder's internal
 * data (re-validated by links.ts on tap).
 * Timing: best effort, never exact. Aims for two hours before; Android delivers an
 * inexact alarm any time in the hour after it is due, possibly later or not at all
 * (battery managers, a phone that is off or restarts in that hour). The text must stay true
 * whenever it appears. Exact alarms (a permission the member grants in system
 * settings) are deliberately not used: see isExactNotification below.
 * Lifecycle: every reminder belongs to one member (id and data include the
 * owner). reconcileEventReminders(owner, registrations) cancels reminders that
 * aren't this member's, for events they left, or that have already started,
 * and moves ones whose time changed. Logout cancels them all.
 */
import { LocalNotifications } from '@capacitor/local-notifications';
import { isNativeApp } from './platform';
import { fromCapacitorState } from './permissions';
import { emitAppLink } from './links';
import type { CapabilityResult } from './types';
import { recordReminder, forgetReminder, markCatchUpShown, clearCatchUps } from './event-catch-up';

export interface ReminderEvent {
  id: string;
  title: string;
  slug: string;
  startDate: string;
}

export const REMINDER_TITLE = 'Event reminder';
export const REMINDER_BODY = 'Tap to check the time of an event you registered for.';

interface ReminderExtra {
  kind: 'event-reminder';
  ownerId: string;
  eventId: string;
  startDate: string;
  link: string;
}

/** Notification permission state for reminders, without prompting. */
export async function reminderPermission(): Promise<'granted' | 'prompt' | 'denied' | 'blocked' | 'unsupported'> {
  if (!isNativeApp) return 'unsupported';
  try {
    return fromCapacitorState((await LocalNotifications.checkPermissions()).display);
  } catch {
    return 'unsupported';
  }
}

/**
 * Aim to remind this long before the start (it may arrive later, never earlier). Two hours, because Android may take up to
 * an hour to deliver an inexact alarm (measured November 30, 2026): an hour's lead could arrive as the event starts.
 * It is not a guarantee, and it does not bring back a reminder lost to a restart.
 */
export const REMINDER_LEAD_MS = 2 * 60 * 60_000;

/** Stable positive 31-bit id per member + event (notification ids must be integers). */
export function reminderId(ownerId: string, eventId: string): number {
  const key = `${ownerId}::${eventId}`;
  let h = 7;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  return (Math.abs(h) % 2_000_000_000) + 1;
}

export async function scheduleEventReminder(ownerId: string, e: ReminderEvent, now = Date.now()): Promise<CapabilityResult<Date>> {
  if (!isNativeApp) return { status: 'unsupported' };
  if (!ownerId) return { status: 'error', message: 'no-member' };
  const at = new Date(new Date(e.startDate).getTime() - REMINDER_LEAD_MS);
  if (Number.isNaN(at.getTime()) || at.getTime() <= now) return { status: 'error', message: 'too-late' };
  try {
    let perm = fromCapacitorState((await LocalNotifications.checkPermissions()).display);
    if (perm === 'prompt') perm = fromCapacitorState((await LocalNotifications.requestPermissions()).display);
    if (perm === 'prompt') perm = 'denied';
    if (perm !== 'granted') return { status: perm === 'unsupported' ? 'unsupported' : perm };
    await LocalNotifications.schedule({
      notifications: [
        {
          id: reminderId(ownerId, e.id),
          // Same id per event: scheduling twice replaces, never duplicates.
          title: REMINDER_TITLE,
          body: REMINDER_BODY,
          schedule: { at, allowWhileIdle: true },
          // Android: the plugin's default (true) opens the system "Alarms & reminders"
          // screen when the member taps Remind me. The app does not hold that permission.
          isExactNotification: false,
          channelId: 'events',
          extra: { kind: 'event-reminder', ownerId, eventId: e.id, startDate: e.startDate, link: `/events/${e.slug}` } satisfies ReminderExtra,
        },
      ],
    });
    recordReminder(ownerId, e.id, at.getTime());
    return { status: 'ok', value: at };
  } catch (err) {
    return { status: 'error', message: String((err as Error)?.message ?? err) };
  }
}

export async function cancelEventReminder(ownerId: string, eventId: string): Promise<void> {
  if (!isNativeApp) return;
  forgetReminder(ownerId, eventId);
  await LocalNotifications.cancel({ notifications: [{ id: reminderId(ownerId, eventId) }] }).catch(() => {});
}

/** Logout / account change: no member's reminders survive on this device. */
export async function cancelAllEventReminders(): Promise<number> {
  if (!isNativeApp) return 0;
  clearCatchUps(); // first, and synchronously: sign-out must not depend on the plugin answering
  try {
    const ids = (await LocalNotifications.getPending()).notifications
      .filter((n) => (n.extra as Partial<ReminderExtra> | undefined)?.kind === 'event-reminder')
      .map((n) => ({ id: n.id }));
    if (ids.length) await LocalNotifications.cancel({ notifications: ids });
    return ids.length;
  } catch {
    return 0;
  }
}

/** Ids of reminders currently scheduled on this device. */
export async function scheduledReminderIds(): Promise<Set<number>> {
  if (!isNativeApp) return new Set();
  try {
    return new Set((await LocalNotifications.getPending()).notifications.map((n) => n.id));
  } catch {
    return new Set();
  }
}

/**
 * Bring scheduled reminders in line with the member's current registrations:
 * cancel reminders for events they left (or that disappeared), and reschedule
 * ones whose start time changed. Never prompts. Returns what changed.
 */
export async function reconcileEventReminders(ownerId: string, registered: ReminderEvent[], now = Date.now()): Promise<{ cancelled: string[]; rescheduled: string[] }> {
  const result = { cancelled: [] as string[], rescheduled: [] as string[] };
  if (!isNativeApp) return result;
  let pending: Array<{ id: number; extra?: unknown }>;
  try {
    pending = (await LocalNotifications.getPending()).notifications;
  } catch {
    return result;
  }
  const byId = new Map(registered.map((e) => [e.id, e]));
  for (const n of pending) {
    const extra = n.extra as Partial<ReminderExtra> | undefined;
    if (extra?.kind !== 'event-reminder' || !extra.eventId) continue;
    const current = byId.get(extra.eventId);
    // Decide from the CURRENT registration, not the stored date: an event whose
    // old date has passed but which was moved to the future still gets a reminder.
    if (!ownerId || extra.ownerId !== ownerId || !current) {
      // Another member's (account switch) or an event they left / that disappeared.
      // Not once it has started: Calendar's list leaves out events begun over six hours ago, so a long event can be
      // missing here while the member is still registered. The catch-up notice checks registrations itself.
      if (extra.ownerId && extra.startDate && new Date(extra.startDate).getTime() > now) forgetReminder(extra.ownerId, extra.eventId);
      await LocalNotifications.cancel({ notifications: [{ id: n.id }] }).catch(() => {});
      result.cancelled.push(extra.eventId);
      continue;
    }
    if (new Date(current.startDate).getTime() <= now) {
      // The event (at its current date) is already under way or over.
      await LocalNotifications.cancel({ notifications: [{ id: n.id }] }).catch(() => {});
      result.cancelled.push(current.id);
      continue;
    }
    if (current.startDate !== extra.startDate) {
      await LocalNotifications.cancel({ notifications: [{ id: n.id }] }).catch(() => {});
      if ((await reminderPermission()) !== 'granted') {
        result.cancelled.push(current.id); // never prompt from a background reconcile
        continue;
      }
      const r = await scheduleEventReminder(ownerId, current, now);
      if (r.status === 'ok') result.rescheduled.push(current.id);
      else result.cancelled.push(current.id); // e.g. the new date is closer than the reminder's lead
    }
  }
  return result;
}

/** Call once at startup: tapping a reminder opens its event. */
export function initReminderTaps(): void {
  if (!isNativeApp) return;
  LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => {
    const extra = notification.extra as Partial<ReminderExtra> | undefined;
    if (extra?.ownerId && extra.eventId) markCatchUpShown(extra.ownerId, extra.eventId);
    const link = extra?.link;
    if (link) emitAppLink(link);
  }).catch(() => {});
}
