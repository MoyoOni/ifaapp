import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

const handle = {
  pause: vi.fn(),
  resume: vi.fn(),
  stop: vi.fn(),
  cancel: vi.fn(),
  state: vi.fn(() => 'recording'),
  elapsedMs: vi.fn(() => 1200),
};
const startRecording = vi.fn();
const saveDraft = vi.fn().mockResolvedValue(true);
const purgeDrafts = vi.fn().mockResolvedValue(0);
const loadDraft = vi.fn().mockResolvedValue(null);
const deleteDraft = vi.fn().mockResolvedValue(undefined);
vi.mock('@/lib/native', () => ({
  startRecording: (o: unknown) => startRecording(o),
  saveDraft: (o: string, k: string, r: unknown) => saveDraft(o, k, r),
  loadDraft: (o: string, k: string) => loadDraft(o, k),
  deleteDraft: (o: string, k: string) => deleteDraft(o, k),
  purgeDrafts: (o: string) => purgeDrafts(o),
  formatDuration: (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.round(ms / 1000) % 60).padStart(2, '0')}`,
}));

import { AudioRecorder } from './audio-recorder';
import { AudioPlayer, savedPosition } from './audio-player';

const rec = { blob: new Blob(['a'], { type: 'audio/mp4' }), mimeType: 'audio/mp4', durationMs: 4200 };

describe('AudioRecorder', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    URL.createObjectURL = vi.fn(() => 'blob:rec');
    URL.revokeObjectURL = vi.fn();
    handle.stop.mockResolvedValue(rec);
    loadDraft.mockResolvedValue(null);
  });

  it('records → stops → saves a draft → lets the member use it (then clears the draft)', async () => {
    startRecording.mockResolvedValue({ status: 'ok', value: handle });
    const onUse = vi.fn();
    render(<AudioRecorder ownerId="m1" place="forum-reply:t1" onUse={onUse} onMessage={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /record/i }));
    fireEvent.click(await screen.findByRole('button', { name: /stop/i }));
    await waitFor(() => expect(saveDraft).toHaveBeenCalledWith('m1', 'forum-reply:t1', rec));
    fireEvent.click(await screen.findByRole('button', { name: /use recording/i }));
    expect(onUse).toHaveBeenCalledWith(rec);
    await waitFor(() => expect(deleteDraft).toHaveBeenCalledWith('m1', 'forum-reply:t1'));
  });

  it('explains a blocked microphone instead of failing silently', async () => {
    startRecording.mockResolvedValue({ status: 'blocked' });
    const onMessage = vi.fn();
    render(<AudioRecorder ownerId="m1" place="k" onUse={vi.fn()} onMessage={onMessage} />);
    fireEvent.click(screen.getByRole('button', { name: /record/i }));
    await waitFor(() => expect(onMessage).toHaveBeenCalledWith(expect.stringMatching(/Microphone access is off/)));
  });

  it('going to the background mid-recording stops and keeps a draft', async () => {
    startRecording.mockResolvedValue({ status: 'ok', value: handle });
    render(<AudioRecorder ownerId="m1" place="k" onUse={vi.fn()} onMessage={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /record/i }));
    await screen.findByRole('button', { name: /stop/i });
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(saveDraft).toHaveBeenCalledWith('m1', 'k', rec));
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  });

  it('purges other members\' and expired drafts before restoring this member\'s', async () => {
    render(<AudioRecorder ownerId="m1" place="k" onUse={vi.fn()} onMessage={vi.fn()} />);
    await waitFor(() => expect(purgeDrafts).toHaveBeenCalledWith('m1'));
    await waitFor(() => expect(loadDraft).toHaveBeenCalledWith('m1', 'k'));
  });

  it('ignores a second tap while the first start is still pending', async () => {
    let resolveStart: (v: unknown) => void = () => {};
    startRecording.mockReturnValue(new Promise((r) => { resolveStart = r; }));
    render(<AudioRecorder ownerId="m1" place="k" onUse={vi.fn()} onMessage={vi.fn()} />);
    const btn = screen.getByRole('button', { name: /record/i });
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(startRecording).toHaveBeenCalledTimes(1);
    resolveStart({ status: 'ok', value: handle });
    expect(await screen.findByRole('button', { name: /stop/i })).toBeInTheDocument();
  });

  it('a member switch discards the previous recording at once and never saves it for either member', async () => {
    startRecording.mockResolvedValue({ status: 'ok', value: handle });
    const { rerender } = render(<AudioRecorder ownerId="m1" place="k" onUse={vi.fn()} onMessage={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /record/i }));
    await screen.findByRole('button', { name: /stop/i });
    rerender(<AudioRecorder ownerId="m2" place="k" onUse={vi.fn()} onMessage={vi.fn()} />);
    expect(handle.cancel).toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: /record/i })).toBeInTheDocument(); // back to a clean recorder
    expect(screen.queryByLabelText('Your recording')).toBeNull();
    expect(saveDraft).not.toHaveBeenCalled();
    await waitFor(() => expect(loadDraft).toHaveBeenCalledWith('m2', 'k'));
  });

  it('a start that completes after a member switch is cancelled, not handed to the new member', async () => {
    let resolveStart: (v: unknown) => void = () => {};
    startRecording.mockReturnValue(new Promise((r) => { resolveStart = r; }));
    const late = { ...handle, cancel: vi.fn() };
    const { rerender } = render(<AudioRecorder ownerId="m1" place="k" onUse={vi.fn()} onMessage={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /record/i }));
    rerender(<AudioRecorder ownerId="m2" place="k" onUse={vi.fn()} onMessage={vi.fn()} />);
    await act(async () => { resolveStart({ status: 'ok', value: late }); });
    expect(late.cancel).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /stop/i })).toBeNull();
  });

  it('unmount while the microphone permission is pending: a late grant is cancelled, nothing saved or attached', async () => {
    let grant: (v: unknown) => void = () => {};
    startRecording.mockReturnValue(new Promise((r) => { grant = r; }));
    const late = { ...handle, cancel: vi.fn(), stop: vi.fn() };
    const onUse = vi.fn();
    const { unmount } = render(<AudioRecorder ownerId="m1" place="k" onUse={onUse} onMessage={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /record/i }));
    unmount(); // the screen goes away while iOS/Android is still asking for the microphone
    await act(async () => { grant({ status: 'ok', value: late }); }); // permission granted afterwards
    expect(late.cancel).toHaveBeenCalledTimes(1); // its microphone tracks are released at once
    expect(late.stop).not.toHaveBeenCalled();
    expect(saveDraft).not.toHaveBeenCalled();
    expect(onUse).not.toHaveBeenCalled();
  });

  it('unmount during an active recording cancels it (microphone released) and saves nothing', async () => {
    startRecording.mockResolvedValue({ status: 'ok', value: handle });
    const { unmount } = render(<AudioRecorder ownerId="m1" place="k" onUse={vi.fn()} onMessage={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /record/i }));
    await screen.findByRole('button', { name: /stop/i });
    unmount();
    expect(handle.cancel).toHaveBeenCalled();
    expect(saveDraft).not.toHaveBeenCalled();
  });

  it('unmount releases the microphone and the preview', async () => {
    loadDraft.mockResolvedValue({ ...rec, key: 'm1::k', ownerId: 'm1', savedAt: 1 });
    startRecording.mockResolvedValue({ status: 'ok', value: handle });
    const { unmount } = render(<AudioRecorder ownerId="m1" place="k" onUse={vi.fn()} onMessage={vi.fn()} />);
    await screen.findByLabelText('Your recording');
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:rec');
  });

  it('restores a draft from an interrupted session', async () => {
    loadDraft.mockResolvedValue({ ...rec, key: 'k', savedAt: 1 });
    render(<AudioRecorder ownerId="m1" place="k" onUse={vi.fn()} onMessage={vi.fn()} />);
    expect(await screen.findByRole('button', { name: /use recording/i })).toBeInTheDocument();
    expect(screen.getByLabelText('Your recording')).toBeInTheDocument();
  });
});

describe('AudioPlayer (MD-05)', () => {
  it('cycles playback speed and registers lock-screen controls', () => {
    const setActionHandler = vi.fn();
    Object.defineProperty(navigator, 'mediaSession', { value: { setActionHandler, metadata: null }, configurable: true });
    vi.stubGlobal('MediaMetadata', class { constructor(public init: object) {} });
    render(<AudioPlayer src="https://cdn/x.mp3" title="Lesson 1" subtitle="Foundations of Ifá" />);
    const speed = screen.getByRole('button', { name: /playback speed 1×/i });
    fireEvent.click(speed);
    expect(screen.getByRole('button', { name: /playback speed 1.25×/i })).toBeInTheDocument();
    expect(setActionHandler.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(['play', 'pause', 'seekbackward', 'seekforward']));
    expect((navigator.mediaSession as unknown as { metadata: { init: { title: string } } }).metadata.init.title).toBe('Lesson 1');
    vi.unstubAllGlobals();
  });

  it('remembers position by a stable lesson id, never by the (possibly signed) audio URL', () => {
    localStorage.setItem('audio-pos:lesson:L1', '312');
    expect(savedPosition('lesson:L1')).toBe(312);
    expect(savedPosition('lesson:other')).toBe(0);
    expect(savedPosition(undefined)).toBe(0); // no id: nothing remembered
    render(<AudioPlayer src="https://cdn/x.mp3?X-Amz-Signature=abc123" title="T" />);
    const keys = Object.keys(localStorage);
    expect(keys.some((k) => k.includes('X-Amz-Signature') || k.includes('cdn/x.mp3'))).toBe(false);
  });
});
