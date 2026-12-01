/**
 * The native app's hub screens (audit §10.2–10.4, UX-05…UX-09).
 * They organise existing screens; they don't replace them. Everything shown is
 * live data from existing endpoints — sections hide when there's nothing real.
 * Paused features (consultations, 1:1 messages) never appear (OD-4/OD-5).
 */
import React, { useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Building2, Search, CalendarDays, GraduationCap, ShoppingBag, Store, BookOpen, MessagesSquare, Users,
  HeartHandshake, Flame, UserPlus, Sprout, Package, ClipboardList, Wallet, Banknote, LifeBuoy, User,
  Receipt, Download, Sparkles, Bell, Settings, ShieldCheck, LogOut, BarChart3, Landmark, BadgeCheck, Scale,
} from 'lucide-react';
import { useAuth } from '@/shared/hooks/use-auth';
import { getNavItemsForRole } from '@/shared/config/navigation';
import { enableNotifications, permissions, isNativeApp, scheduleEventReminder, cancelEventReminder, scheduledReminderIds, reminderId, reconcileEventReminders, reminderPermission, REMINDER_LEAD_MS } from '@/lib/native';
import { useToast } from '@/shared/components/toast';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog';
import { SearchModal } from '@/shared/components/search-modal';
import { HubPage, SectionHeader, ListGroup, EmptyState, ErrorState, SkeletonRows, Card, type ListRowProps } from '@/shared/components/mobile/mobile-kit';
import { useUpcomingEvents, useMyRegistrations, useMyMentorshipBookings, type HubEvent } from './hub-data';

const dayFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const eventRow = (e: HubEvent): ListRowProps => {
  const d = new Date(e.startDate);
  return {
    to: `/events/${e.slug}`,
    icon: CalendarDays,
    title: e.title,
    subtitle: `${dayFmt.format(d)} · ${timeFmt.format(d)}${e.location ? ` · ${e.location}` : e.locationType === 'VIRTUAL' ? ' · Online' : ''}`,
  };
};

// ─── Explore ────────────────────────────────────────────────────────────────

export const ExploreHub: React.FC = () => {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const [q, setQ] = useState('');
  // Submitting opens the platform-wide search (guides, temples, products, courses) — the same search as the website.
  const [searchOpen, setSearchOpen] = useState(false);
  const events = useUpcomingEvents(3);
  const templesPath = user?.role === 'CLIENT' ? '/client/temples' : '/temples';

  const rows: ListRowProps[] = [
    { to: templesPath, icon: Building2, title: 'Temples', subtitle: 'Find your Ilé and its community' },
    { to: '/babalawo', icon: Search, title: 'Find a guide', subtitle: 'Verified Babaláwo and Ìyánífá' },
    { to: '/events', icon: CalendarDays, title: 'Events', subtitle: 'Gatherings, festivals and teachings' },
    { to: '/academy', icon: GraduationCap, title: 'Academy', subtitle: 'Courses and lessons' },
    { to: '/marketplace', icon: ShoppingBag, title: 'Marketplace', subtitle: 'Sacred items from trusted vendors' },
    { to: '/vendors', icon: Store, title: 'Vendors', subtitle: 'Browse sacred shops' },
    { to: '/yoruba-glossary', icon: BookOpen, title: 'Yoruba glossary', subtitle: 'Words of the tradition' },
  ];
  const filtered = q.trim() ? rows.filter((r) => `${r.title} ${r.subtitle}`.toLowerCase().includes(q.trim().toLowerCase())) : rows;

  return (
    <HubPage>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) setSearchOpen(true);
        }}
      >
        <label className="sr-only" htmlFor="explore-search">Search Ìlú Àṣẹ</label>
        <div className="flex items-center gap-2 rounded-2xl bg-muted px-4 min-h-[48px]">
          <Search size={18} className="text-muted-foreground" aria-hidden="true" />
          <input
            id="explore-search"
            autoFocus={params.get('search') === '1'}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            enterKeyHint="search"
            placeholder="Search guides, temples, products, courses…"
            className="flex-1 bg-transparent text-[16px] text-foreground placeholder:text-muted-foreground outline-none"
          />
        </div>
      </form>

      <section>
        <SectionHeader title="Discover" />
        {filtered.length ? <ListGroup rows={filtered} /> : <EmptyState title="No section matches" body="Press search to look across guides, temples, products and courses." />}
      </section>

      <SearchModal open={searchOpen} onClose={() => setSearchOpen(false)} initialQuery={q.trim()} />

      {!q && (events.isLoading || (events.data?.length ?? 0) > 0) && (
        <section>
          <SectionHeader title="Upcoming events" action={{ label: 'See all', to: '/events' }} />
          {events.isLoading ? <SkeletonRows /> : <ListGroup rows={(events.data ?? []).map(eventRow)} />}
        </section>
      )}
    </HubPage>
  );
};

// ─── Community ──────────────────────────────────────────────────────────────

export const CommunityHub: React.FC = () => {
  const { isAuthenticated } = useAuth();
  const rows: ListRowProps[] = [
    { to: '/forum', icon: MessagesSquare, title: 'Forum', subtitle: 'Questions, teachings and the Odù of the week' },
    { to: '/circles', icon: Users, title: 'Circles', subtitle: 'Small groups that walk together' },
    { to: '/storytelling', icon: BookOpen, title: 'Storytelling', subtitle: 'Ìtàn and lived experience' },
    { to: '/remembrance-wall', icon: Flame, title: 'Remembrance wall', subtitle: 'Honour the ancestors' },
    { to: '/wellbeing', icon: HeartHandshake, title: 'Community care', subtitle: 'Support and wellbeing' },
    { to: '/pods', icon: Sprout, title: 'Pods', subtitle: 'Learning together' },
    ...(isAuthenticated ? [{ to: '/directory', icon: UserPlus, title: 'Member directory', subtitle: 'Find members of the community' }] : []),
  ];
  return (
    <HubPage>
      <section>
        <SectionHeader title="Gather" />
        <ListGroup rows={rows} />
      </section>
    </HubPage>
  );
};

// ─── Calendar (Client, Practitioner, Visitor) ───────────────────────────────

export const CalendarHub: React.FC = () => {
  const { user, isAuthenticated } = useAuth();
  const upcoming = useUpcomingEvents(10);
  const mine = useMyRegistrations(isAuthenticated ? user?.id : undefined);
  const canMentor = isAuthenticated && (user?.role === 'CLIENT' || user?.role === 'BABALAWO');
  const mentorship = useMyMentorshipBookings(canMentor);

  const now = Date.now();
  const myEvents = (mine.data ?? [])
    .filter((r) => r.status !== 'CANCELLED' && new Date(r.event.startDate).getTime() >= now - 6 * 3600_000)
    .map((r) => r.event)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  const myIds = new Set(myEvents.map((e) => e.id));
  const others = (upcoming.data ?? []).filter((e) => !myIds.has(e.id));
  const activeMentorship = (mentorship.data ?? []).filter((b) => b.status === 'PAID' || b.status === 'PENDING_PAYMENT');

  return (
    <HubPage>
      {isAuthenticated && (
        <section>
          <SectionHeader title="My events" />
          {mine.isLoading ? <SkeletonRows count={2} /> : mine.isError ? <ErrorState onRetry={() => mine.refetch()} /> : myEvents.length ? (
            <ListGroup rows={myEvents.map(eventRow)} />
          ) : (
            <EmptyState title="No events yet" body="Events you register for appear here." action={{ label: 'Browse events', to: '/events' }} />
          )}
        </section>
      )}

      {/* Only once registrations have really loaded: while loading (or after an error) the list is empty,
          and reconciling against that would cancel every reminder this member set. */}
      {isNativeApp && user?.id && mine.isSuccess && <EventReminders ownerId={user.id} events={myEvents} />}

      {canMentor && (mentorship.isLoading || activeMentorship.length > 0) && (
        <section>
          <SectionHeader title="Mentorship" action={{ label: 'Manage', to: '/mentorship' }} />
          {mentorship.isLoading ? <SkeletonRows count={1} /> : (
            <ListGroup
              rows={activeMentorship.map((b) => ({
                to: '/mentorship',
                icon: GraduationCap,
                title: b.offering.name,
                subtitle: `${user?.role === 'BABALAWO' ? b.client?.name ?? 'Seeker' : b.babalawo?.name ?? 'Guide'} · ${b.sessionsHeld} of ${b.sessionsTotal} sessions${b.status === 'PENDING_PAYMENT' ? ' · awaiting payment' : ''}`,
              }))}
            />
          )}
          <p className="px-1 mt-2 text-xs text-muted-foreground">Mentorship sessions don't have dates yet — arrange times with your guide.</p>
        </section>
      )}

      <section>
        <SectionHeader title="Upcoming in the community" action={{ label: 'All events', to: '/events' }} />
        {upcoming.isLoading ? <SkeletonRows /> : upcoming.isError ? <ErrorState onRetry={() => upcoming.refetch()} /> : others.length ? <ListGroup rows={others.map(eventRow)} /> : (
          <EmptyState title="No upcoming events" body="New gatherings will appear here." />
        )}
      </section>
    </HubPage>
  );
};

/** "Remind me about two hours before" for registered events (app only; local notifications, NT-06). */
/** `events` must be the signed-in member's own current registrations (CalendarHub passes exactly that). */
export const EventReminders: React.FC<{ ownerId: string; events: HubEvent[] }> = ({ ownerId, events }) => {
  const toast = useToast();
  const [scheduled, setScheduled] = useState<Set<number>>(new Set());
  const [primerFor, setPrimerFor] = useState<HubEvent | null>(null);
  // Keep reminders in line with current registrations (left events, moved times).
  const signature = `${ownerId}|` + events.map((e) => `${e.id}@${e.startDate}`).join('|');
  React.useEffect(() => {
    reconcileEventReminders(ownerId, events).then(() => scheduledReminderIds().then(setScheduled));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);
  const upcoming = events.filter((e) => new Date(e.startDate).getTime() - REMINDER_LEAD_MS > Date.now());
  const toggle = async (e: HubEvent) => {
    const id = reminderId(ownerId, e.id);
    if (scheduled.has(id)) {
      await cancelEventReminder(ownerId, e.id);
      setScheduled((s) => new Set([...s].filter((x) => x !== id)));
      return;
    }
    // Explain first; the system prompt only follows the member's "Continue".
    if ((await reminderPermission()) === 'prompt' && primerFor?.id !== e.id) {
      setPrimerFor(e);
      return;
    }
    setPrimerFor(null);
    const r = await scheduleEventReminder(ownerId, e);
    if (r.status === 'ok') {
      setScheduled((s) => new Set(s).add(id));
      toast.success(`We’ll aim to remind you about two hours before “${e.title}”.`);
    } else if (r.status === 'blocked' || r.status === 'denied') {
      toast.error('Notifications are off for Ìlú Àṣẹ. You can turn them on in Settings.');
    } else {
      toast.error('Couldn’t set that reminder. Please try again.');
    }
  };
  // Rendered even with nothing upcoming, so reconciliation (above) always runs for this member.
  if (!upcoming.length) return null;
  return (
    <section>
      <SectionHeader title="Reminders" />
      <Card>
        <ul className="divide-y divide-border">
          {upcoming.map((e) => {
            const on = scheduled.has(reminderId(ownerId, e.id));
            return (
              <li key={e.id} className="flex items-center gap-3 px-4 min-h-[56px]">
                <span className="flex-1 min-w-0 truncate text-[15px] text-foreground">{e.title}</span>
                <button
                  type="button"
                  onClick={() => toggle(e)}
                  aria-pressed={on}
                  className={on ? 'min-h-[40px] px-3 rounded-full bg-primary text-primary-foreground text-sm font-semibold' : 'min-h-[40px] px-3 rounded-full border border-border text-sm font-medium text-foreground'}
                >
                  {on ? 'Reminder on' : 'Remind me'}
                </button>
              </li>
            );
          })}
        </ul>
      </Card>
      <p className="px-1 mt-2 text-xs text-muted-foreground">Reminders aim for about two hours before, even offline. Your phone may deliver them later or not at all, especially when saving battery or if it restarts. They say “Event reminder” — the event’s name isn’t shown on your lock screen.</p>
      <Dialog open={!!primerFor} onOpenChange={(o) => !o && setPrimerFor(null)}>
        <DialogContent onClose={() => setPrimerFor(null)}>
          <DialogHeader>
            <DialogTitle>Get a reminder before events</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Ìlú Àṣẹ can remind you about two hours before events you’ve registered for. Your phone may deliver it later or not at all, so don’t rely on it for exact timing. The reminder won’t show the event’s name on your lock screen. Next, your phone will ask for permission.
          </p>
          <DialogFooter>
            <button type="button" onClick={() => setPrimerFor(null)} className="min-h-[44px] px-4 rounded-full text-sm font-medium text-muted-foreground">Not now</button>
            <button type="button" onClick={() => primerFor && toggle(primerFor)} className="min-h-[44px] px-5 rounded-full bg-primary text-sm font-semibold text-primary-foreground">Continue</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
};

// ─── Shop (Vendor) ──────────────────────────────────────────────────────────

export const ShopHub: React.FC = () => (
  <HubPage>
    <section>
      <SectionHeader title="Your shop" />
      <ListGroup
        rows={[
          { to: '/vendor/orders', icon: Receipt, title: 'Orders', subtitle: 'Fulfil and track orders' },
          { to: '/vendor/products', icon: Package, title: 'Inventory', subtitle: 'Products and stock' },
          { to: '/vendor/products/new', icon: Sparkles, title: 'Add a product' },
          { to: '/vendor/payouts', icon: Banknote, title: 'Payouts', subtitle: 'Withdrawals to your bank' },
          { to: '/vendor/earnings', icon: Wallet, title: 'Earnings' },
          { to: '/vendor/support', icon: LifeBuoy, title: 'Customer care' },
        ]}
      />
    </section>
  </HubPage>
);

// ─── Queue (Admin / Advisory Board) ─────────────────────────────────────────

export const QueueHub: React.FC = () => {
  const { user } = useAuth();
  const items = getNavItemsForRole(user?.role)
    .filter((i) => i.path.startsWith('/admin/') && i.path !== '/admin')
    // Same sub-role rule as the website sidebar: only what this admin may act on (no 403 on tap).
    .filter((i) => !i.requiredAdminSubRoles || user?.adminSubRole === 'SUPER' || i.requiredAdminSubRoles.includes(user?.adminSubRole as never));
  if (!items.length) return <HubPage><EmptyState title="Nothing in your queue" body="Your role has no review queues." /></HubPage>;
  return (
    <HubPage>
      <section>
        <SectionHeader title="Review queues" />
        <ListGroup rows={items.map((i) => ({ to: i.path, icon: iconForAdminPath(i.path, i.icon), title: i.label }))} />
      </section>
    </HubPage>
  );
};
function iconForAdminPath(path: string, fallback: ListRowProps['icon']): ListRowProps['icon'] {
  if (path.includes('verification')) return BadgeCheck;
  if (path.includes('withdrawals')) return Landmark;
  if (path.includes('fraud')) return ShieldCheck;
  if (path.includes('content')) return Scale;
  return fallback ?? ClipboardList;
}

// ─── Me ─────────────────────────────────────────────────────────────────────

export const MeHub: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [primerOpen, setPrimerOpen] = useState(false);
  const role = user?.role;

  const turnOnNotifications = async () => {
    setPrimerOpen(false);
    const ok = await enableNotifications();
    if (ok) toast.success('Notifications are on for this device.');
    else {
      const state = await permissions.check('notifications');
      toast.error(
        state === 'blocked'
          ? 'Notifications are turned off for Ìlú Àṣẹ in your device settings.'
          : 'Notifications aren’t available on this device yet.',
      );
    }
  };

  const account: ListRowProps[] = [
    { to: '/profile', icon: User, title: 'My profile' },
    { to: '/wallet', icon: Wallet, title: 'Wallet' },
    { to: '/my-orders', icon: Receipt, title: 'Orders' },
    { to: '/my-downloads', icon: Download, title: 'Downloads' },
    { to: '/subscription/manage', icon: Sparkles, title: 'Devoted membership' },
  ];
  const work: ListRowProps[] =
    role === 'BABALAWO'
      ? [
          { to: '/practitioner/service-offering', icon: BookOpen, title: 'Service offerings' },
          { to: '/practitioner/temple-connection', icon: Building2, title: 'Temple connection' },
        ]
      : role === 'VENDOR'
        ? [{ to: '/vendor/insights', icon: BarChart3, title: 'Revenue & insights' }]
        : [];
  const settings: ListRowProps[] = [
    { to: '/notifications', icon: Bell, title: 'Notifications' },
    { to: '/settings', icon: Settings, title: 'Settings & privacy' },
    { to: '/tech-help', icon: LifeBuoy, title: 'Help' },
  ];

  return (
    <HubPage>
      <Card className="p-4 flex items-center gap-3">
        <span className="h-12 w-12 rounded-full bg-primary/10 text-primary inline-flex items-center justify-center font-serif text-lg font-bold">
          {(user?.name ?? '?').trim().charAt(0).toUpperCase()}
        </span>
        <span className="min-w-0">
          <span className="block font-semibold text-foreground truncate">{user?.name ?? 'Member'}</span>
          <span className="block text-sm text-muted-foreground truncate">{user?.email}</span>
        </span>
      </Card>

      <section>
        <SectionHeader title="Account" />
        <ListGroup rows={account} />
      </section>
      {work.length > 0 && (
        <section>
          <SectionHeader title="Your work" />
          <ListGroup rows={work} />
        </section>
      )}
      <section>
        <SectionHeader title="Settings" />
        <ListGroup rows={settings} />
        <button
          type="button"
          onClick={() => setPrimerOpen(true)}
          className="mt-3 w-full min-h-[48px] rounded-2xl border border-border bg-card text-[15px] font-medium text-foreground active:bg-muted"
        >
          Turn on notifications on this device
        </button>
      </section>

      <button
        type="button"
        onClick={() => {
          logout();
          navigate('/', { replace: true });
        }}
        className="w-full min-h-[48px] rounded-2xl bg-card border border-border text-[15px] font-medium text-error inline-flex items-center justify-center gap-2 active:bg-muted"
      >
        <LogOut size={18} aria-hidden="true" /> Sign out
      </button>

      {/* Permission primer: explain first, then let the OS ask (audit §7). */}
      <Dialog open={primerOpen} onOpenChange={setPrimerOpen}>
        <DialogContent onClose={() => setPrimerOpen(false)}>
          <DialogHeader>
            <DialogTitle>Stay in touch with your community</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Ìlú Àṣẹ can let you know about replies, event reminders and updates from your temples and circles.
            You choose which kinds in Notifications. Next, your phone will ask for permission.
          </p>
          <DialogFooter>
            <button type="button" onClick={() => setPrimerOpen(false)} className="min-h-[44px] px-4 rounded-full text-sm font-medium text-muted-foreground">
              Not now
            </button>
            <button type="button" onClick={turnOnNotifications} className="min-h-[44px] px-5 rounded-full bg-primary text-sm font-semibold text-primary-foreground">
              Continue
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </HubPage>
  );
};
