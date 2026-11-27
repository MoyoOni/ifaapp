/**
 * NativeHome (UX-04) against the real API response shapes it reads:
 *   GET /recommendations/daily-word/yoruba      → { id, word, pronunciation, definition }
 *   GET /events/user/:id/registrations          → [{ id, status, event: { id, title, slug, startDate, … } }]
 *   GET /mentorship/bookings                    → [{ id, status, sessionsTotal, sessionsHeld, offering, babalawo }]
 *   GET /temples/followed/all                   → [temple]          (TempleFollow → temple)
 *   GET /circles/user/:id                       → [{ circle }] or [circle]
 *   GET /academy/enrollments                    → [{ id, progress, completedAt, course: { id, title } }]
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const get = vi.fn();
vi.mock('@/lib/api', () => ({ default: { get: (url: string, cfg?: unknown) => get(url, cfg) } }));
vi.mock('@/lib/native', () => ({ tapHaptic: vi.fn() }));
vi.mock('@/shared/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'u1', role: 'CLIENT', name: 'Adéwálé Ọ̀ṣun' }, isAuthenticated: true }) }));
vi.mock('@/shared/hooks/use-daily-odu', () => ({ useDailyOdu: () => ({ displayString: 'Ogbè Méjì — the light of beginnings' }) }));

import { NativeHome } from './native-home';

const inDays = (d: number) => new Date(Date.now() + d * 86400_000).toISOString();
const ev = (id: string, title: string, start: string) => ({ id, title, slug: `${id}-slug`, startDate: start, location: 'Ilé-Ifẹ̀', locationType: 'PHYSICAL' });

type Routes = Record<string, unknown | Error>;
function serve(routes: Routes) {
  get.mockImplementation(async (url: string) => {
    const key = Object.keys(routes).find((k) => url === k);
    if (!key) throw new Error(`unexpected GET ${url}`);
    const v = routes[key];
    if (v instanceof Error) throw v;
    return { data: v };
  });
}
const full: Routes = {
  '/recommendations/daily-word/yoruba': { id: 'w1', word: 'Àṣẹ', pronunciation: 'ah-sheh', definition: 'Power; so be it' },
  '/events/user/u1/registrations': [
    { id: 'r1', status: 'REGISTERED', event: ev('later', 'Ọdún Ifá gathering', inDays(9)) },
    { id: 'r2', status: 'REGISTERED', event: ev('soon', 'Ẹbọ teaching', inDays(2)) },
    { id: 'r3', status: 'CANCELLED', event: ev('cancelled', 'Cancelled thing', inDays(1)) },
    { id: 'r4', status: 'REGISTERED', event: ev('past', 'Past thing', inDays(-3)) },
  ],
  '/mentorship/bookings': [{ id: 'm1', status: 'PAID', sessionsTotal: 4, sessionsHeld: 1, offering: { id: 'o1', name: 'Odù study' }, babalawo: { name: 'Bàbá Fálànà' } }],
  '/temples/followed/all': [{ id: 't1', name: 'Ilé Ọ̀rúnmìlà', slug: 'ile-orunmila', city: 'Lagos' }],
  '/circles/user/u1': [{ circle: { id: 'c1', name: 'Grief circle', slug: 'grief' } }],
  '/academy/enrollments': [
    { id: 'e1', progress: 40, completedAt: null, course: { id: 'k1', title: 'Foundations of Ifá' } },
    { id: 'e2', progress: 100, completedAt: inDays(-5), course: { id: 'k2', title: 'Finished course' } },
  ],
};

function renderHome() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <NativeHome />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('NativeHome (UX-04)', () => {
  beforeEach(() => {
    get.mockReset(); // braces: a returned function would be run as a cleanup hook
  });

  it('renders every section from the real response shapes', async () => {
    serve(full);
    renderHome();
    expect(screen.getByText(/Adéwálé$/)).toBeInTheDocument(); // greeting uses the first name only
    expect(await screen.findByText('Àṣẹ')).toBeInTheDocument();
    expect(screen.getByText(/Ogbè Méjì/)).toBeInTheDocument();
    // Next up = the soonest upcoming, not-cancelled registration.
    expect(await screen.findByText('Ẹbọ teaching')).toBeInTheDocument();
    expect(screen.queryByText('Cancelled thing')).toBeNull();
    expect(screen.queryByText('Past thing')).toBeNull();
    expect(screen.queryByText('Ọdún Ifá gathering')).toBeNull();
    // Community: followed temple + circle (membership shape unwrapped).
    expect(await screen.findByRole('link', { name: /Ilé Ọ̀rúnmìlà/ })).toHaveAttribute('href', '/temples/ile-orunmila');
    expect(screen.getByRole('link', { name: /Grief circle/ })).toHaveAttribute('href', '/circles/grief');
    // Learning: in-progress only.
    expect(await screen.findByRole('link', { name: /Foundations of Ifá/ })).toHaveAttribute('href', '/academy/learn/e1');
    expect(screen.queryByText('Finished course')).toBeNull();
  });

  it('falls back to an active mentorship when there is no upcoming event', async () => {
    serve({ ...full, '/events/user/u1/registrations': [] });
    renderHome();
    expect(await screen.findByRole('link', { name: /Odù study/ })).toHaveAttribute('href', '/mentorship');
    expect(screen.getByText(/1 of 4 sessions with Bàbá Fálànà/)).toBeInTheDocument();
  });

  it('hides sections that have nothing real to show', async () => {
    serve({
      '/recommendations/daily-word/yoruba': new Error('down'),
      '/events/user/u1/registrations': [],
      '/mentorship/bookings': [],
      '/temples/followed/all': [],
      '/circles/user/u1': [],
      '/academy/enrollments': [],
    });
    renderHome();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(6));
    await waitFor(() => expect(screen.queryByLabelText('Loading')).toBeNull());
    expect(screen.queryByText('Next up')).toBeNull();
    expect(screen.queryByText('Your community')).toBeNull();
    expect(screen.queryByText('Continue learning')).toBeNull();
    expect(screen.getByText('Shortcuts')).toBeInTheDocument(); // always available
    expect(screen.getByText(/Ogbè Méjì/)).toBeInTheDocument(); // Odù is computed locally
  });

  it('shows a loading state, then an error with retry when community data fails', async () => {
    let fail = true;
    get.mockImplementation(async (url: string) => {
      if (url === '/temples/followed/all' || url === '/circles/user/u1') {
        if (fail) throw new Error('offline');
        return { data: url.startsWith('/temples') ? [{ id: 't1', name: 'Ilé Ọ̀rúnmìlà', slug: 'ile-orunmila' }] : [] };
      }
      return { data: [] };
    });
    renderHome();
    expect(screen.getByLabelText('Loading')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(/Couldn’t load/);
    fail = false;
    screen.getByRole('button', { name: 'Try again' }).click();
    expect(await screen.findByRole('link', { name: /Ilé Ọ̀rúnmìlà/ })).toBeInTheDocument();
  });

  it('is only routed for members; other roles keep their dashboards', () => {
    const app = readFileSync(resolve(__dirname, '../../App.tsx'), 'utf8');
    const block = app.slice(app.indexOf('path="/app/home"'), app.indexOf('path="/app/home"') + 400);
    expect(block).toMatch(/allowedRoles=\{\['CLIENT'\]/);
  });
});
