/**
 * One permission model for every capability (audit §7).
 *
 * Rule: ask only when the member invokes the feature, after an in-app
 * explanation (PermissionPrimer). Nothing here is ever called at launch or login.
 */
import { PushNotifications } from '@capacitor/push-notifications';
import { Camera } from '@capacitor/camera';
import { isNativeApp } from './platform';
import type { PermissionOutcome } from './types';

export type PermissionKind = 'notifications' | 'camera' | 'photos' | 'microphone' | 'location' | 'calendar';

/** Map a Capacitor PermissionState ('granted' | 'denied' | 'prompt' | 'prompt-with-rationale' | 'limited'). */
export function fromCapacitorState(state: string | undefined): PermissionOutcome {
  switch (state) {
    case 'granted':
    case 'limited':
      return 'granted';
    case 'prompt':
    case 'prompt-with-rationale':
      return 'prompt';
    case 'denied':
      // Capacitor reports a permanent iOS/Android refusal as 'denied'; once the
      // OS stops showing the prompt, only Settings can change it.
      return 'blocked';
    default:
      return 'unsupported';
  }
}

function fromBrowserNotification(): PermissionOutcome {
  if (typeof Notification === 'undefined') return 'unsupported';
  switch (Notification.permission) {
    case 'granted':
      return 'granted';
    case 'denied':
      return 'blocked';
    default:
      return 'prompt';
  }
}

/** Current state, without ever showing a prompt. */
export async function check(kind: PermissionKind): Promise<PermissionOutcome> {
  try {
    if (kind === 'notifications') {
      if (!isNativeApp) return fromBrowserNotification();
      return fromCapacitorState((await PushNotifications.checkPermissions()).receive);
    }
    if (kind === 'camera' || kind === 'photos') {
      if (!isNativeApp) return 'granted'; // the browser file picker needs no permission
      const s = await Camera.checkPermissions();
      return fromCapacitorState(kind === 'camera' ? s.camera : s.photos);
    }
  } catch {
    return 'unsupported';
  }
  // microphone, location, calendar: not built yet (M2/M5).
  return 'unsupported';
}

/**
 * Ask for a permission. Call ONLY from a member's action, after explaining why.
 * Returns the resulting state; never throws.
 */
export async function request(kind: PermissionKind): Promise<PermissionOutcome> {
  const current = await check(kind);
  if (current !== 'prompt') return current;
  try {
    if (kind === 'notifications') {
      if (!isNativeApp) {
        const r = await Notification.requestPermission();
        return r === 'granted' ? 'granted' : r === 'denied' ? 'blocked' : 'denied';
      }
      const r = await PushNotifications.requestPermissions();
      const out = fromCapacitorState(r.receive);
      return out === 'prompt' ? 'denied' : out;
    }
    if (kind === 'camera' || kind === 'photos') {
      const r = await Camera.requestPermissions({ permissions: [kind] });
      const out = fromCapacitorState(kind === 'camera' ? r.camera : r.photos);
      return out === 'prompt' ? 'denied' : out;
    }
  } catch {
    return 'unsupported';
  }
  return 'unsupported';
}
