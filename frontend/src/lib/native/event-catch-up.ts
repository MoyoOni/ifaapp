/**
 * Event catch-up: when a member opens the app, a notice about events they asked to be reminded about, whose reminder time
 * has passed and which haven't ended (NT-06, December 1, 2026). Once per member and event.
 *
 * It never claims the phone missed a notification: that can't be known. The plugin keeps a reminder in getPending() after it
 * fired AND after it was lost (a restart, a force-stop), so this uses its own record and never asks the plugin. Showing a
 * notice doesn't cancel the phone's reminder either: one that is still on its way may arrive as well, which beats losing it.
 *
 * Stored on this device only: member id, event id and times. No titles (they can reveal someone's practice).
 */
import { App } from '@capacitor/app';
import { isNativeApp } from './platform';

/** The fields of GET /events/user/:id/registrations this needs. It also returns cancelled and deleted events. */
export interface CatchUpRegistration {
  status: string;
  event: { id: string; title: string; slug: string; startDate: string; endDate?: string | null; status?: string; deletedAt?: string | null };
}

export interface CatchUp {
  eventId: string;
  title: string;
  slug: string;
  startDate: string;
}

interface Entry {
  ownerId: string;
  eventId: string;
  /** When the reminder was due (ms). */
  dueAt: number;
  /** The notice was shown (or the reminder itself was tapped). Kept so it can't be shown again. */
  shown: boolean;
}

const KEY = 'event-catch-up.v1';

function read(): Entry[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter((e): e is Entry => !!e && typeof e.ownerId === 'string' && typeof e.eventId === 'string' && Number.isFinite(e.dueAt));
  } catch {
    return [];
  }
}

/** False if it could not be stored. Callers must not show a notice they couldn't record as shown. */
function write(entries: Entry[]): boolean {
  try {
    if (entries.length) localStorage.setItem(KEY, JSON.stringify(entries));
    else localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

const is = (ownerId: string, eventId: string) => (e: Entry) => e.ownerId === ownerId && e.eventId === eventId;

/** A reminder was set. Setting it again never makes an already-shown notice show again. */
export function recordReminder(ownerId: string, eventId: string, dueAt: number): void {
  const all = read();
  const shown = all.find(is(ownerId, eventId))?.shown === true;
  write([...all.filter((e) => !is(ownerId, eventId)(e)), { ownerId, eventId, dueAt, shown }]);
}

/** The member turned the reminder off, or left the event. A shown mark stays, so "once" holds if they come back. */
export function forgetReminder(ownerId: string, eventId: string): void {
  write(read().filter((e) => !is(ownerId, eventId)(e) || e.shown));
}

/** The member opened the reminder itself: they have seen it, so no notice. */
export function markCatchUpShown(ownerId: string, eventId: string): void {
  write(read().map((e) => (is(ownerId, eventId)(e) ? { ...e, shown: true } : e)));
}

/** Sign-out: nothing about this member's events stays on the device. */
export function clearCatchUps(): void {
  write([]);
}

/**
 * Whether it is worth asking the server. Also drops everything belonging to another member: an account switch, including
 * one without a sign-out (an expired session), must never show or keep the previous member's events.
 */
export function hasCatchUpCandidates(ownerId: string, now = Date.now()): boolean {
  keepCatchUpsOnlyFor(ownerId);
  return read().some((e) => e.ownerId === ownerId && !e.shown && e.dueAt <= now);
}

/**
 * Account change: forget every other member's records. This member's stay, so signing in again keeps their notices.
 * False if another member's records are still stored (the write failed).
 */
export function keepCatchUpsOnlyFor(ownerId: string): boolean {
  const all = read();
  const own = all.filter((e) => e.ownerId === ownerId);
  return own.length === all.length || write(own);
}

/** With no end date, the start: once it has begun, nothing can establish that it hasn't ended. */
function endOf(e: CatchUpRegistration['event']): number {
  const end = e.endDate ? new Date(e.endDate).getTime() : NaN;
  return Number.isNaN(end) ? new Date(e.startDate).getTime() : end;
}

/**
 * The notices to show now, and (in the same synchronous step, so two checks can't both get one) the record that they were.
 * `registrations` must be this member's current registrations, fresh from the server: never a cached or failed list.
 */
export function takeCatchUps(ownerId: string, registrations: CatchUpRegistration[], leadMs: number, now = Date.now()): CatchUp[] {
  const due: CatchUp[] = [];
  const keep: Entry[] = [];
  for (const entry of read()) {
    if (entry.ownerId !== ownerId) continue;
    const reg = registrations.find((r) => r.event?.id === entry.eventId);
    const on = reg && (reg.status === 'REGISTERED' || reg.status === 'ATTENDED') && reg.event.status !== 'CANCELLED' && !reg.event.deletedAt;
    if (!on) {
      if (entry.shown) keep.push(entry); // left, cancelled or deleted: invalid, but still "already shown"
      continue;
    }
    const start = new Date(reg.event.startDate).getTime();
    const end = endOf(reg.event);
    if (Number.isNaN(start) || now >= end) continue; // ended
    // A moved event isn't due again until its new reminder time.
    if (entry.shown || Math.max(entry.dueAt, start - leadMs) > now) {
      keep.push(entry);
      continue;
    }
    due.push({ eventId: entry.eventId, title: reg.event.title, slug: reg.event.slug, startDate: reg.event.startDate });
    keep.push({ ...entry, shown: true });
  }
  return write(keep) ? due : [];
}

/** Runs `cb` each time the app comes back to the foreground. Returns the unsubscribe function. */
export function onAppResume(cb: () => void): () => void {
  if (!isNativeApp) return () => {};
  const sub = App.addListener('appStateChange', ({ isActive }) => isActive && cb());
  return () => void sub.then((s) => s.remove()).catch(() => {});
}
