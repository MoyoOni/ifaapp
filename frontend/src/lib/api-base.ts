import { Capacitor } from '@capacitor/core';

/**
 * The ONE place the API root is defined. Everything that calls the backend
 * builds its URL from here — never hardcode '/api' elsewhere.
 *
 * - Web (dev and production): always '/api' — relative, same origin; Vite proxies
 *   it in dev, CloudFront routes it in production. VITE_API_URL is deliberately
 *   ignored here: the production image build sets it to https://iluase.com/api
 *   (frontend/Dockerfile.production), and honouring it would turn every call from
 *   www.iluase.com into a cross-origin request.
 * - Capacitor app: must be absolute, because the app runs from capacitor://localhost
 *   (iOS) or https://localhost (Android). Build with VITE_API_URL=https://iluase.com/api
 *   (a shell env var overrides .env files). A native build WITHOUT a usable address
 *   fails closed: it never falls back to '/api' (that would hit the app's own bundled
 *   files); main.tsx shows the configuration-error screen instead.
 */

export class ApiConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiConfigError';
  }
}

/** Loopback / emulator-host addresses. Never valid in a native production build. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '10.0.2.2']);

/**
 * @param allowLocalDev  true only in a `vite` dev build: then (and only then) the
 *   allowlisted local hosts above are accepted, over http or https. Any other host
 *   still has to be https — this never relaxes validation for external addresses.
 */
export function resolveApiBase(isNative: boolean, configured: string | undefined, allowLocalDev = false): string {
  if (!isNative) return '/api';
  const value = (configured || '').trim().replace(/\/+$/, '');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ApiConfigError(`The app was built without an absolute VITE_API_URL (got "${value || 'nothing'}").`);
  }
  // Every caller appends backend paths to this root, so it must end in exactly /api
  // (https://iluase.com alone would send /auth/login to the wrong place).
  if (url.username || url.password || url.search || url.hash || value.includes('?') || value.includes('#')) {
    throw new ApiConfigError(`VITE_API_URL must not contain credentials, a query string or a fragment ("${value}").`);
  }
  if (url.pathname !== '/api') {
    throw new ApiConfigError(`VITE_API_URL must end in /api, e.g. https://iluase.com/api (got "${value}").`);
  }
  if (LOCAL_HOSTS.has(url.hostname)) {
    if (allowLocalDev && (url.protocol === 'http:' || url.protocol === 'https:')) return value;
    throw new ApiConfigError(`VITE_API_URL points at a local address ("${value}"), which a built app cannot reach.`);
  }
  if (url.protocol !== 'https:') {
    throw new ApiConfigError(`VITE_API_URL must use https ("${value}").`);
  }
  return value;
}

let configError: string | null = null;

/** Set when the native app was built without a usable API address; main.tsx shows it before mounting. */
export function apiConfigError(): string | null {
  return configError;
}

export const API_BASE_URL: string = (() => {
  try {
    return resolveApiBase(Capacitor.isNativePlatform(), import.meta.env.VITE_API_URL, import.meta.env.DEV);
  } catch (e) {
    configError = (e as Error).message;
    // Reserved TLD: any request fails instead of reaching the WebView's own files.
    return 'https://api-not-configured.invalid/api';
  }
})();

/** Absolute-or-relative URL for a backend path, e.g. apiUrl('/auth/refresh'). */
export function apiUrl(path: string): string {
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}
