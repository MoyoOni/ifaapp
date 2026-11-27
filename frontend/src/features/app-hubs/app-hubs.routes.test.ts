/**
 * Every destination the native hubs, Home and tab bar can open must be a real
 * route in App.tsx — and never a paused feature (audit OD-4/OD-5).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getAppTabs } from '@/shared/components/app-shell/tab-config';
import { yorubaGreeting } from './native-home';

const src = (f: string) => readFileSync(resolve(__dirname, f), 'utf8');
const appRoutes = [...src('../../App.tsx').matchAll(/path="([^"]+)"/g)].map((m) => m[1]);
const toRegex = (route: string) => new RegExp(`^${route.replace(/:[A-Za-z]+/g, '[^/]+')}$`);
const exists = (path: string) => appRoutes.some((r) => toRegex(r).test(path.split('?')[0]));

/** Literal `to: '/…'` / template destinations in the hub files (params replaced with a sample id). */
function destinations(file: string): string[] {
  const text = src(file);
  const out = new Set<string>();
  for (const m of text.matchAll(/\bto(?:=|:\s*)\{?\s*[`'"](\/[^`'"]*)[`'"]/g)) out.add(m[1].replace(/\$\{[^}]+\}/g, 'x1'));
  return [...out];
}

describe('native hub destinations', () => {
  const files = ['./app-hubs.tsx', './native-home.tsx'];
  for (const f of files) {
    it(`every link in ${f} is a real route`, () => {
      const missing = destinations(f).filter((d) => !exists(d));
      expect(missing).toEqual([]);
    });
    it(`${f} never links to a paused feature`, () => {
      expect(destinations(f).filter((d) => /^\/(messages|booking|client\/consultations)/.test(d))).toEqual([]);
    });
  }

  it.each(['CLIENT', 'BABALAWO', 'VENDOR', 'ADMIN', 'ADVISORY_BOARD_MEMBER', undefined])('every tab root for %s is a real route', (role) => {
    for (const t of getAppTabs(role)) expect(exists(t.root), `${t.label} → ${t.root}`).toBe(true);
  });
});

describe('Yoruba greeting', () => {
  it('follows the time of day', () => {
    expect(yorubaGreeting(new Date(2026, 10, 24, 8))).toBe('Ẹ káàárọ̀');
    expect(yorubaGreeting(new Date(2026, 10, 24, 14))).toBe('Ẹ káàsán');
    expect(yorubaGreeting(new Date(2026, 10, 24, 20))).toBe('Ẹ kúrọ̀lẹ́');
  });
});
