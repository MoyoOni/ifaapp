import { describe, it, expect, vi, beforeEach } from 'vitest';
import { parseAppLink, emitAppLink, onAppLink, __resetLinksForTests } from './links';
import { fromCapacitorState } from './permissions';
import { buildIcs, icsDate } from './calendar';
import { assertWidgetSafe, publishWidgetSnapshot } from './widgets';
import { shareContent } from './share';
import { files, biometrics } from './unsupported-capabilities';

describe('deep links (NF-07)', () => {
  beforeEach(() => __resetLinksForTests());

  it.each([
    ['iluase://forum/abc-123', '/forum/abc-123'],
    ['iluase:///forum/abc-123', '/forum/abc-123'],
    ['https://iluase.com/events/odun-ifa-2026', '/events/odun-ifa-2026'],
    ['https://www.iluase.com/temples/ile-orunmila?tab=events', '/temples/ile-orunmila?tab=events'],
    ['/marketplace/prod-1', '/marketplace/prod-1'],
    ['iluase://app/calendar', '/app/calendar'],
    ['iluase://yoruba-word/w-12', '/yoruba-word/w-12'],
  ])('opens %s at %s', (raw, path) => {
    expect(parseAppLink(raw)).toEqual({ path, fallback: false });
  });

  it.each([
    'iluase://messages/user-9', // 1:1 messaging is paused
    'https://iluase.com/booking/baba-1', // consultations are paused
    'iluase://client/consultations',
    'https://evil.example.com/forum/1', // other hosts never open in the app
    'javascript:alert(1)',
    'iluase://admin/users', // not a link destination
    '',
    'not a url',
  ])('never opens %s — falls back to Home', (raw) => {
    expect(parseAppLink(raw)).toEqual({ path: '/', fallback: true });
  });

  it('holds a cold-start link until the router subscribes, then delivers it once', () => {
    emitAppLink('iluase://forum/t1');
    const seen: string[] = [];
    onAppLink((l) => seen.push(l.path));
    expect(seen).toEqual(['/forum/t1']);
    emitAppLink('iluase://events/e1');
    expect(seen).toEqual(['/forum/t1', '/events/e1']);
  });
});

describe('permissions model (NF-04)', () => {
  it('normalises Capacitor states', () => {
    expect(fromCapacitorState('granted')).toBe('granted');
    expect(fromCapacitorState('limited')).toBe('granted');
    expect(fromCapacitorState('prompt')).toBe('prompt');
    expect(fromCapacitorState('prompt-with-rationale')).toBe('prompt');
    expect(fromCapacitorState('denied')).toBe('blocked');
    expect(fromCapacitorState(undefined)).toBe('unsupported');
  });
});

describe('calendar .ics (website fallback for DS-02)', () => {
  it('builds a valid single-event calendar with escaped text', () => {
    const ics = buildIcs({
      title: 'Ọdún Ifá; opening, day 1',
      start: new Date(Date.UTC(2026, 10, 29, 10, 0, 0)),
      location: 'Ilé Ọ̀rúnmìlà, Lagos',
    }, 'fixed-uid');
    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('DTSTART:20261129T100000Z');
    expect(ics).toContain('DTEND:20261129T110000Z'); // defaults to one hour
    expect(ics).toContain('SUMMARY:Ọdún Ifá\\; opening\\, day 1');
    expect(ics).toContain('UID:fixed-uid');
    expect(ics.endsWith('END:VCALENDAR')).toBe(true);
    expect(icsDate(new Date(Date.UTC(2026, 0, 2, 3, 4, 5)))).toBe('20260102T030405Z');
  });
});

describe('widget snapshot safety (WG-01 rule)', () => {
  it('accepts public, non-sensitive data', () => {
    expect(() => assertWidgetSafe({
      dailyWord: { word: 'Àṣẹ', meaning: 'power; so be it', link: '/yoruba-word/w1' },
      communityActivityCount: 3,
      updatedAt: '2026-11-24T10:00:00Z',
    })).not.toThrow();
  });

  it('rejects anything that could carry a credential or private data', () => {
    expect(() => assertWidgetSafe({ updatedAt: 'x', ...({ accessToken: 'eyJ' } as object) } as never)).toThrow(/accessToken/);
    expect(() => assertWidgetSafe({ updatedAt: 'x', nextEvent: { title: 't', startsAt: 's', link: 'l', ...({ sessionId: '1' } as object) } } as never)).toThrow(/sessionId/);
  });

  it('does not pretend to publish before the native bridge exists', async () => {
    await expect(publishWidgetSnapshot({ updatedAt: 'x' })).resolves.toEqual({ status: 'unsupported' });
  });
});

describe('share sheet fallback', () => {
  it('uses the system share sheet when available, copies the link otherwise', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { share });
    await expect(shareContent({ title: 'T', url: 'https://iluase.com/forum/1' })).resolves.toEqual({ status: 'ok', value: 'shared' });

    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await expect(shareContent({ title: 'T', url: 'https://iluase.com/forum/1' })).resolves.toEqual({ status: 'ok', value: 'copied' });
    expect(writeText).toHaveBeenCalledWith('https://iluase.com/forum/1');

    vi.stubGlobal('navigator', { share: vi.fn().mockRejectedValue(Object.assign(new Error('x'), { name: 'AbortError' })) });
    await expect(shareContent({ title: 'T', url: 'u' })).resolves.toEqual({ status: 'cancelled' });
    vi.unstubAllGlobals();
  });
});

describe('capabilities not built yet say so', () => {
  it('returns unsupported instead of pretending', async () => {
    await expect(files.saveToDevice()).resolves.toEqual({ status: 'unsupported' });
    await expect(biometrics.isAvailable()).resolves.toBe(false);
  });
});
