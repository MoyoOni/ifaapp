import { buildMulticast, pushCategoryFor, safeLink, ANDROID_CHANNELS, IMAGE_ALLOWED_TYPES } from './push-payload';

describe('push payload contract (NT-03)', () => {
  const base = { tokens: ['t1', 't2'], title: 'New reply', body: 'Bàbá F. replied: Àṣẹ o', notificationId: 'n1' };

  it('routes a tap to a safe in-app path and groups by category', () => {
    const m = buildMulticast({ ...base, type: 'FORUM_REPLY', link: '/forum/thread-9', badge: 4 });
    expect(m.data).toMatchObject({ link: '/forum/thread-9', category: 'community', notificationId: 'n1' });
    expect(m.android?.notification).toMatchObject({ channelId: 'community', tag: 'n1', visibility: 'public' });
    expect(m.apns?.payload?.aps).toMatchObject({ badge: 4, threadId: 'community', category: 'community' });
    expect(m.notification).toMatchObject({ title: 'New reply', body: 'Bàbá F. replied: Àṣẹ o' });
    expect(m.webpush?.fcmOptions?.link).toBe('/forum/thread-9');
  });

  it('never uses the Flutter click action (it opened nothing in the Capacitor app)', () => {
    expect(JSON.stringify(buildMulticast(base))).not.toContain('FLUTTER_NOTIFICATION_CLICK');
  });

  it.each(['MESSAGE', 'APPOINTMENT', 'GUIDANCE_PLAN', 'REVIEW_REQUEST'])('keeps %s content off the lock screen', (type) => {
    const m = buildMulticast({ ...base, type, imageUrl: 'https://cdn/x.jpg' });
    expect(m.notification).toEqual({ title: 'Ìlú Àṣẹ', body: 'You have a new private update. Open the app to read it.' });
    expect(JSON.stringify(m)).not.toContain('Bàbá F. replied');
    expect(m.android?.notification?.visibility).toBe('private');
  });

  it.each([
    ['https://evil.example.com/phish', '/notifications'],
    ['//evil.example.com', '/notifications'],
    ['javascript:alert(1)', '/notifications'],
    ['/messages/u2', '/notifications'], // messaging is paused
    ['/booking/b1', '/notifications'], // consultations are paused
    [undefined, '/notifications'],
    ['/events/odun-ifa', '/events/odun-ifa'],
  ])('safeLink(%s) → %s', (raw, out) => {
    expect(safeLink(raw)).toBe(out);
  });

  it('maps every type to a category with an Android channel', () => {
    for (const t of ['FORUM_REPLY', 'ORDER', 'PAYMENT', 'SYSTEM', 'MESSAGE', 'UNKNOWN_TYPE']) {
      expect(ANDROID_CHANNELS[pushCategoryFor(t)].id).toBeTruthy();
    }
    expect(pushCategoryFor('UNKNOWN_TYPE')).toBe('private');
    expect(pushCategoryFor(undefined)).toBe('private');
  });

  it('caps the badge and omits it when unknown', () => {
    expect(buildMulticast({ ...base, badge: 5000 }).apns?.payload?.aps?.badge).toBe(999);
    expect(buildMulticast(base).apns?.payload?.aps).not.toHaveProperty('badge');
  });

  it('never forwards caller data: sensitive fields are absent from the WHOLE payload', () => {
    const smuggled = { ...base, type: 'FORUM_REPLY', link: '/forum/t1', extraData: { odu: 'Ọ̀yẹ̀kú Méjì', diagnosis: 'grief', email: 'm@x.com' }, data: { secret: 'S3CR3T' } } as never;
    const json = JSON.stringify(buildMulticast(smuggled));
    for (const needle of ['Ọ̀yẹ̀kú', 'grief', 'm@x.com', 'S3CR3T', 'diagnosis', 'secret']) expect(json).not.toContain(needle);
    expect(Object.keys(buildMulticast(smuggled).data ?? {}).sort()).toEqual(['category', 'link', 'notificationId']);
  });

  it('an unknown or missing type is shown as a generic private update', () => {
    for (const type of ['BRAND_NEW_PERSONAL_TYPE', undefined]) {
      const m = buildMulticast({ ...base, type });
      expect(m.notification).toEqual({ title: 'Ìlú Àṣẹ', body: 'You have a new private update. Open the app to read it.' });
      expect(m.android?.notification?.channelId).toBe('private');
    }
  });

  it.each([
    ['FORUM_REPLY', 'community'],
    ['MENTION', 'community'],
    ['TEMPLE', 'community'],
    ['ORDER', 'orders'],
    ['PAYMENT', 'orders'],
    ['SYSTEM', 'account'],
  ])('public type %s keeps its own text (%s)', (type, category) => {
    const m = buildMulticast({ ...base, type });
    expect(m.notification).toMatchObject({ title: 'New reply', body: 'Bàbá F. replied: Àṣẹ o' });
    expect(m.data?.category).toBe(category);
  });

  describe('images', () => {
    const img = 'https://cdn.iluase.com/temples/ile.jpg';
    const imageFields = (m: object) => JSON.stringify(m).match(/imageUrl|image"|cdn\.iluase/g) ?? [];

    it.each(['MESSAGE', 'APPOINTMENT', 'GUIDANCE_PLAN', 'REVIEW_REQUEST', 'BRAND_NEW_TYPE', undefined, 'SYSTEM', 'VERIFICATION', 'PAYMENT', 'MENTION', 'ORDER', 'LOW_STOCK'])(
      '%s never carries an image anywhere in the payload', (type) => {
        expect(imageFields(buildMulticast({ ...base, type, imageUrl: img }))).toEqual([]);
      },
    );

    it.each(['TEMPLE', 'FORUM_REPLY'])('approved type %s keeps an https image (and only in notification.imageUrl)', (type) => {
      const m = buildMulticast({ ...base, type, imageUrl: img });
      expect(m.notification?.imageUrl).toBe(img);
      expect(JSON.stringify({ ...m, notification: undefined })).not.toContain(img);
    });

    it('the allow-list is exactly TEMPLE and FORUM_REPLY for this release', () => {
      expect([...IMAGE_ALLOWED_TYPES].sort()).toEqual(['FORUM_REPLY', 'TEMPLE']);
    });

    it.each(['http://cdn.iluase.com/x.jpg', 'javascript:alert(1)', 'data:image/png;base64,xx', '/relative.jpg'])('rejects non-https image %s', (bad) => {
      expect(buildMulticast({ ...base, type: 'TEMPLE', imageUrl: bad }).notification).not.toHaveProperty('imageUrl');
    });
  });
});
