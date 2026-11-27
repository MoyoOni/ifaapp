import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const takePhoto = vi.fn();
const pickPhoto = vi.fn();
vi.mock('@/lib/native', () => ({ takePhoto: () => takePhoto(), pickPhoto: () => pickPhoto(), tapHaptic: vi.fn(), IMAGE_PROCESSING_FAILED: 'image-processing-failed' }));

import { PhotoSourceSheet, photoFailureMessage } from './photo-source-sheet';

const picked = { blob: new Blob(['x'], { type: 'image/jpeg' }), previewUrl: 'blob:1', mimeType: 'image/jpeg' };

function renderSheet() {
  const onPicked = vi.fn();
  const onMessage = vi.fn();
  const onClose = vi.fn();
  render(<PhotoSourceSheet open onClose={onClose} onPicked={onPicked} onMessage={onMessage} />);
  return { onPicked, onMessage, onClose };
}

describe('PhotoSourceSheet (MD-01)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('hands a taken photo to the caller and closes', async () => {
    takePhoto.mockResolvedValue({ status: 'ok', value: picked });
    const { onPicked, onClose, onMessage } = renderSheet();
    fireEvent.click(screen.getByRole('button', { name: /take a photo/i }));
    await waitFor(() => expect(onPicked).toHaveBeenCalledWith(picked));
    expect(onClose).toHaveBeenCalled();
    expect(onMessage).not.toHaveBeenCalled();
  });

  it('explains a blocked camera and points to the library', async () => {
    takePhoto.mockResolvedValue({ status: 'blocked' });
    const { onPicked, onMessage } = renderSheet();
    fireEvent.click(screen.getByRole('button', { name: /take a photo/i }));
    await waitFor(() => expect(onMessage).toHaveBeenCalledWith(expect.stringMatching(/Settings.*library/)));
    expect(onPicked).not.toHaveBeenCalled();
  });

  it('keeps the sheet open after a camera "no" so the library is one tap away', async () => {
    takePhoto.mockResolvedValue({ status: 'denied' });
    const { onClose, onMessage } = renderSheet();
    fireEvent.click(screen.getByRole('button', { name: /take a photo/i }));
    await waitFor(() => expect(onMessage).toHaveBeenCalled());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says nothing when the member cancels', async () => {
    pickPhoto.mockResolvedValue({ status: 'cancelled' });
    const { onMessage, onPicked } = renderSheet();
    fireEvent.click(screen.getByRole('button', { name: /choose from library/i }));
    await waitFor(() => expect(pickPhoto).toHaveBeenCalled());
    expect(onMessage).not.toHaveBeenCalled();
    expect(onPicked).not.toHaveBeenCalled();
  });

  it('explains a photo that could not be processed safely and passes nothing on', async () => {
    takePhoto.mockResolvedValue({ status: 'error', message: 'image-processing-failed' });
    const { onPicked, onMessage } = renderSheet();
    fireEvent.click(screen.getByRole('button', { name: /take a photo/i }));
    await waitFor(() => expect(onMessage).toHaveBeenCalledWith(expect.stringMatching(/couldn’t prepare that photo safely/)));
    expect(onPicked).not.toHaveBeenCalled();
  });

  it('never stays busy if the capability throws unexpectedly', async () => {
    takePhoto.mockRejectedValue(new Error('bridge crashed'));
    const { onMessage } = renderSheet();
    fireEvent.click(screen.getByRole('button', { name: /take a photo/i }));
    await waitFor(() => expect(onMessage).toHaveBeenCalled());
    // Same assertion, but waits for React's re-render (it flaked under full-suite load).
    await waitFor(() => expect(screen.getByRole('button', { name: /take a photo/i })).not.toBeDisabled());
  });

  it('maps every outcome to a message (or none)', () => {
    expect(photoFailureMessage({ status: 'ok', value: picked }, 'camera')).toBeNull();
    expect(photoFailureMessage({ status: 'cancelled' }, 'library')).toBeNull();
    expect(photoFailureMessage({ status: 'unsupported' }, 'camera')).toMatch(/other option/);
    expect(photoFailureMessage({ status: 'error', message: 'x' }, 'camera')).toMatch(/try again/);
  });
});
