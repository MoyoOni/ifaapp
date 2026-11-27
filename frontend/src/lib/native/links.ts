/**
 * Deep links (audit NF-07): `iluase://…` (custom scheme) and, once universal
 * links / App Links are configured (NT-04), https://iluase.com/… and www.
 *
 * Every incoming link — from the OS, a notification tap or (later) a widget —
 * goes through parseAppLink(), which only ever yields an in-app path. Paused
 * features never become a destination (owner decisions OD-4/OD-5).
 */
import { App } from '@capacitor/app';
import { isNativeApp } from './platform';
import { logger } from '@/shared/utils/logger';

export const APP_URL_SCHEME = 'iluase';
const WEB_HOSTS = new Set(['iluase.com', 'www.iluase.com']);

/** Consultations, bookings and 1:1 messages are paused: links to them land on Home. */
const PAUSED_PREFIXES = ['/messages', '/booking', '/client/consultations', '/consultations'];

/** Path shapes a link may open. Anything else falls back to Home. */
const ALLOWED = [
  /^\/$/,
  /^\/forum(\/[\w-]+)?$/,
  /^\/forum\/pathways(\/[\w%-]+)?$/,
  /^\/circles(\/[\w-]+)?$/,
  /^\/temples(\/[\w-]+)?$/,
  /^\/events(\/[\w-]+)?$/,
  /^\/academy(\/[\w-]+(\/[\w-]+)?)?$/,
  /^\/marketplace(\/[\w-]+)?$/,
  /^\/yoruba-word\/[\w-]+$/,
  /^\/notifications$/,
  /^\/mentorship$/,
  /^\/profile(\/[\w-]+)?$/,
  /^\/wallet$/,
  /^\/my-orders$/,
  /^\/remembrance-wall$/,
  /^\/storytelling$/,
  /^\/app\/(home|explore|community|calendar|shop|queue|me)$/,
];

export interface AppLink {
  /** In-app path (with any query string), always starting with '/'. */
  path: string;
  /** True when the link was rejected or pointed at a paused feature. */
  fallback: boolean;
}

/** Turn an external URL, scheme link or bare path into a safe in-app destination. */
export function parseAppLink(raw: string): AppLink {
  const home: AppLink = { path: '/', fallback: true };
  if (!raw || typeof raw !== 'string') return home;
  let pathname: string;
  let search = '';
  try {
    if (raw.startsWith('/')) {
      const u = new URL(raw, 'https://iluase.com');
      pathname = u.pathname;
      search = u.search;
    } else {
      const u = new URL(raw);
      if (u.protocol === `${APP_URL_SCHEME}:`) {
        // iluase://forum/123 → host "forum", path "/123"; iluase:///forum/123 → path "/forum/123"
        pathname = `/${[u.host, u.pathname.replace(/^\/+/, '')].filter(Boolean).join('/')}`;
      } else if ((u.protocol === 'https:' || u.protocol === 'http:') && WEB_HOSTS.has(u.hostname)) {
        pathname = u.pathname;
      } else {
        return home; // other hosts and schemes never open inside the app
      }
      search = u.search;
    }
  } catch {
    return home;
  }
  pathname = pathname.replace(/\/+$/, '') || '/';
  if (PAUSED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return home;
  if (!ALLOWED.some((re) => re.test(pathname))) return home;
  return { path: `${pathname}${search}`, fallback: false };
}

type LinkHandler = (link: AppLink) => void;
let handler: LinkHandler | null = null;
let pending: AppLink | null = null;

/** Deliver a link to the router (or hold it until the router subscribes — cold start). */
export function emitAppLink(raw: string): void {
  const link = parseAppLink(raw);
  if (handler) handler(link);
  else pending = link;
}

/** The app shell subscribes once; a link that arrived before then is delivered immediately. */
export function onAppLink(h: LinkHandler): () => void {
  handler = h;
  if (pending) {
    const link = pending;
    pending = null;
    h(link);
  }
  return () => {
    if (handler === h) handler = null;
  };
}

/** Start listening for OS-delivered links (call once at startup). No-op on the website. */
export function initDeepLinks(): void {
  if (!isNativeApp) return;
  App.addListener('appUrlOpen', ({ url }) => emitAppLink(url)).catch((err) =>
    logger.warn('[links] could not listen for app links', err),
  );
  // A link that launched the app from cold.
  App.getLaunchUrl()
    .then((r) => {
      if (r?.url) emitAppLink(r.url);
    })
    .catch(() => {});
}

/** Shareable web URL for an in-app path (what other people open). */
export function webUrlFor(path: string): string {
  return `https://iluase.com${path.startsWith('/') ? path : `/${path}`}`;
}

/** Test hook. */
export function __resetLinksForTests(): void {
  handler = null;
  pending = null;
}
