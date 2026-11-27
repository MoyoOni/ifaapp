/**
 * Add an event to the member's calendar (audit DS-02).
 * Website: downloads an .ics file (every calendar app opens it).
 * Native: a write-only system "add event" sheet is planned (DS-02); until then
 * 'unsupported', and callers can offer the .ics link instead.
 */
import { isNativeApp } from './platform';
import type { CapabilityResult } from './types';

export interface CalendarEvent {
  title: string;
  start: Date;
  end?: Date;
  location?: string;
  description?: string;
  url?: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** UTC timestamp in iCalendar basic format, e.g. 20261129T100000Z. */
export function icsDate(d: Date): string {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');

/** RFC 5545 VCALENDAR text for one event. */
export function buildIcs(e: CalendarEvent, uid = `${icsDate(e.start)}-${Math.abs(hash(e.title))}@iluase.com`): string {
  const end = e.end ?? new Date(e.start.getTime() + 60 * 60 * 1000);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Ilu Ase//Events//EN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(e.start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${esc(e.title)}`,
    e.location ? `LOCATION:${esc(e.location)}` : '',
    e.description ? `DESCRIPTION:${esc(e.description)}` : '',
    e.url ? `URL:${e.url}` : '',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean);
  return lines.join('\r\n');
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

export async function addToCalendar(e: CalendarEvent): Promise<CapabilityResult<'downloaded'>> {
  if (isNativeApp) return { status: 'unsupported' };
  try {
    const blob = new Blob([buildIcs(e)], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${e.title.replace(/[^\w\s-]/g, '').trim().slice(0, 60) || 'event'}.ics`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return { status: 'ok', value: 'downloaded' };
  } catch (err) {
    return { status: 'error', message: String(err) };
  }
}
