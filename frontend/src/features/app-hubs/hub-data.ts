/** Data hooks for the native hubs — existing endpoints only, nothing fabricated. */
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';

export interface HubEvent {
  id: string;
  title: string;
  slug: string;
  startDate: string;
  location?: string | null;
  locationType?: string;
}

export interface HubRegistration {
  id: string;
  status: string;
  event: HubEvent;
}

export interface HubMentorshipBooking {
  id: string;
  status: 'PENDING_PAYMENT' | 'PAID' | 'COMPLETED' | 'CANCELLED';
  sessionsTotal: number;
  sessionsHeld: number;
  offering: { id: string; name: string };
  client?: { name?: string | null };
  babalawo?: { name?: string | null };
}

const asArray = <T,>(d: unknown): T[] => (Array.isArray(d) ? (d as T[]) : Array.isArray((d as { data?: unknown })?.data) ? ((d as { data: T[] }).data) : []);

export function useUpcomingEvents(limit = 5) {
  return useQuery({
    queryKey: ['hub', 'upcoming-events'],
    queryFn: async () => asArray<HubEvent>((await api.get('/events', { params: { upcoming: 'true' } })).data),
    select: (events) => [...events].sort((a, b) => a.startDate.localeCompare(b.startDate)).slice(0, limit),
    staleTime: 5 * 60_000,
  });
}

export function useMyRegistrations(userId: string | undefined) {
  return useQuery({
    queryKey: ['hub', 'my-registrations', userId],
    queryFn: async () => asArray<HubRegistration>((await api.get(`/events/user/${userId}/registrations`)).data),
    enabled: !!userId,
  });
}

export function useMyMentorshipBookings(enabled: boolean) {
  return useQuery({
    queryKey: ['hub', 'mentorship-bookings'],
    queryFn: async () => asArray<HubMentorshipBooking>((await api.get('/mentorship/bookings')).data),
    enabled,
  });
}
