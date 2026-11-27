/**
 * Camera & photo library (audit M2 / MD-01). Native uses @capacitor/camera
 * (system pickers, no broad media permission); the website keeps its file
 * inputs, so these resolve 'unsupported' there and callers fall back.
 *
 * Permission is checked/requested here, at the moment of use — callers should
 * show a PermissionPrimer first when check() says 'prompt'.
 */
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { isNativeApp } from './platform';
import { request } from './permissions';
import type { CapabilityResult } from './types';

/**
 * The photo could not be re-encoded, so its metadata (EXIF, including GPS
 * location) could not be removed. The original is never returned for upload.
 */
export const IMAGE_PROCESSING_FAILED = 'image-processing-failed';
export class ImageProcessingError extends Error {
  constructor(cause?: unknown) {
    super(IMAGE_PROCESSING_FAILED);
    this.name = 'ImageProcessingError';
    if (cause) (this as { cause?: unknown }).cause = cause;
  }
}

export interface PickedImage {
  /** A freshly encoded JPEG ready to upload: EXIF/GPS from the original never survives. */
  blob: Blob;
  /** Object URL for previews; revoke when done. */
  previewUrl: string;
  mimeType: string;
}

async function toPicked(webPath: string | undefined, format: string): Promise<PickedImage> {
  if (!webPath) throw new Error('No image returned');
  const res = await fetch(webPath);
  const original = await res.blob();
  const blob = await reencodeWithoutMetadata(original);
  return { blob, previewUrl: URL.createObjectURL(blob), mimeType: blob.type || `image/${format}` };
}

/**
 * Re-encode through a canvas: the output is a brand-new JPEG, so EXIF
 * (including GPS location) from the original cannot survive; also caps size.
 *
 * FAILS CLOSED: if the image can't be decoded or re-encoded, this throws
 * ImageProcessingError — it never hands back the original, whose metadata
 * would then reach the server.
 */
export async function reencodeWithoutMetadata(input: Blob, maxEdge = 2048, quality = 0.85): Promise<Blob> {
  if (typeof createImageBitmap === 'undefined' || typeof document === 'undefined') throw new ImageProcessingError();
  let out: Blob | null;
  try {
    const bmp = await createImageBitmap(input);
    const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  } catch (err) {
    throw new ImageProcessingError(err);
  }
  if (!out || out === input || out.size === 0) throw new ImageProcessingError();
  return out;
}

async function pick(source: CameraSource, kind: 'camera' | 'photos'): Promise<CapabilityResult<PickedImage>> {
  if (!isNativeApp) return { status: 'unsupported' };
  const perm = await request(kind);
  if (perm === 'denied' || perm === 'blocked' || perm === 'unsupported') return { status: perm };
  try {
    const photo = await Camera.getPhoto({
      source,
      resultType: CameraResultType.Uri,
      quality: 85,
      correctOrientation: true,
      saveToGallery: false,
    });
    return { status: 'ok', value: await toPicked(photo.webPath, photo.format) };
  } catch (err) {
    if (err instanceof ImageProcessingError) return { status: 'error', message: IMAGE_PROCESSING_FAILED };
    const msg = String((err as Error)?.message ?? err);
    if (/cancel/i.test(msg)) return { status: 'cancelled' };
    return { status: 'error', message: msg };
  }
}

/** Take a photo with the device camera. */
export function takePhoto(): Promise<CapabilityResult<PickedImage>> {
  return pick(CameraSource.Camera, 'camera');
}

/** Choose a photo from the library (system picker). */
export function pickPhoto(): Promise<CapabilityResult<PickedImage>> {
  return pick(CameraSource.Photos, 'photos');
}
