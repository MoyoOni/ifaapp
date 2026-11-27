/**
 * "Take photo / Choose from library" sheet for the native app (audit MD-01).
 * The website keeps its own file inputs; callers render this only when
 * isNativeApp. Permission is asked by the OS at the moment of use, and a
 * refusal is explained with a working alternative instead of a dead end.
 */
import React, { useState } from 'react';
import { Camera, Images } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog';
import { takePhoto, pickPhoto, IMAGE_PROCESSING_FAILED, type CapabilityResult, type PickedImage } from '@/lib/native';

export type PhotoPickFailure = 'denied' | 'blocked' | 'unsupported' | 'error';

/** Human message for a failed pick (nothing for a cancel). */
export function photoFailureMessage(result: CapabilityResult<PickedImage>, source: 'camera' | 'library'): string | null {
  switch (result.status) {
    case 'ok':
    case 'cancelled':
      return null;
    case 'blocked':
      return source === 'camera'
        ? 'Camera access is off for Ìlú Àṣẹ. You can turn it on in Settings, or choose a photo from your library instead.'
        : 'Photo access is off for Ìlú Àṣẹ. You can turn it on in Settings.';
    case 'denied':
      return source === 'camera' ? 'No problem — you can choose a photo from your library instead.' : 'No photo was chosen.';
    case 'unsupported':
      return 'This device can’t do that. Please try the other option.';
    case 'error':
      if (result.message === IMAGE_PROCESSING_FAILED) {
        return 'We couldn’t prepare that photo safely (we remove location details before anything is uploaded). Please try again or choose another photo.';
      }
      return 'Something went wrong getting that photo. Please try again.';
    default:
      return 'Something went wrong getting that photo. Please try again.';
  }
}

interface Props {
  open: boolean;
  title?: string;
  onClose: () => void;
  onPicked: (image: PickedImage) => void;
  onMessage: (message: string) => void;
}

export const PhotoSourceSheet: React.FC<Props> = ({ open, title = 'Add a photo', onClose, onPicked, onMessage }) => {
  const [busy, setBusy] = useState(false);
  const run = async (source: 'camera' | 'library') => {
    setBusy(true);
    let result: CapabilityResult<PickedImage>;
    try {
      result = source === 'camera' ? await takePhoto() : await pickPhoto();
    } catch (err) {
      // The capability layer shouldn't throw, but if it ever does the sheet must not stay busy.
      result = { status: 'error', message: String((err as Error)?.message ?? err) };
    } finally {
      setBusy(false);
    }
    if (result.status === 'ok') {
      onClose();
      onPicked(result.value);
      return;
    }
    const msg = photoFailureMessage(result, source);
    if (msg) onMessage(msg);
    if (result.status !== 'denied' || source !== 'camera') onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent onClose={onClose}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-2">
          <button type="button" disabled={busy} onClick={() => run('camera')} className="min-h-[52px] rounded-2xl border border-border bg-card px-4 inline-flex items-center gap-3 text-[15px] font-medium text-foreground active:bg-muted disabled:opacity-60">
            <Camera size={20} className="text-primary" aria-hidden="true" /> Take a photo
          </button>
          <button type="button" disabled={busy} onClick={() => run('library')} className="min-h-[52px] rounded-2xl border border-border bg-card px-4 inline-flex items-center gap-3 text-[15px] font-medium text-foreground active:bg-muted disabled:opacity-60">
            <Images size={20} className="text-primary" aria-hidden="true" /> Choose from library
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
