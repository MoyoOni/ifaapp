/**
 * Native shell behaviour for the Capacitor iOS/Android app.
 *
 * Every export is a no-op on the website (Capacitor.isNativePlatform() is
 * false in a browser), so callers never need their own platform checks.
 */
import { App } from '@capacitor/app';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Keyboard } from '@capacitor/keyboard';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { logger } from '@/shared/utils/logger';
import { isNativeApp, currentPlatform } from './platform';
import { initDeepLinks } from './links';
import { initReminderTaps } from './reminders';
import { tokenStore } from '@/lib/token-store';
import { PushNotifications } from '@capacitor/push-notifications';

export { isNativeApp };

/**
 * The app shell can take over the Android back button (tab stacks, open
 * sheets). The handler returns true when it handled the press.
 */
type BackHandler = () => boolean;
let backHandler: BackHandler | null = null;
export function setBackHandler(h: BackHandler | null): void {
  backHandler = h;
}

/** Light tap for navigation (tab changes); medium for confirming an action. */
export function tapHaptic(strength: 'light' | 'medium' = 'light'): void {
  if (!isNativeApp) return;
  Haptics.impact({ style: strength === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light }).catch(() => {});
}

/**
 * Hide the native splash once the first real screen has content, instead of
 * revealing the white route-loading spinner. capacitor.config.ts also auto-hides
 * it after 3s natively, so a JS failure can never leave the splash up forever.
 */
function hideSplashWhenContentReady(): void {
  const started = Date.now();
  const check = () => {
    const main = document.getElementById('main-content');
    const hasContent = !!main && (main.textContent ?? '').trim().length > 0;
    if (hasContent || Date.now() - started > 3000) {
      SplashScreen.hide().catch(() => {});
      return;
    }
    requestAnimationFrame(check);
  };
  requestAnimationFrame(check);
}

function syncStatusBarWithTheme(): void {
  // Style.Dark = light text (for dark backgrounds); Style.Light = dark text.
  const apply = () => {
    const dark = document.documentElement.classList.contains('dark');
    StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {});
  };
  apply();
  new MutationObserver(apply).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class'],
  });
}

/**
 * Android notification channels (one per kind, so members can mute one in
 * system settings). Ids match backend notifications/push/push-payload.ts.
 * Creating a channel shows nothing and needs no permission.
 */
export const NOTIFICATION_CHANNELS = [
  { id: 'community', name: 'Community', importance: 3 },
  { id: 'events', name: 'Events & reminders', importance: 4 },
  { id: 'orders', name: 'Orders & payments', importance: 3 },
  { id: 'account', name: 'Account & security', importance: 4 },
  { id: 'private', name: 'Private updates', importance: 3 },
] as const;

function ensureNotificationChannels(): void {
  if (currentPlatform() !== 'android') return;
  for (const c of NOTIFICATION_CHANNELS) {
    PushNotifications.createChannel({ id: c.id, name: c.name, importance: c.importance, visibility: c.id === 'private' ? 0 : 1 }).catch(() => {});
  }
}

/** Call once at startup, after the React tree is mounted. */
export function initNativeShell(): void {
  if (!isNativeApp) return;
  // Lets CSS apply platform-only rules (Android edge-to-edge insets, index.css).
  document.documentElement.classList.add(`platform-${currentPlatform()}`);
  try {
    // Android hardware back: the app shell decides first (close a sheet, pop the
    // tab's stack, go to Home); otherwise go back in history; leave the app only
    // at the root.
    App.addListener('backButton', ({ canGoBack }) => {
      if (backHandler?.()) return;
      if (canGoBack) window.history.back();
      else App.exitApp();
    });

    initDeepLinks();
    // The session is loaded before the first render, so this already knows who is signed in when a tap opens the app.
    initReminderTaps(() => tokenStore.getClaims()?.userId);
    ensureNotificationChannels();

    // Keep the focused field visible when the on-screen keyboard opens.
    Keyboard.addListener('keyboardDidShow', () => {
      const focused = document.activeElement as HTMLElement | null;
      focused?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    });

    syncStatusBarWithTheme();
    hideSplashWhenContentReady();
  } catch (err) {
    logger.warn('[native] shell init failed', err);
    SplashScreen.hide().catch(() => {});
  }
}
