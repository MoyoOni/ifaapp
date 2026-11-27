/**
 * NF-06: notification permission is only ever requested from a member's own
 * action — never at login/app start — and logout really deregisters the device.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const push = {
  checkPermissions: vi.fn(),
  requestPermissions: vi.fn(),
  register: vi.fn().mockResolvedValue(undefined),
  removeAllListeners: vi.fn().mockResolvedValue(undefined),
  addListener: vi.fn(),
};
const post = vi.fn().mockResolvedValue({ data: {} });

async function load(native: boolean, pushEnabled = true) {
  vi.resetModules();
  vi.stubEnv('VITE_PUSH_ENABLED', pushEnabled ? 'true' : 'false');
  vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native, getPlatform: () => (native ? 'ios' : 'web') } }));
  vi.doMock('@capacitor/push-notifications', () => ({ PushNotifications: push }));
  vi.doMock('@capacitor/camera', () => ({ Camera: {} }));
  vi.doMock('@capacitor/app', () => ({ App: { addListener: vi.fn().mockResolvedValue({}), getLaunchUrl: vi.fn().mockResolvedValue({}) } }));
  vi.doMock('@capacitor/device', () => ({ Device: { getInfo: vi.fn().mockResolvedValue({ model: 'iPhone17,3', operatingSystem: 'ios', osVersion: '26.5' }) } }));
  vi.doMock('./api', () => ({ default: { post } }));
  vi.doMock('./token-store', () => ({ tokenStore: { getAccessToken: () => localStorage.getItem('accessToken') } }));
  return import('./firebase-messaging');
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe('push registration (native)', () => {
  it('login never shows the permission prompt when the member has not allowed notifications yet', async () => {
    push.checkPermissions.mockResolvedValue({ receive: 'prompt' });
    const m = await load(true);
    await m.registerPushNotifications();
    expect(push.requestPermissions).not.toHaveBeenCalled();
    expect(push.register).not.toHaveBeenCalled();
  });

  it('login silently re-registers when notifications were already allowed', async () => {
    push.checkPermissions.mockResolvedValue({ receive: 'granted' });
    const m = await load(true);
    await m.registerPushNotifications();
    expect(push.requestPermissions).not.toHaveBeenCalled();
    expect(push.register).toHaveBeenCalledTimes(1);
  });

  it('the member\'s own action asks, then registers with the platform name the API accepts', async () => {
    push.checkPermissions.mockResolvedValue({ receive: 'prompt' });
    push.requestPermissions.mockResolvedValue({ receive: 'granted' });
    const m = await load(true);
    expect(await m.requestPushNotifications()).toBe(true);
    expect(push.requestPermissions).toHaveBeenCalledTimes(1);

    const onRegistration = push.addListener.mock.calls.find(([e]) => e === 'registration')![1];
    await onRegistration({ value: 'fcm-token-1:APA91b-example' });
    expect(post).toHaveBeenCalledWith('/notifications/register-device-token', expect.objectContaining({ token: 'fcm-token-1:APA91b-example', platform: 'IOS' }));
    expect(localStorage.getItem('push_device_token')).toBe('fcm-token-1:APA91b-example');
  });

  it('never registers a raw iOS APNs token as if it were an FCM token (NT-01 not done yet)', async () => {
    push.checkPermissions.mockResolvedValue({ receive: 'granted' });
    const m = await load(true);
    await m.registerPushNotifications();
    const onRegistration = push.addListener.mock.calls.find(([e]) => e === 'registration')![1];
    await onRegistration({ value: 'a'.repeat(64) });
    expect(post).not.toHaveBeenCalled();
    expect(m.isRawApnsToken('a'.repeat(64))).toBe(true);
    expect(m.isRawApnsToken('fcm-token-1:APA91b-example')).toBe(false);
  });

  it('does nothing while push is switched off for the build', async () => {
    const m = await load(true, false);
    expect(await m.requestPushNotifications()).toBe(false);
    expect(push.checkPermissions).not.toHaveBeenCalled();
  });

  it('logout deregisters with the token captured before the session is cleared', async () => {
    localStorage.setItem('push_device_token', 'fcm-token-1');
    localStorage.setItem('accessToken', 'access-1');
    const m = await load(true);
    const pending = m.deregisterPushNotifications();
    localStorage.removeItem('accessToken'); // what logout does right after
    await pending;
    expect(post).toHaveBeenCalledWith('/notifications/deregister-device-token', { token: 'fcm-token-1' }, { headers: { Authorization: 'Bearer access-1' } });
    expect(localStorage.getItem('push_device_token')).toBeNull();
  });

  it('tapping a notification hands its link to the router', async () => {
    push.checkPermissions.mockResolvedValue({ receive: 'granted' });
    const m = await load(true);
    const links = await import('./native/links');
    await m.registerPushNotifications();
    const seen: string[] = [];
    links.onAppLink((l) => seen.push(l.path));
    const onTap = push.addListener.mock.calls.find(([e]) => e === 'pushNotificationActionPerformed')![1];
    onTap({ notification: { data: { link: 'iluase://forum/t9' } } });
    expect(seen).toEqual(['/forum/t9']);
  });
});
