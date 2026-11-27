import { Capacitor } from '@capacitor/core';

/** True inside the iOS/Android app, false on the website. */
export const isNativeApp = Capacitor.isNativePlatform();

export type NativePlatform = 'ios' | 'android' | 'web';

export function currentPlatform(): NativePlatform {
  const p = Capacitor.getPlatform();
  return p === 'ios' || p === 'android' ? p : 'web';
}

/** The platform names the API's device-token endpoint accepts (backend `Platform` enum). */
export function apiPlatform(): 'IOS' | 'ANDROID' | 'WEB' {
  const p = currentPlatform();
  return p === 'ios' ? 'IOS' : p === 'android' ? 'ANDROID' : 'WEB';
}
