/**
 * Push payload contract (native app audit NT-03).
 *
 * One message shape for iOS (APNs via FCM), Android and web push:
 *   - data.link        safe in-app path the app opens on tap (lib/native/links.ts re-validates)
 *   - data.category    community | events | orders | account | private
 *   - android channel  per category (created by the app), so members can mute one kind
 *   - aps.badge        the member's unread count; aps thread-id groups by category
 *   - private kinds    (messages, consultations, guidance) never put their content on
 *                      a lock screen: generic title/body, details only in the app
 *   - FAIL CLOSED      unknown types are private; the data payload carries ONLY the
 *                      fields below (never caller-supplied data, which could hold
 *                      personal content and is readable by anything handling the push)
 */
import type * as admin from 'firebase-admin';

export type PushCategory = 'community' | 'events' | 'orders' | 'account' | 'private';

export const ANDROID_CHANNELS: Record<PushCategory, { id: string; name: string }> = {
  community: { id: 'community', name: 'Community' },
  events: { id: 'events', name: 'Events & reminders' },
  orders: { id: 'orders', name: 'Orders & payments' },
  account: { id: 'account', name: 'Account & security' },
  private: { id: 'private', name: 'Private updates' },
};

const BY_TYPE: Record<string, PushCategory> = {
  FORUM_REPLY: 'community',
  MENTION: 'community',
  TEMPLE: 'community',
  ORDER: 'orders',
  PAYMENT: 'orders',
  LOW_STOCK: 'orders',
  REVIEW_RECEIVED: 'orders',
  VERIFICATION: 'account',
  DISPUTE: 'account',
  SYSTEM: 'account',
  // Spiritual and personal matters: never shown on a lock screen.
  MESSAGE: 'private',
  APPOINTMENT: 'private',
  GUIDANCE_PLAN: 'private',
  REVIEW_REQUEST: 'private',
};

/** Unknown or missing types are private: a new personal notification type can't leak by default. */
export function pushCategoryFor(type: string | undefined): PushCategory {
  return (type && BY_TYPE[type]) || 'private';
}

/**
 * Types whose notification may show an image (e.g. a temple photo).
 * Explicit, deliberately small allow-list: private, account and unknown types
 * never carry an image — a picture on a lock screen can reveal as much as text.
 * MENTION, ORDER and LOW_STOCK are excluded for this release: a mention can
 * reveal personal activity, and order/stock images reveal business information.
 * Add a type only once its notification privacy is established.
 */
export const IMAGE_ALLOWED_TYPES: ReadonlySet<string> = new Set(['TEMPLE', 'FORUM_REPLY']);

export function allowedImageUrl(type: string | undefined, imageUrl: unknown): string | undefined {
  if (!type || !IMAGE_ALLOWED_TYPES.has(type) || typeof imageUrl !== 'string') return undefined;
  return /^https:\/\/[^\s"'<>]+$/.test(imageUrl) ? imageUrl : undefined;
}

/** Paused features never become a tap destination (owner decisions OD-4/OD-5). */
const PAUSED = [/^\/messages(\/|$)/, /^\/booking(\/|$)/, /^\/client\/consultations(\/|$)/, /^\/consultations(\/|$)/];

/** Only a relative in-app path may travel in a notification. Anything else opens the notification list. */
export function safeLink(raw: unknown): string {
  if (typeof raw !== 'string') return '/notifications';
  const link = raw.trim();
  if (!link.startsWith('/') || link.startsWith('//') || /[\s<>"'\\]/.test(link) || link.length > 300) return '/notifications';
  if (PAUSED.some((re) => re.test(link))) return '/notifications';
  return link;
}

export interface PushContent {
  tokens: string[];
  type?: string;
  title: string;
  body: string;
  link?: unknown;
  notificationId?: string;
  badge?: number;
  priority?: 'low' | 'normal' | 'high';
  imageUrl?: string;
}

export function buildMulticast(c: PushContent): admin.messaging.MulticastMessage {
  const category = pushCategoryFor(c.type);
  const isPrivate = category === 'private';
  const title = isPrivate ? 'Ìlú Àṣẹ' : c.title;
  const body = isPrivate ? 'You have a new private update. Open the app to read it.' : c.body;
  const link = safeLink(c.link);
  const image = isPrivate ? undefined : allowedImageUrl(c.type, c.imageUrl);
  // The only data that travels: what the app needs to route the tap.
  const data: Record<string, string> = {
    link,
    category,
    ...(c.notificationId ? { notificationId: c.notificationId } : {}),
  };
  return {
    tokens: c.tokens,
    notification: { title, body, ...(image ? { imageUrl: image } : {}) },
    data,
    android: {
      priority: c.priority === 'high' ? 'high' : 'normal',
      collapseKey: category,
      notification: {
        channelId: ANDROID_CHANNELS[category].id,
        tag: c.notificationId,
        visibility: isPrivate ? 'private' : 'public',
      },
    },
    apns: {
      payload: {
        aps: {
          ...(typeof c.badge === 'number' ? { badge: Math.max(0, Math.min(c.badge, 999)) } : {}),
          threadId: category,
          category,
          sound: 'default',
        },
      },
    },
    webpush: {
      notification: { icon: '/icons/icon-192x192.png', badge: '/icons/badge-72x72.png' },
      fcmOptions: { link },
    },
  };
}
