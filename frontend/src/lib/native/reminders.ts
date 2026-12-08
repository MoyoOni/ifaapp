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
 * Account change: a session can end without a sign-out (it expires), and another member can then sign in on the same
 * phone. keepOnlyRemindersOf(member) runs at every sign-in and app start, and the app shows no signed-in screen until it
 * has confirmed that none of another member's reminders is left (use-auth.tsx): a plugin error or a slow plugin keeps the
 * member on a "getting ready" screen with Try again, never lets them in. A tap is checked against the signed-in member
 * again before its event opens.
 * Android's cancel() stops the alarm but leaves an already-shown reminder in the tray, so the tray is cleared separately.
 */
import { LocalNotifications } from '@capacitor/local-notifications';
import { isNativeApp } from './platform';
import { fromCapacitorState } from './permissions';
import { emitAppLink } from './links';
import type { CapabilityResult } from './types';
import { recordReminder, forgetReminder, markCatchUpShown, clearCatchUps, keepCatchUpsOnlyFor } from './event-catch-up';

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

/**
 * After this long without a confirmed keepOnlyRemindersOf, the app says it is still getting ready and offers Try again
 * (use-auth.tsx). It never lets the member in on a timeout.
 */
export const REMINDER_CLEANUP_SLOW_MS = 3000;

type Stored = { id: number; extra?: unknown };
type Shown = { id: number; title?: string; body?: string; extra?: unknown };
const reminderExtra = (n: Stored) => {
  const extra = n.extra as Partial<ReminderExtra> | undefined;
  return extra?.kind === 'event-reminder' ? extra : null;
};

/** Event reminders the plugin still holds: scheduled, already shown, or lost. Throws if the plugin can't answer. */
async function storedReminders(): Promise<Array<{ id: number; ownerId?: string }>> {
  return (await LocalNotifications.getPending()).notifications.flatMap((n) => {
    const extra = reminderExtra(n);
    return extra ? [{ id: n.id, ownerId: extra.ownerId }] : [];
  });
}

/**
 * Reminders in the notification tray (shown, not yet tapped), except `keepOwner`'s. iOS hands back a shown notification's
 * data, so its owner is read directly. Android doesn't: there, `ids` and `keep` come from the plugin's own records, and
 * anything else with the reminder's text counts as someone else's.
 */
function remindersInTray<T extends Shown>(tray: T[], ids: Set<number>, keepOwner?: string, keep: Set<number> = new Set()): T[] {
  return tray.filter((n) => {
    const extra = reminderExtra(n);
    const isReminder = !!extra || ids.has(n.id) || (n.title === REMINDER_TITLE && n.body === REMINDER_BODY);
    const theirs = keep.has(n.id) || (!!keepOwner && extra?.ownerId === keepOwner);
    return isReminder && !theirs;
  });
}

/** Logout: no member's reminders survive on this device, scheduled or in the tray. Best effort; never rejects. */
export async function cancelAllEventReminders(): Promise<number> {
  if (!isNativeApp) return 0;
  clearCatchUps(); // first, and synchronously: sign-out must not depend on the plugin answering
  const ids = await storedReminders().then((r) => r.map((n) => n.id)).catch(() => [] as number[]);
  try {
    const shown = remindersInTray((await LocalNotifications.getDeliveredNotifications()).notifications, new Set(ids));
    if (shown.length) await LocalNotifications.removeDeliveredNotifications({ notifications: shown });
  } catch {
    // the next sign-in checks again (keepOnlyRemindersOf), and a tap is checked against the signed-in member
  }
  try {
    if (ids.length) await LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) });
    return ids.length;
  } catch {
    return 0;
  }
}

/** What another member still has on this device: reminder records and reminders in the tray. Throws if it can't tell. */
async function othersLeft(ownerId: string) {
  const stored = await storedReminders();
  const tray = (await LocalNotifications.getDeliveredNotifications()).notifications;
  const own = new Set(stored.filter((r) => r.ownerId === ownerId).map((r) => r.id));
  const records = stored.filter((r) => r.ownerId !== ownerId).map((r) => r.id);
  return { records, shown: remindersInTray(tray, new Set(records), ownerId, own) };
}

/**
 * Sign-in or app start as `ownerId`: every other member's reminders go (scheduled, in the tray, and their catch-up
 * records); this member's stay. Covers a sign-in after an expired session, which never went through logout.
 * True only once the plugin has confirmed, by reading back, that none of them is left. A plugin error is false, never
 * "nothing to remove". Never rejects.
 */
export async function keepOnlyRemindersOf(ownerId: string): Promise<boolean> {
  if (!isNativeApp) return true;
  if (!ownerId) return false;
  try {
    const catchUpsGone = keepCatchUpsOnlyFor(ownerId);
    // Twice at most: a reminder can arrive between the tray read and cancel(), and Android's cancel() keeps the record
    // of one that is showing. The second pass takes it out of the tray and then deletes its record.
    for (let pass = 0; ; pass++) {
      const left = await othersLeft(ownerId);
      if (!left.records.length && !left.shown.length) return catchUpsGone;
      if (pass === 2) return false;
      // Tray first: Android's cancel() deletes the record only of a reminder that isn't showing.
      if (left.shown.length) await LocalNotifications.removeDeliveredNotifications({ notifications: left.shown });
      if (left.records.length) await LocalNotifications.cancel({ notifications: left.records.map((id) => ({ id })) });
    }
  } catch {
    return false;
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

/**
 * Call once at startup: tapping a reminder opens its event, but only for the member it belongs to. Anyone else (another
 * member, or nobody signed in) gets the app as it is: opening the event would show which event someone registered for.
 */
export function initReminderTaps(signedInMember: () => string | null | undefined): void {
  if (!isNativeApp) return;
  LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => {
    const extra = reminderExtra(notification);
    if (extra) {
      if (!extra.ownerId || extra.ownerId !== signedInMember()) return;
      if (extra.eventId) markCatchUpShown(extra.ownerId, extra.eventId);
    }
    const link = (notification.extra as { link?: string } | undefined)?.link;
    if (link) emitAppLink(link);
  }).catch(() => {});
}
