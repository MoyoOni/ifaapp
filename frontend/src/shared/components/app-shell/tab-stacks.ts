/**
 * Per-tab navigation memory for the native shell (audit §10.5).
 *
 * React Router's <BrowserRouter> keeps a single history, so each tab's "stack"
 * is its last visited path plus scroll positions per path. Switching tabs
 * restores where the member was; tapping the active tab returns to its root.
 * Kept in sessionStorage so it survives a reload but not a new session.
 */
import type { TabId } from './tab-config';

const KEY = 'native-shell:tab-stacks:v1';

interface State {
  lastPath: Partial<Record<TabId, string>>;
  scroll: Record<string, number>;
}

function read(): State {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as State;
  } catch {
    /* storage unavailable: behave as a fresh session */
  }
  return { lastPath: {}, scroll: {} };
}

function write(s: State): void {
  try {
    // Cap scroll memory so it can't grow without bound.
    const entries = Object.entries(s.scroll);
    if (entries.length > 200) s.scroll = Object.fromEntries(entries.slice(-200));
    sessionStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

export function rememberPath(tab: TabId, path: string): void {
  const s = read();
  s.lastPath[tab] = path;
  write(s);
}

/** Where switching to `tab` should land: its last path, or its root the first time. */
export function destinationForTab(tab: TabId, root: string): string {
  return read().lastPath[tab] ?? root;
}

/** Tapping the already-active tab pops it to its root. */
export function resetTab(tab: TabId, root: string): string {
  const s = read();
  s.lastPath[tab] = root;
  delete s.scroll[root];
  write(s);
  return root;
}

export function saveScroll(path: string, y: number): void {
  const s = read();
  s.scroll[path] = Math.max(0, Math.round(y));
  write(s);
}

export function scrollFor(path: string): number {
  return read().scroll[path] ?? 0;
}

/** Forget everything (sign-out: the next member must not inherit this member's places). */
export function clearTabStacks(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
