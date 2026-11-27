import { isNativeApp } from '@/lib/native';

/**
 * Whether the native app shell renders (audit OD-6: native app only; the
 * website keeps its own navigation). In a development build only, it can be
 * previewed in a browser with localStorage `native_shell_preview = '1'` —
 * `import.meta.env.DEV` is statically false in production builds, so that
 * flag can never affect the real website.
 */
export function shouldUseNativeShell(): boolean {
  if (isNativeApp) return true;
  if (!import.meta.env.DEV) return false;
  try {
    return localStorage.getItem('native_shell_preview') === '1';
  } catch {
    return false;
  }
}
