/**
 * Native Home for members (audit §10.6, UX-04). Relevance first; every
 * section hides when it has nothing real to show (no fabricated content), and
 * nothing links to paused features. Other roles keep their existing
 * dashboards as Home (Practice Center, Sacred Shop, Stewardship).
 */
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, ShoppingBag, Wallet, Flame, GraduationCap, Building2, Users, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import api from '@/lib/api';
import { useAuth } from '@/shared/hooks/use-auth';
import { useDailyOdu } from '@/shared/hooks/use-daily-odu';
import { tapHaptic } from '@/lib/native';
import { HubPage, SectionHeader, ListGroup, Card, SkeletonRows, ErrorState, type ListRowProps } from '@/shared/components/mobile/mobile-kit';
import { useMyRegistrations, useMyMentorshipBookings } from './hub-data';

/** Time-of-day greeting in Yoruba. */
export function yorubaGreeting(d: Date): string {
  const h = d.getHours();
  if (h < 12) return 'Ẹ káàárọ̀';
  if (h < 16) return 'Ẹ káàsán';
  return 'Ẹ kúrọ̀lẹ́';
}

interface DailyWord { id: string; word: string; pronunciation?: string; definition: string }
interface Temple { id: string; name: string; slug?: string | null; city?: string | null }
interface Circle { id: string; name: string; slug?: string | null }
interface Enrollment { id: string; progress: number; completedAt?: string | null; course: { id: string; title: string } }

const list = <T,>(d: unknown): T[] => (Array.isArray(d) ? (d as T[]) : Array.isArray((d as { data?: unknown })?.data) ? (d as { data: T[] }).data : []);

export const NativeHome: React.FC = () => {
  const { user } = useAuth();
  const userId = user?.id;
  const odu = useDailyOdu();

  const word = useQuery<DailyWord>({
    queryKey: ['daily-yoruba-word'],
    queryFn: async () => (await api.get('/recommendations/daily-word/yoruba')).data,
    staleTime: 60 * 60_000,
  });
  const registrations = useMyRegistrations(userId);
  const mentorship = useMyMentorshipBookings(!!userId);
  const temples = useQuery({
    queryKey: ['home', 'followed-temples', userId],
    queryFn: async () => list<Temple>((await api.get('/temples/followed/all')).data),
    enabled: !!userId,
  });
  const circles = useQuery({
    queryKey: ['home', 'my-circles', userId],
    queryFn: async () =>
      list<Circle | { circle: Circle }>((await api.get(`/circles/user/${userId}`)).data).map((c) => ('circle' in c ? c.circle : c)),
    enabled: !!userId,
  });
  const learning = useQuery({
    queryKey: ['academy-my-enrollments', userId],
    queryFn: async () => list<Enrollment>((await api.get('/academy/enrollments')).data),
    enabled: !!userId,
  });

  const now = Date.now();
  const nextEvent = (registrations.data ?? [])
    .filter((r) => r.status !== 'CANCELLED' && new Date(r.event.startDate).getTime() >= now)
    .map((r) => r.event)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
  const activeMentorship = (mentorship.data ?? []).find((b) => b.status === 'PAID');
  const inProgress = (learning.data ?? []).filter((e) => !e.completedAt && e.progress < 100).slice(0, 2);
  const firstName = (user?.name ?? '').trim().split(/\s+/)[0];

  const nextUp: ListRowProps[] = [];
  if (nextEvent) {
    const d = new Date(nextEvent.startDate);
    nextUp.push({
      to: `/events/${nextEvent.slug}`,
      icon: Sparkles,
      title: nextEvent.title,
      subtitle: new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d),
    });
  } else if (activeMentorship) {
    nextUp.push({
      to: '/mentorship',
      icon: GraduationCap,
      title: activeMentorship.offering.name,
      subtitle: `${activeMentorship.sessionsHeld} of ${activeMentorship.sessionsTotal} sessions with ${activeMentorship.babalawo?.name ?? 'your guide'}`,
    });
  }

  const community: ListRowProps[] = [
    ...(temples.data ?? []).slice(0, 3).map((t) => ({ to: `/temples/${t.slug || t.id}`, icon: Building2, title: t.name, subtitle: t.city ?? 'Temple' })),
    ...(circles.data ?? []).slice(0, 3).map((c) => ({ to: `/circles/${c.slug || c.id}`, icon: Users, title: c.name, subtitle: 'Circle' })),
  ];

  const loadingCommunity = temples.isLoading || circles.isLoading;
  const communityFailed = !loadingCommunity && community.length === 0 && (temples.isError || circles.isError);

  return (
    <HubPage>
      <header className="pt-2">
        {/* Inter, not the serif display face: tone marks over dot-below vowels (ọ̀, ẹ́)
            have no precomposed form and the serif doesn't stack them in WebKit. */}
        <p className="font-sans text-2xl font-bold tracking-tight text-foreground">
          {yorubaGreeting(new Date())}{firstName ? `, ${firstName}` : ''}
        </p>
        <p className="text-sm text-muted-foreground">Welcome back to your community.</p>
      </header>

      {(word.data || odu?.displayString) && (
        <section aria-labelledby="home-today">
          <SectionHeader title="Today" />
          <Card className="p-4 space-y-3">
            <h2 id="home-today" className="sr-only">Today</h2>
            {word.data && (
              <Link to={`/yoruba-word/${word.data.id}`} onClick={() => tapHaptic()} className="block min-h-[44px]">
                <span className="block text-xs font-semibold uppercase tracking-wider text-primary">Yoruba word of the day</span>
                <span className="block font-serif text-xl font-bold text-foreground">{word.data.word}</span>
                <span className="block text-sm text-muted-foreground">{word.data.definition}</span>
              </Link>
            )}
            {odu?.displayString && (
              <Link to="/forum" onClick={() => tapHaptic()} className="block min-h-[44px] border-t border-border pt-3">
                <span className="block text-xs font-semibold uppercase tracking-wider text-primary">Odù</span>
                <span className="block text-[15px] text-foreground">{odu.displayString}</span>
              </Link>
            )}
          </Card>
        </section>
      )}

      {nextUp.length > 0 && (
        <section>
          <SectionHeader title="Next up" action={{ label: 'Calendar', to: '/app/calendar' }} />
          <ListGroup rows={nextUp} />
        </section>
      )}

      {(loadingCommunity || communityFailed || community.length > 0) && (
        <section>
          <SectionHeader title="Your community" action={{ label: 'See all', to: '/app/community' }} />
          {loadingCommunity ? <SkeletonRows count={2} /> : communityFailed ? (
            <ErrorState onRetry={() => { temples.refetch(); circles.refetch(); }} />
          ) : <ListGroup rows={community} />}
        </section>
      )}

      {inProgress.length > 0 && (
        <section>
          <SectionHeader title="Continue learning" action={{ label: 'My courses', to: '/academy/my-courses' }} />
          <ListGroup
            rows={inProgress.map((e) => ({
              to: `/academy/learn/${e.id}`,
              icon: GraduationCap,
              title: e.course.title,
              subtitle: `${Math.round(e.progress)}% complete`,
            }))}
          />
        </section>
      )}

      <section>
        <SectionHeader title="Shortcuts" />
        <div className="grid grid-cols-4 gap-2">
          {[
            { to: '/babalawo', icon: Search, label: 'Find a guide' },
            { to: '/marketplace', icon: ShoppingBag, label: 'Market' },
            { to: '/wallet', icon: Wallet, label: 'Wallet' },
            { to: '/remembrance-wall', icon: Flame, label: 'Remember' },
          ].map((s) => (
            <Link
              key={s.to}
              to={s.to}
              onClick={() => tapHaptic()}
              className="flex flex-col items-center justify-center gap-1 rounded-2xl bg-card border border-border min-h-[76px] px-1 text-center active:bg-muted"
            >
              <s.icon size={22} className="text-primary" aria-hidden="true" />
              <span className="text-[11px] leading-tight text-foreground">{s.label}</span>
            </Link>
          ))}
        </div>
      </section>
    </HubPage>
  );
};
