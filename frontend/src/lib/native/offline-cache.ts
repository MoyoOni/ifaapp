/**
 * Offline read cache (audit DS-04, owner decision OD-10): an ALLOWLIST of
 * public, non-personal queries is kept on the device so the app opens with
 * something useful offline. Nothing personal (registrations, wallet, orders,
 * messages, profile) and nothing writeable — no offline payments or admin.
 * Uses TanStack Query's own dehydrate/hydrate (no extra dependency).
 */
import { dehydrate, hydrate, type QueryClient, type Query } from '@tanstack/react-query';

const KEY = 'offline-cache:v1';
/** Discard anything older than this on startup. */
export const OFFLINE_MAX_AGE_MS = 24 * 60 * 60_000;

/**
 * EXACT query keys that are public and safe to keep on the device. Exact
 * match on purpose: a future `['daily-yoruba-word', userId]` or similar
 * personalised query must never be admitted by sharing a prefix.
 */
export const OFFLINE_ALLOWLIST: ReadonlyArray<ReadonlyArray<string>> = [
  ['daily-yoruba-word'],
  ['hub', 'upcoming-events'],
];

export function isOfflineCacheable(queryKey: readonly unknown[]): boolean {
  return OFFLINE_ALLOWLIST.some((allowed) => allowed.length === queryKey.length && allowed.every((part, i) => queryKey[i] === part));
}

interface Stored {
  savedAt: number;
  state: ReturnType<typeof dehydrate>;
}

/** Restore saved public queries (if fresh) and keep saving them. Returns a stop function. */
export function persistPublicQueries(client: QueryClient, storage: Storage = localStorage, now = () => Date.now()): () => void {
  try {
    const raw = storage.getItem(KEY);
    if (raw) {
      const stored = JSON.parse(raw) as Stored;
      // Each query expires on its own (from when its data was fetched), and is
      // re-checked against the allow-list in case the list changed since.
      const fresh = stored.state.queries.filter(
        (q) => now() - q.state.dataUpdatedAt < OFFLINE_MAX_AGE_MS && isOfflineCacheable(q.queryKey),
      );
      if (fresh.length) hydrate(client, { ...stored.state, queries: fresh, mutations: [] });
      if (!fresh.length) storage.removeItem(KEY);
      else if (fresh.length !== stored.state.queries.length) {
        storage.setItem(KEY, JSON.stringify({ savedAt: stored.savedAt, state: { ...stored.state, queries: fresh, mutations: [] } }));
      }
    }
  } catch {
    try {
      storage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        const state = dehydrate(client, {
          shouldDehydrateQuery: (q: Query) => q.state.status === 'success' && isOfflineCacheable(q.queryKey),
        });
        storage.setItem(KEY, JSON.stringify({ savedAt: now(), state } satisfies Stored));
      } catch {
        /* storage full or unavailable: the cache is a convenience */
      }
    }, 1000);
  };
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type === 'updated' && isOfflineCacheable(event.query.queryKey)) save();
  });
  return () => {
    clearTimeout(timer);
    unsubscribe();
  };
}
