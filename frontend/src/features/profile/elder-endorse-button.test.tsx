import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UserRole } from '@common';

const apiGet = vi.fn();
vi.mock('@/lib/api', () => ({ default: { get: (...a: unknown[]) => apiGet(...a), post: vi.fn(), delete: vi.fn() } }));
vi.mock('@/shared/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'viewer-1' } }) }));
vi.mock('@/shared/components/toast', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));

import { ElderEndorseButton } from './public-profile-view';

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
// The sentinel shares the React tree: if a render error tears the tree down, it disappears too. (React 19 reports
// render errors rather than throwing them out of rerender(), so "no button" alone would not prove anything.)
const ui = (qc: QueryClient, viewerRole?: string) => (
  <QueryClientProvider client={qc}>
    <p>profile still here</p>
    <ElderEndorseButton userId="u2" viewerRole={viewerRole} />
  </QueryClientProvider>
);

beforeEach(() => apiGet.mockReset().mockResolvedValue({ data: [] }));

// The button used to return early before its hooks (rules-of-hooks). These pin the behaviour across viewer-role
// changes, now with a stable hook order.
describe('ElderEndorseButton', () => {
  it('survives the viewer role going away (logout while viewing a profile)', async () => {
    const qc = client();
    const { rerender } = render(ui(qc, UserRole.BABALAWO));
    await screen.findByRole('button', { name: /Elder Endorsement/ });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      rerender(ui(qc, undefined));
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.getByText('profile still here')).toBeInTheDocument();
    } finally {
      errors.mockRestore();
    }
  });

  it('shows the button once the viewer role arrives', async () => {
    const qc = client();
    const { rerender } = render(ui(qc));
    expect(screen.queryByRole('button')).toBeNull();
    rerender(ui(qc, UserRole.BABALAWO));
    expect(await screen.findByRole('button', { name: /Elder Endorsement/ })).toBeInTheDocument();
  });

  it('does not fetch endorsements for a viewer who cannot endorse', () => {
    render(ui(client(), UserRole.CLIENT));
    expect(apiGet).not.toHaveBeenCalled();
  });
});
