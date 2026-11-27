import { initializeApp, getApps } from 'firebase/app';
import { getMessaging, getToken, onMessage, type Messaging } from 'firebase/messaging';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { Device } from '@capacitor/device';
import api from './api';
import { tokenStore } from './token-store';
import { check as checkPermission, request as requestPermission } from './native/permissions';
import { apiPlatform } from './native/platform';
import { emitAppLink } from './native/links';
import { logger } from '@/shared/utils/logger';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

const isConfigured = !!(
  firebaseConfig.apiKey &&
  firebaseConfig.projectId &&
  firebaseConfig.messagingSenderId
);

let messaging: Messaging | null = null;

function getFirebaseMessaging(): Messaging | null {
  if (!isConfigured) return null;
  if (!('serviceWorker' in navigator)) return null;

  try {
    const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
    return getMessaging(app);
  } catch {
    return null;
  }
}

const NATIVE_TOKEN_KEY = 'push_device_token';

/**
 * On iOS, @capacitor/push-notifications yields the raw APNs device token
 * (64 hex chars). The backend sends through FCM only, which can't use it, so
 * registering it would store a token no notification can ever reach. iOS push
 * needs an FCM token from the Firebase iOS SDK (audit OD-9 / NT-01:
 * @capacitor-firebase/messaging) — until then iOS tokens of this shape are not
 * registered. Android tokens from this plugin are already FCM tokens.
 */
export function isRawApnsToken(token: string): boolean {
  return /^[0-9a-f]{64}$/i.test(token);
}

/**
 * Native push (iOS/Android). `prompt` decides whether the OS permission dialog
 * may be shown: only a member's own action may pass true (audit NF-06); login
 * and app start only re-sync a permission that was already granted.
 */
async function registerNativePush(prompt: boolean): Promise<boolean> {
  // Native push is off until Firebase is configured for the app (google-services.json /
  // APNs): PushNotifications.register() without it crashes Android natively, past any catch.
  if (import.meta.env.VITE_PUSH_ENABLED !== 'true') return false;

  try {
    const state = prompt ? await requestPermission('notifications') : await checkPermission('notifications');
    if (state !== 'granted') return false;

    // Called on every login — clear prior listeners first so they don't stack
    await PushNotifications.removeAllListeners();

    PushNotifications.addListener('registration', async (token) => {
      if (apiPlatform() === 'IOS' && isRawApnsToken(token.value)) {
        logger.warn('[push] iOS returned an APNs token; not registered until the Firebase iOS integration is in place (NT-01)');
        return;
      }
      const deviceInfo = await Device.getInfo();
      localStorage.setItem(NATIVE_TOKEN_KEY, token.value); // a device identifier, not a credential
      await api.post('/notifications/register-device-token', {
        token: token.value,
        platform: apiPlatform(), // the API accepts IOS | ANDROID | WEB (was lowercase: every native registration failed validation)
        deviceType: `${deviceInfo.model} (${deviceInfo.operatingSystem} ${deviceInfo.osVersion})`,
      });
    });

    // Tapping a notification opens the screen it is about (payload `data.link`, or legacy `clickAction`).
    PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      const data = (action.notification?.data ?? {}) as Record<string, string>;
      const target = data.link || data.deepLink || data.clickAction;
      if (target) emitAppLink(target);
    });

    PushNotifications.addListener('registrationError', (error) => {
      logger.warn('[push] native registration error', error);
    });

    await PushNotifications.register();
    return true;
  } catch (err) {
    logger.warn('[push] failed to register native push', err);
    return false;
  }
}

/** Web push via the FCM service worker. Same `prompt` rule as native. */
async function registerWebPush(prompt: boolean): Promise<boolean> {
  if (!isConfigured || typeof Notification === 'undefined') return false;

  try {
    const state = prompt ? await requestPermission('notifications') : await checkPermission('notifications');
    if (state !== 'granted') return false;

    const sw = await navigator.serviceWorker.register('/firebase-messaging-sw.js', { scope: '/' });
    messaging = getFirebaseMessaging();
    if (!messaging) return false;

    const token = await getToken(messaging, {
      vapidKey: import.meta.env.VITE_FIREBASE_VAPID_KEY,
      serviceWorkerRegistration: sw,
    });

    if (token) {
      await api.post('/notifications/register-device-token', {
        token,
        platform: 'WEB',
        deviceType: navigator.userAgent,
      });

      localStorage.setItem('fcm_token', token);
    }
    return !!token;
  } catch (err) {
    // Never break the app — push is non-critical
    logger.warn('[FCM] Failed to register push notifications:', err);
    return false;
  }
}

/**
 * Re-register this device for push IF the member already allowed notifications.
 * Never shows a permission prompt — safe to call on every login and app start.
 */
export async function registerPushNotifications(): Promise<void> {
  if (Capacitor.isNativePlatform()) await registerNativePush(false);
  else await registerWebPush(false);
}

/**
 * Ask for notification permission and register. Call ONLY from a member's own
 * action (e.g. "Turn on notifications", "Remind me"), after explaining why.
 * Resolves true when this device is now registered.
 */
export async function requestPushNotifications(): Promise<boolean> {
  return Capacitor.isNativePlatform() ? registerNativePush(true) : registerWebPush(true);
}

/**
 * Deregister this device's push token on logout. The access token is captured
 * synchronously, before the caller clears the session: the request is sent a
 * tick later, and without it the API answers 401 and the device keeps
 * receiving the member's notifications.
 */
export async function deregisterPushNotifications(): Promise<void> {
  const key = Capacitor.isNativePlatform() ? NATIVE_TOKEN_KEY : 'fcm_token';
  const token = localStorage.getItem(key);
  if (!token) return;
  const accessToken = tokenStore.getAccessToken();
  localStorage.removeItem(key);
  try {
    await api.post(
      '/notifications/deregister-device-token',
      { token },
      accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : undefined,
    );
  } catch {
    // non-critical: the server also deactivates tokens FCM reports as invalid
  }
}

/**
 * Listen for foreground push messages and show a browser notification.
 */
export function onForegroundMessage(callback: (payload: { title: string; body: string; data?: Record<string, string> }) => void): () => void {
  if (Capacitor.isNativePlatform()) {
    // On native platforms, push notifications are handled by the native plugin
    // This function is mainly for web browsers
    return () => {};
  }

  if (!messaging) {
    messaging = getFirebaseMessaging();
  }
  if (!messaging) return () => {};

  const unsub = onMessage(messaging, (payload) => {
    const title = payload.notification?.title ?? 'Ìlú Àṣẹ';
    const body = payload.notification?.body ?? '';
    const data = payload.data as Record<string, string> | undefined;
    callback({ title, body, data });
  });

  return unsub;
}