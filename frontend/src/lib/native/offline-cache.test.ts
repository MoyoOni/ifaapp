import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { persistPublicQueries, isOfflineCacheable, OFFLINE_MAX_AGE_MS } from './offline-cache';

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});

describe('offline read cache (DS-04)', () => {
  it('only public, allow-listed queries are cacheable', () => {
    expect(isOfflineCacheable(['daily-yoruba-word'])).toBe(true);
    expect(isOfflineCacheable(['hub', 'upcoming-events'])).toBe(true);
    for (const personal of [['hub', 'my-registrations', 'u1'], ['hub', 'mentorship-bookings'], ['academy-my-enrollments', 'u1'], ['home', 'followed-temples', 'u1'], ['user', 'u1'], ['notifications-unread-count', 'u1']]) {
      expect(isOfflineCacheable(personal)).toBe(false);
    }
  });

  it('saves only allow-listed data and restores it on the next start', async () => {
    const a = new QueryClient();
    const stop = persistPublicQueries(a);
    a.setQueryData(['daily-yoruba-word'], { id: 'w1', word: 'Àṣẹ' });
    a.setQueryData(['hub', 'my-registrations', 'u1'], [{ id: 'private' }]);
    await vi.advanceTimersByTimeAsync(1100);
    stop();
    const saved = localStorage.getItem('offline-cache:v1')!;
    expect(saved).toContain('Àṣẹ');
    expect(saved).not.toContain('private');

    const b = new QueryClient();
    persistPublicQueries(b);
    expect(b.getQueryData(['daily-yoruba-word'])).toEqual({ id: 'w1', word: 'Àṣẹ' });
    expect(b.getQueryData(['hub', 'my-registrations', 'u1'])).toBeUndefined();
  });

  it('drops a stale or corrupt cache instead of showing it', () => {
    localStorage.setItem('offline-cache:v1', JSON.stringify({ savedAt: Date.now() - OFFLINE_MAX_AGE_MS - 1, state: { queries: [], mutations: [] } }));
    persistPublicQueries(new QueryClient());
    expect(localStorage.getItem('offline-cache:v1')).toBeNull();
    localStorage.setItem('offline-cache:v1', '{not json');
    expect(() => persistPublicQueries(new QueryClient())).not.toThrow();
    expect(localStorage.getItem('offline-cache:v1')).toBeNull();
  });

  it('matches exact keys only (no prefix collisions with personal queries)', () => {
    expect(isOfflineCacheable(['daily-yoruba-word', 'u1'])).toBe(false);
    expect(isOfflineCacheable(['hub', 'upcoming-events', 'u1'])).toBe(false);
    expect(isOfflineCacheable(['hub'])).toBe(false);
    expect(isOfflineCacheable(['hub', 'upcoming-events-for-member'])).toBe(false);
  });

  it('expires each query on its own clock', async () => {
    vi.setSystemTime(Date.UTC(2026, 10, 24, 12));
    const a = new QueryClient();
    const stop = persistPublicQueries(a);
    a.setQueryData(['daily-yoruba-word'], { word: 'old' }, { updatedAt: Date.now() - OFFLINE_MAX_AGE_MS - 60_000 });
    a.setQueryData(['hub', 'upcoming-events'], [{ id: 'e1' }]); // fresh
    await vi.advanceTimersByTimeAsync(1100);
    stop();
    const b = new QueryClient();
    persistPublicQueries(b);
    expect(b.getQueryData(['daily-yoruba-word'])).toBeUndefined(); // too old, even though the cache was just saved
    expect(b.getQueryData(['hub', 'upcoming-events'])).toEqual([{ id: 'e1' }]);
  });
});
