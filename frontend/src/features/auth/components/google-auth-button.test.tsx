import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client-id');
const post = vi.fn();
vi.mock('@/lib/api', () => ({ default: { post: (...a: unknown[]) => post(...a) } }));
vi.mock('@/shared/hooks/use-auth', () => ({ useAuth: () => ({ setUser: vi.fn(), setTokenCheck: vi.fn() }) }));
vi.mock('@react-oauth/google', () => ({
  GoogleOAuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  GoogleLogin: ({ onSuccess }: { onSuccess: (r: { credential: string }) => void }) => (
    <button type="button" onClick={() => onSuccess({ credential: 'google-id-token' })}>google</button>
  ),
}));

const signIn = async (error: unknown) => {
  post.mockRejectedValue(error);
  const onError = vi.fn();
  const onSuccess = vi.fn();
  const { default: GoogleAuthButton } = await import('./google-auth-button');
  render(<GoogleAuthButton onError={onError} onSuccess={onSuccess} />);
  fireEvent.click(screen.getByText('google'));
  await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
  expect(onSuccess).not.toHaveBeenCalled();
  return onError.mock.calls[0][0] as string;
};

describe('Google sign-in button', () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows the server's reason when the address already has an account", async () => {
    const error = Object.assign(new Error('Request failed with status code 409'), { response: { status: 409, data: { message: 'An account with this email address already exists.' } } });
    expect(await signIn(error)).toBe('An account with this email address already exists.');
  });

  it('falls back to the error text when the server gave no reason', async () => {
    expect(await signIn(new Error('Network Error'))).toBe('Network Error');
  });
});
