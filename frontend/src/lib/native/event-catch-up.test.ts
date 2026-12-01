import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { recordReminder, forgetReminder, markCatchUpShown, clearCatchUps, hasCatchUpCandidates, takeCatchUps, type CatchUpRegistration } from './event-catch-up';

const LEAD = 2 * 3600_000;
const NOW = Date.UTC(2026, 11, 1, 12, 0, 0);
const H = 3600_000;
const iso = (ms: number) => new Date(ms).toISOString();
const reg = (over: Partial<CatchUpRegistration['event']> = {}, status = 'REGISTERED'): CatchUpRegistration => ({
  status,
  event: { id: 'ev-1', title: 'Ọdún Ifá', slug: 'odun-ifa', startDate: iso(NOW + H), endDate: iso(NOW + 3 * H), status: 'UPCOMING', deletedAt: null, ...over },
});
const take = (regs: CatchUpRegistration[], now = NOW, owner = 'm1') => takeCatchUps(owner, regs, LEAD, now).map((c) => c.eventId);
const stored = () => localStorage.getItem('event-catch-up.v1');

describe('event catch-up record (NT-06)', () => {
  beforeEach(() => {
    localStorage.clear();
    recordReminder('m1', 'ev-1', NOW - H);
  });

  it('shows an event whose reminder time has passed and that has not ended', () => {
    expect(hasCatchUpCandidates('m1', NOW)).toBe(true);
    expect(takeCatchUps('m1', [reg()], LEAD, NOW)).toEqual([{ eventId: 'ev-1', title: 'Ọdún Ifá', slug: 'odun-ifa', startDate: iso(NOW + H) }]);
  });

  it('an event under way still counts; the moment it ends it does not', () => {
    expect(take([reg({ startDate: iso(NOW - H), endDate: iso(NOW + 1) })])).toEqual(['ev-1']);
    recordReminder('m1', 'ev-2', NOW - H);
    expect(take([reg({ id: 'ev-2', startDate: iso(NOW - H), endDate: iso(NOW) })])).toEqual([]);
  });

  it('with no end date, only before the start (nothing proves it has not ended)', () => {
    expect(take([reg({ startDate: iso(NOW), endDate: null })])).toEqual([]);
    recordReminder('m1', 'ev-1', NOW - H);
    expect(take([reg({ startDate: iso(NOW + 1), endDate: null })])).toEqual(['ev-1']);
  });

  it('nothing before the reminder was due', () => {
    localStorage.clear();
    recordReminder('m1', 'ev-1', NOW + 1);
    expect(hasCatchUpCandidates('m1', NOW)).toBe(false);
    expect(take([reg()])).toEqual([]);
    expect(take([reg()], NOW + 1)).toEqual(['ev-1']);
  });

  it('an event moved later waits for its new reminder time', () => {
    const moved = reg({ startDate: iso(NOW + 5 * H), endDate: iso(NOW + 6 * H) });
    expect(take([moved])).toEqual([]);
    expect(take([moved], NOW + 3 * H)).toEqual(['ev-1']);
  });

  it('only events the member asked to be reminded about', () => {
    expect(take([reg({ id: 'other' })])).toEqual([]);
  });

  describe('once per member and event', () => {
    it('never twice, across checks and app restarts', () => {
      expect(take([reg()])).toEqual(['ev-1']);
      expect(take([reg()])).toEqual([]);
      expect(hasCatchUpCandidates('m1', NOW)).toBe(false);
    });
    it('not again after setting the same reminder again', () => {
      take([reg()]);
      recordReminder('m1', 'ev-1', NOW - 1);
      expect(take([reg()])).toEqual([]);
    });
    it('not again after the event was moved', () => {
      take([reg()]);
      expect(take([reg({ startDate: iso(NOW + 5 * H), endDate: iso(NOW + 6 * H) })], NOW + 4 * H)).toEqual([]);
    });
    it('not again after leaving and registering again', () => {
      take([reg()]);
      take([]);
      forgetReminder('m1', 'ev-1');
      recordReminder('m1', 'ev-1', NOW - 1);
      expect(take([reg()])).toEqual([]);
    });
    it('not when the member opened the reminder itself', () => {
      markCatchUpShown('m1', 'ev-1');
      expect(take([reg()])).toEqual([]);
    });
    it('a duplicate registration row shows one notice', () => {
      expect(take([reg(), reg()])).toEqual(['ev-1']);
    });
    it('one event shown does not silence another', () => {
      recordReminder('m1', 'ev-2', NOW - H);
      expect(take([reg()])).toEqual(['ev-1']);
      recordReminder('m1', 'ev-2', NOW - H);
      expect(take([reg(), reg({ id: 'ev-2' })])).toEqual(['ev-2']);
    });
    it('shows nothing when it cannot record that it did', () => {
      const set = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
      expect(take([reg()])).toEqual([]);
      expect(set).toHaveBeenCalled(); // the failure really happened
      set.mockRestore();
    });
  });

  describe('no longer registered', () => {
    it.each([
      ['left', []],
      ['cancelled registration', [reg({}, 'CANCELLED')]],
      ['waitlisted', [reg({}, 'WAITLISTED')]],
      ['event cancelled (the server still lists it)', [reg({ status: 'CANCELLED' })]],
      ['event deleted (the server still lists it)', [reg({ deletedAt: iso(NOW - H) })]],
    ])('%s: no notice, and the record is gone', (_n, regs) => {
      expect(take(regs)).toEqual([]);
      expect(stored()).toBeNull();
      expect(take([reg()])).toEqual([]);
    });
    it('turning the reminder off forgets it', () => {
      forgetReminder('m1', 'ev-1');
      expect(stored()).toBeNull();
    });
    it('control: attending counts as registered', () => {
      expect(take([reg({}, 'ATTENDED')])).toEqual(['ev-1']);
    });
  });

  describe('changing accounts', () => {
    it('another member, registered for the same event, sees nothing of the first member\'s', () => {
      expect(hasCatchUpCandidates('m2', NOW)).toBe(false);
      expect(take([reg()], NOW, 'm2')).toEqual([]);
    });
    it('and the first member\'s record is removed, even without a sign-out', () => {
      hasCatchUpCandidates('m2', NOW);
      expect(stored()).toBeNull();
      expect(take([reg()])).toEqual([]);
    });
    it('each member is shown their own', () => {
      recordReminder('m2', 'ev-1', NOW - H);
      expect(take([reg()], NOW, 'm2')).toEqual(['ev-1']);
    });
    it('marking one member\'s as seen leaves the other\'s alone', () => {
      recordReminder('m2', 'ev-1', NOW - H);
      markCatchUpShown('m1', 'ev-1');
      expect(take([reg()], NOW, 'm2')).toEqual(['ev-1']);
    });
    it('sign-out clears everything', () => {
      clearCatchUps();
      expect(stored()).toBeNull();
    });
  });

  it('ended events are forgotten', () => {
    take([reg({ startDate: iso(NOW - 2 * H), endDate: iso(NOW - H) })]);
    expect(stored()).toBeNull();
  });

  it('a damaged record is ignored', () => {
    for (const bad of ['{', '{}', 'null', '[null,{"ownerId":1}]']) {
      localStorage.setItem('event-catch-up.v1', bad);
      expect(take([reg()])).toEqual([]);
    }
  });

  it('keeps no event titles on the device', () => {
    take([reg()]);
    expect(stored()).not.toMatch(/Ọdún|odun/);
  });

  it('never asks the plugin what is pending or delivered (it cannot tell fired from lost)', () => {
    for (const f of ['src/lib/native/event-catch-up.ts', 'src/features/app-hubs/event-catch-up-notice.tsx']) {
      const code = readFileSync(resolve(process.cwd(), f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      expect(code).not.toMatch(/LocalNotifications|getPending|getDelivered|scheduledReminderIds/);
    }
  });
});
