/**
 * Share sheet. Uses the system share sheet where the web view supports it
 * (iOS WKWebView, most mobile browsers); otherwise copies the link.
 * A Capacitor Share plugin can replace the native branch later without
 * changing callers (Android WebView has no navigator.share).
 */
import type { CapabilityResult } from './types';

export interface ShareContent {
  title: string;
  text?: string;
  url: string;
}

export type ShareOutcome = 'shared' | 'copied';

export async function shareContent(content: ShareContent): Promise<CapabilityResult<ShareOutcome>> {
  // `navigator` is used directly (never aliased): the telemetry guard only allows it as a member base.
  const hasNavigator = typeof navigator !== 'undefined';
  if (hasNavigator && navigator.share) {
    try {
      await navigator.share(content);
      return { status: 'ok', value: 'shared' };
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return { status: 'cancelled' };
      // fall through to copying
    }
  }
  if (hasNavigator && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(content.url);
      return { status: 'ok', value: 'copied' };
    } catch {
      return { status: 'error', message: 'Could not copy the link' };
    }
  }
  return { status: 'unsupported' };
}
