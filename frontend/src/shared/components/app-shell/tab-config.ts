/**
 * Native app navigation (audit §0 OD-1/OD-2, §10.3–10.4).
 *
 * Five destinations; positions 1, 2, 3 and 5 never change, the fourth depends
 * on the role. Paused features (consultations, 1:1 messages) are never a tab,
 * a root or a destination here.
 */
import type { LucideIcon } from 'lucide-react';
import { Home, Compass, Users, CalendarDays, Store, ClipboardList, UserCircle } from 'lucide-react';
import { getDashboardPathForRole } from '@/shared/config/navigation';

export type TabId = 'home' | 'explore' | 'community' | 'calendar' | 'shop' | 'queue' | 'me';

export interface AppTab {
  id: TabId;
  label: string;
  icon: LucideIcon;
  /** Where tapping the tab (or popping to its root) goes. */
  root: string;
}

export const HUB_PATHS = {
  home: '/app/home',
  explore: '/app/explore',
  community: '/app/community',
  calendar: '/app/calendar',
  shop: '/app/shop',
  queue: '/app/queue',
  me: '/app/me',
} as const;

type Role = string | undefined | null;

function fourthTab(role: Role): AppTab {
  switch (role) {
    case 'VENDOR':
      return { id: 'shop', label: 'Shop', icon: Store, root: HUB_PATHS.shop };
    case 'ADMIN':
    case 'ADVISORY_BOARD_MEMBER':
      return { id: 'queue', label: 'Queue', icon: ClipboardList, root: HUB_PATHS.queue };
    default: // CLIENT, BABALAWO, signed-out visitor
      return { id: 'calendar', label: 'Calendar', icon: CalendarDays, root: HUB_PATHS.calendar };
  }
}

/** The five tabs for a role (undefined = signed-out visitor). */
export function getAppTabs(role: Role): AppTab[] {
  // Members get the native Home (UX-04); other roles keep their working dashboards.
  const home = !role ? '/' : role === 'CLIENT' ? HUB_PATHS.home : getDashboardPathForRole(role);
  return [
    { id: 'home', label: 'Home', icon: Home, root: home },
    { id: 'explore', label: 'Explore', icon: Compass, root: HUB_PATHS.explore },
    { id: 'community', label: 'Community', icon: Users, root: HUB_PATHS.community },
    fourthTab(role),
    { id: 'me', label: 'Me', icon: UserCircle, root: role ? HUB_PATHS.me : '/login' },
  ];
}

/** Path prefixes owned by each tab (audit §10.4). First match wins; Home owns the rest. */
const OWNERSHIP: Array<[TabId, string[]]> = [
  ['explore', [HUB_PATHS.explore, '/temples', '/client/temples', '/babalawo', '/events', '/academy', '/marketplace', '/vendors', '/yoruba-glossary', '/yoruba-word', '/my-courses']],
  ['community', [HUB_PATHS.community, '/forum', '/circles', '/pods', '/storytelling', '/remembrance-wall', '/wellbeing', '/directory', '/community']],
  ['calendar', [HUB_PATHS.calendar, '/mentorship']],
  ['shop', [HUB_PATHS.shop, '/vendor/orders', '/vendor/products', '/vendor/payouts', '/vendor/earnings', '/vendor/support']],
  // Every admin screen is Queue work, except each role's own dashboard (handled below as Home).
  ['queue', [HUB_PATHS.queue, '/admin']],
  ['me', [HUB_PATHS.me, '/profile', '/wallet', '/my-orders', '/my-downloads', '/subscription', '/settings', '/notifications', '/tech-help', '/vendor/insights', '/vendor/analytics', '/practitioner/service-offering', '/practitioner/temple-connection']],
];

const matches = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}?`);

/** Which of this role's tabs a path belongs to (falls back to Home). */
export function tabForPath(path: string, role: Role): TabId {
  const tabs = getAppTabs(role);
  const bare = path.split('?')[0];
  // A role's dashboard (and the admin dashboard alias) is always Home.
  if (bare === tabs[0].root || (role === 'ADMIN' && bare === '/admin/dashboard')) return 'home';
  const available = new Set(tabs.map((t) => t.id));
  for (const [tab, prefixes] of OWNERSHIP) {
    if (available.has(tab) && prefixes.some((p) => matches(path, p))) return tab;
  }
  return 'home';
}
