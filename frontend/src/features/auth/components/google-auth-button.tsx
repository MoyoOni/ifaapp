import React, { useState } from 'react';
import { GoogleLogin, GoogleOAuthProvider, type CredentialResponse } from '@react-oauth/google';
import { Loader2 } from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/shared/hooks/use-auth';
import { logger } from '@/shared/utils/logger';
import { mapAuthUserToUser } from '@/types/api/mappers/auth.mapper';
import type { AuthResponse } from '@/types/api/auth';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

interface GoogleAuthButtonProps {
  onSuccess?: () => void;
  onError?: (error: string) => void;
  label?: string;
}

/**
 * Inner component — only rendered when Google Client ID is configured.
 * Keeps GoogleLogin away from renders where clientId is empty.
 *
 * Uses the ID-token flow (GoogleLogin's `credential` field, a signed JWT)
 * rather than useGoogleLogin's implicit/auth-code flows, which only yield an
 * opaque access token. The backend's /auth/google/token verifies the token
 * via Google's verifyIdToken (OAuth2Client) -- that call only accepts a real
 * ID token, so sending it an access token always failed with
 * "Invalid Google token" regardless of configuration.
 */
const GoogleLoginButton: React.FC<GoogleAuthButtonProps> = ({ onSuccess, onError, label }) => {
  const { setUser, setTokenCheck } = useAuth();
  const [isLoading, setIsLoading] = useState(false);

  const handleSuccess = async (credentialResponse: CredentialResponse) => {
    if (!credentialResponse.credential) {
      onError?.('Google sign-in did not return a credential');
      return;
    }
    setIsLoading(true);
    try {
      const response = await api.post<AuthResponse>('/auth/google/token', {
        credential: credentialResponse.credential,
      });

      const { user, accessToken, refreshToken } = response.data;
      const mappedUser = mapAuthUserToUser(user);
      localStorage.setItem('accessToken', accessToken);
      localStorage.setItem('refreshToken', refreshToken);
      localStorage.setItem('userId', mappedUser.id);
      // Every other auth entry point (login/register/quickAccess) sets both
      // of these together -- this one only set `user`, leaving
      // `isAuthenticated` (and the GET /users/:id query it gates) stuck
      // false until a manual refresh re-synced it from localStorage. That's
      // the "need to refresh before redirect" bug reported after Google
      // sign-in/sign-up.
      setTokenCheck(true);
      setUser(mappedUser);
      onSuccess?.();
    } catch (err: unknown) {
      // The server's reason (e.g. the address already has an account), as the login form shows it. err.message alone
      // is only "Request failed with status code 409".
      const reason = (err as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
      const message = typeof reason === 'string' ? reason : err instanceof Error ? err.message : 'Google sign-in failed';
      logger.error('Google auth failed:', err);
      onError?.(message);
    } finally {
      setIsLoading(false);
    }
  };

  if (isLoading) {
    return (
      <div className="w-full flex items-center justify-center gap-3 py-3.5 px-4 bg-card border border-border rounded-2xl text-foreground font-semibold">
        <Loader2 size={20} className="animate-spin text-muted-foreground" />
        <span>Signing in…</span>
      </div>
    );
  }

  return (
    <div className="w-full flex justify-center [&>div]:w-full">
      <GoogleLogin
        onSuccess={handleSuccess}
        onError={() => {
          logger.error('Google login error');
          onError?.('Google sign-in was cancelled or failed');
        }}
        text={label?.toLowerCase().includes('sign up') ? 'signup_with' : 'continue_with'}
        shape="pill"
        width="100%"
      />
    </div>
  );
};

/**
 * Public component — safe to render anywhere.
 * Shows nothing if Google Client ID is not configured.
 */
const GoogleAuthButton: React.FC<GoogleAuthButtonProps> = (props) => {
  if (!GOOGLE_CLIENT_ID) return null;
  // The provider loads Google's ~100KB (gzipped) sign-in script. It wrapped
  // the whole app in main.tsx, so every page -- the landing page included --
  // downloaded it; now only pages showing this button do.
  return (
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <GoogleLoginButton {...props} />
    </GoogleOAuthProvider>
  );
};

export default GoogleAuthButton;
