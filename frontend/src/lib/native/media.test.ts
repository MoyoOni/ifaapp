import { describe, it, expect, vi, beforeEach } from 'vitest';

const camera = {
  checkPermissions: vi.fn(),
  requestPermissions: vi.fn(),
  getPhoto: vi.fn(),
};

async function load(native: boolean) {
  vi.resetModules();
  vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native, getPlatform: () => (native ? 'ios' : 'web') } }));
  vi.doMock('@capacitor/camera', () => ({
    Camera: camera,
    CameraResultType: { Uri: 'uri' },
    CameraSource: { Camera: 'CAMERA', Photos: 'PHOTOS' },
  }));
  vi.doMock('@capacitor/push-notifications', () => ({ PushNotifications: {} }));
  return import('./media');
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('media capability (MD-01)', () => {
  it('is unsupported on the website, so screens keep their file inputs', async () => {
    const m = await load(false);
    await expect(m.takePhoto()).resolves.toEqual({ status: 'unsupported' });
    expect(camera.getPhoto).not.toHaveBeenCalled();
  });

  it('asks for camera permission only when the member takes a photo, and reports a refusal', async () => {
    camera.checkPermissions.mockResolvedValue({ camera: 'prompt', photos: 'prompt' });
    camera.requestPermissions.mockResolvedValue({ camera: 'denied', photos: 'prompt' });
    const m = await load(true);
    await expect(m.takePhoto()).resolves.toEqual({ status: 'blocked' });
    expect(camera.requestPermissions).toHaveBeenCalledWith({ permissions: ['camera'] });
    expect(camera.getPhoto).not.toHaveBeenCalled();
  });

  const original = new Blob(['raw-with-exif-gps'], { type: 'image/jpeg' });
  const clean = new Blob(['freshly-encoded'], { type: 'image/jpeg' });
  function fakeCanvas(produce: Blob | null) {
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 4032, height: 3024 }));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) { cb(produce); });
  }

  it('returns only the freshly encoded image for a taken photo, never the original, never saving to the gallery', async () => {
    camera.checkPermissions.mockResolvedValue({ camera: 'granted', photos: 'granted' });
    camera.getPhoto.mockResolvedValue({ webPath: 'capacitor://localhost/_capacitor_file_/p.jpg', format: 'jpeg' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ blob: async () => original }));
    URL.createObjectURL = vi.fn(() => 'blob:preview');
    fakeCanvas(clean);
    const m = await load(true);
    const r = await m.takePhoto();
    expect(r).toEqual({ status: 'ok', value: { blob: clean, previewUrl: 'blob:preview', mimeType: 'image/jpeg' } });
    expect(camera.getPhoto).toHaveBeenCalledWith(expect.objectContaining({ source: 'CAMERA', saveToGallery: false }));
  });

  it('fails closed: when re-encoding fails, no image is returned (the original cannot be submitted)', async () => {
    camera.checkPermissions.mockResolvedValue({ camera: 'granted', photos: 'granted' });
    camera.getPhoto.mockResolvedValue({ webPath: 'capacitor://localhost/_capacitor_file_/p.jpg', format: 'jpeg' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ blob: async () => original }));
    fakeCanvas(null); // the encoder produced nothing
    const m = await load(true);
    const r = await m.takePhoto();
    expect(r).toEqual({ status: 'error', message: m.IMAGE_PROCESSING_FAILED });
    expect(JSON.stringify(r)).not.toContain('raw-with-exif-gps');
  });

  it('treats a dismissed picker as a cancel, not an error', async () => {
    camera.checkPermissions.mockResolvedValue({ camera: 'granted', photos: 'granted' });
    camera.getPhoto.mockRejectedValue(new Error('User cancelled photos app'));
    const m = await load(true);
    await expect(m.pickPhoto()).resolves.toEqual({ status: 'cancelled' });
  });

  it('throws instead of returning the original when the canvas re-encode is unavailable', async () => {
    const m = await load(false);
    const input = new Blob(['x'], { type: 'image/jpeg' });
    await expect(m.reencodeWithoutMetadata(input)).rejects.toBeInstanceOf(m.ImageProcessingError);
  });

  it('throws when the image cannot be decoded (corrupt file)', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('decode failed')));
    const m = await load(false);
    await expect(m.reencodeWithoutMetadata(original)).rejects.toBeInstanceOf(m.ImageProcessingError);
  });
});
