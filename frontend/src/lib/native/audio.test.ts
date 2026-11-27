import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { startRecording, pickMimeType, formatDuration, saveDraft, loadDraft, canRecord, isDraftUsable, DRAFT_MAX_AGE_MS } from './audio';

// A minimal MediaRecorder / microphone stand-in.
const stopTrack = vi.fn();
class FakeRecorder {
  static isTypeSupported = (t: string) => t === 'audio/mp4';
  state: 'inactive' | 'recording' | 'paused' = 'inactive';
  mimeType = 'audio/mp4';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: ((e: Event) => void) | null = null;
  start() { this.state = 'recording'; }
  pause() { this.state = 'paused'; }
  resume() { this.state = 'recording'; }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['aac-bytes'], { type: 'audio/mp4' }) });
    this.onstop?.(new Event('stop'));
  }
}
function installMic(getUserMedia: () => Promise<unknown>) {
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
}

beforeEach(() => {
  vi.useFakeTimers();
  stopTrack.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true });
});

describe('audio recording (MD-04)', () => {
  it('picks AAC/MP4 on Apple engines and Opus/WebM elsewhere', () => {
    expect(pickMimeType((t) => t === 'audio/mp4')).toBe('audio/mp4');
    expect(pickMimeType((t) => t.startsWith('audio/webm'))).toBe('audio/webm;codecs=opus');
    expect(pickMimeType(() => false)).toBeUndefined();
  });

  it('formats durations as m:ss', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(65_400)).toBe('1:05');
    expect(formatDuration(5 * 60_000)).toBe('5:00');
  });

  it('is unsupported where there is no MediaRecorder', async () => {
    expect(canRecord()).toBe(false);
    await expect(startRecording()).resolves.toEqual({ status: 'unsupported' });
  });

  it('reports a refused microphone as blocked (never throws)', async () => {
    installMic(() => Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })));
    await expect(startRecording()).resolves.toEqual({ status: 'blocked' });
  });

  it('records, excludes paused time, and releases the microphone on stop', async () => {
    installMic(() => Promise.resolve({ getTracks: () => [{ stop: stopTrack }] }));
    const r = await startRecording();
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    vi.advanceTimersByTime(3000);
    r.value.pause();
    vi.advanceTimersByTime(10_000); // paused time doesn't count
    r.value.resume();
    vi.advanceTimersByTime(2000);
    const rec = await r.value.stop();
    expect(rec.mimeType).toBe('audio/mp4');
    expect(rec.blob.size).toBeGreaterThan(0);
    expect(rec.durationMs).toBe(5000);
    expect(stopTrack).toHaveBeenCalled();
  });

  it('stops itself at the length cap and hands the recording back', async () => {
    installMic(() => Promise.resolve({ getTracks: () => [{ stop: stopTrack }] }));
    const onAutoStop = vi.fn();
    const r = await startRecording({ maxMs: 4000, onAutoStop });
    expect(r.status).toBe('ok');
    await vi.advanceTimersByTimeAsync(4001);
    expect(onAutoStop).toHaveBeenCalledWith(expect.objectContaining({ durationMs: 4000, mimeType: 'audio/mp4' }));
    expect(stopTrack).toHaveBeenCalled();
  });

  it('cancel keeps nothing and releases the microphone', async () => {
    installMic(() => Promise.resolve({ getTracks: () => [{ stop: stopTrack }] }));
    const r = await startRecording();
    if (r.status !== 'ok') throw new Error('expected ok');
    r.value.cancel();
    expect(stopTrack).toHaveBeenCalled();
    expect(r.value.state()).toBe('inactive');
  });

  it('drafts degrade gracefully where IndexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined);
    await expect(saveDraft('member-1', 'k', { blob: new Blob(['x']), mimeType: 'audio/mp4', durationMs: 1 })).resolves.toBe(false);
    await expect(loadDraft('member-1', 'k')).resolves.toBeNull();
  });

  it('a failed recorder setup releases the microphone', async () => {
    vi.stubGlobal('MediaRecorder', class { static isTypeSupported = () => true; constructor() { throw new Error('NotSupportedError'); } });
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop: stopTrack }] }) }, configurable: true });
    const r = await startRecording();
    expect(r.status).toBe('error');
    expect(stopTrack).toHaveBeenCalled();
  });

  it('cancel releases the microphone even when MediaRecorder.stop() throws', async () => {
    installMic(() => Promise.resolve({ getTracks: () => [{ stop: stopTrack }] }));
    const r = await startRecording();
    if (r.status !== 'ok') throw new Error('expected ok');
    vi.spyOn(FakeRecorder.prototype, 'stop').mockImplementation(() => { throw new Error('InvalidStateError'); });
    expect(() => r.value.cancel()).not.toThrow();
    expect(stopTrack).toHaveBeenCalled();
  });

  it('a draft is only ever offered to its owner, and only while fresh', () => {
    const now = Date.UTC(2026, 10, 24);
    const d = { ownerId: 'member-1', savedAt: now - 60_000 };
    expect(isDraftUsable(d, 'member-1', now)).toBe(true);
    expect(isDraftUsable(d, 'member-2', now)).toBe(false); // someone else signed in on this device
    expect(isDraftUsable(d, '', now)).toBe(false);
    expect(isDraftUsable({ ...d, savedAt: now - DRAFT_MAX_AGE_MS - 1 }, 'member-1', now)).toBe(false);
    expect(isDraftUsable(null, 'member-1', now)).toBe(false);
  });
});
