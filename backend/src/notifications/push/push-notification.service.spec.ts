import { PushNotificationService } from './push-notification.service';

// Device-token ownership: a token identifies a device install. When another
// member signs in on the same device, the token must follow them, and only a
// token's owner may deactivate it.
describe('PushNotificationService — device tokens', () => {
  const upsert = jest.fn().mockResolvedValue({});
  const updateMany = jest.fn().mockResolvedValue({ count: 1 });
  const prisma = { deviceToken: { upsert, updateMany } } as any;
  const config = { get: jest.fn().mockReturnValue(undefined) } as any; // Firebase not configured
  let service: PushNotificationService;

  beforeEach(() => {
    upsert.mockClear();
    updateMany.mockClear();
    service = new PushNotificationService(config, prisma);
  });

  it('re-assigns an existing token to the member who registers it now', async () => {
    await service.registerDeviceToken('member-b', 'device-token-1', 'iPhone', 'IOS');

    const args = upsert.mock.calls[0][0];
    expect(args.where).toEqual({ token: 'device-token-1' });
    expect(args.update).toMatchObject({ userId: 'member-b', platform: 'IOS', active: true });
    expect(args.create).toMatchObject({ userId: 'member-b', token: 'device-token-1', platform: 'IOS', active: true });
  });

  it('only deactivates a token that belongs to the caller', async () => {
    await service.deregisterDeviceToken('member-a', 'device-token-1');

    expect(updateMany).toHaveBeenCalledWith({
      where: { token: 'device-token-1', userId: 'member-a' },
      data: { active: false },
    });
  });

  it('never throws when the database write fails', async () => {
    upsert.mockRejectedValueOnce(new Error('db down'));
    updateMany.mockRejectedValueOnce(new Error('db down'));
    await expect(service.registerDeviceToken('m', 't')).resolves.toBeUndefined();
    await expect(service.deregisterDeviceToken('m', 't')).resolves.toBeUndefined();
  });
});

// Every helper sends through the same contract, with an explicit type (NT-03).
describe('PushNotificationService — helper privacy', () => {
  const findMany = jest.fn().mockResolvedValue([{ id: 'd1', token: 'tok' }]);
  const count = jest.fn().mockResolvedValue(2);
  const sendEachForMulticast = jest.fn().mockResolvedValue({ responses: [{ success: true }] });
  jest.spyOn(require('firebase-admin'), 'messaging').mockReturnValue({ sendEachForMulticast } as never);
  const prisma = { deviceToken: { findMany, updateMany: jest.fn() }, notification: { count } } as any;
  const config = { get: jest.fn().mockReturnValue('x') } as any; // enabled
  const service = new PushNotificationService(config, prisma);
  beforeEach(() => sendEachForMulticast.mockClear());

  it.each([
    ['a new message', () => service.notifyNewMessage('u', 'Bàbá Fálànà', 'About your Odù reading…', 's1'), 'private'],
    ['a booking', () => service.notifyBookingConfirmed('u', 'Bàbá Fálànà', 'b1'), 'private'],
    ['a guidance plan', () => service.notifyGuidancePlanReady('u', 'Healing after loss', 'p1'), 'private'],
    ['a new order', () => service.notifyNewOrder('u', 'o1'), 'orders'],
  ])('%s goes out with the right privacy', async (_label, send, category) => {
    await send();
    const msg = sendEachForMulticast.mock.calls[0][0];
    expect(msg.data.category).toBe(category);
    const json = JSON.stringify(msg);
    for (const needle of ['Odù reading', 'Healing after loss', 'Fálànà']) expect(json).not.toContain(needle);
    // paused destinations never travel
    expect(msg.data.link).not.toMatch(/^\/(messages|client\/consultations)/);
    expect(msg.apns.payload.aps.badge).toBe(2);
  });
});
