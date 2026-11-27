/**
 * Audio recording and drafts (audit MD-04).
 *
 * Uses the standard MediaRecorder + getUserMedia, which work in the iOS web
 * view (iOS 14.3+), in Android's WebView (Capacitor's bridge forwards the
 * permission request) and on the website — one implementation, no plugin.
 * Permission is requested by the OS only when recording starts.
 *
 * NOT YET DECLARED NATIVELY: the iOS microphone usage string and Android
 * RECORD_AUDIO permission are added when a screen actually ships recording
 * (audit §7: no permissions for unshipped features). Until then recording in
 * the native app will be refused by the OS — reported as 'blocked'.
 *
 * Drafts live in IndexedDB on this device only (never synced, never uploaded
 * without the member's action). They belong to one member (owner id) and
 * expire after DRAFT_MAX_AGE_MS; another member's or an expired draft is never
 * returned and is purged when the recorder opens.
 *
 * Background persistence is BEST EFFORT: going to the background stops and
 * saves the recording in Chromium; whether iOS lets the web view finish that
 * before suspending the app is unverified until tested on a real iPhone.
 */
import type { CapabilityResult } from './types';

export interface Recording {
  blob: Blob;
  mimeType: string;
  durationMs: number;
}

export interface RecorderHandle {
  pause(): void;
  resume(): void;
  /** Finish and return the audio. */
  stop(): Promise<Recording>;
  /** Abandon without keeping anything. */
  cancel(): void;
  readonly state: () => 'recording' | 'paused' | 'inactive';
  /** Elapsed recorded time (excludes paused time). */
  readonly elapsedMs: () => number;
}

export interface StartOptions {
  /** Hard cap; the recording stops itself here. Default 5 minutes. */
  maxMs?: number;
  /** 0–1 input level, ~10×/second, for a meter. */
  onLevel?: (level: number) => void;
  /** Called if the cap (or the OS) ends the recording on its own. */
  onAutoStop?: (r: Recording) => void;
}

/** Best container this engine can record: AAC/MP4 on Apple, Opus/WebM elsewhere. */
export function pickMimeType(isSupported: (t: string) => boolean): string | undefined {
  return ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find((t) => isSupported(t));
}

export function canRecord(): boolean {
  return typeof window !== 'undefined' && typeof window.MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

/** Start recording. Asks for microphone permission (OS prompt) the first time. */
export async function startRecording(opts: StartOptions = {}): Promise<CapabilityResult<RecorderHandle>> {
  if (!canRecord()) return { status: 'unsupported' };
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (err) {
    const name = (err as { name?: string })?.name;
    if (name === 'NotAllowedError' || name === 'SecurityError') return { status: 'blocked' };
    if (name === 'NotFoundError') return { status: 'unsupported' };
    return { status: 'error', message: String((err as Error)?.message ?? err) };
  }

  const mimeType = pickMimeType((t) => MediaRecorder.isTypeSupported?.(t) ?? false);
  const stopTracks = () => stream.getTracks().forEach((t) => t.stop());
  let rec: MediaRecorder;
  try {
    rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  } catch (err) {
    stopTracks(); // never leave the microphone on after a failed setup
    return { status: 'error', message: String((err as Error)?.message ?? err) };
  }
  const chunks: Blob[] = [];
  let elapsed = 0;
  let segmentStart = Date.now();
  let finished: Promise<Recording> | null = null;
  const maxMs = opts.maxMs ?? 5 * 60_000;

  // Input level meter (best effort: AudioContext may be unavailable).
  let levelTimer: ReturnType<typeof setInterval> | undefined;
  let audioCtx: AudioContext | undefined;
  try {
    if (opts.onLevel && typeof AudioContext !== 'undefined') {
      audioCtx = new AudioContext();
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      audioCtx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      levelTimer = setInterval(() => {
        analyser.getByteTimeDomainData(data);
        let peak = 0;
        for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128);
        opts.onLevel?.(rec.state === 'recording' ? Math.min(1, peak * 1.6) : 0);
      }, 100);
    }
  } catch {
    /* meter is optional */
  }

  const elapsedMs = () => elapsed + (rec.state === 'recording' ? Date.now() - segmentStart : 0);
  const release = () => {
    clearInterval(levelTimer);
    clearTimeout(capTimer);
    stopTracks();
    audioCtx?.close().catch(() => {});
  };
  const finish = (): Promise<Recording> => {
    if (finished) return finished;
    finished = new Promise<Recording>((resolve) => {
      const durationMs = elapsedMs();
      rec.onstop = () => {
        release();
        const type = rec.mimeType || mimeType || 'audio/webm';
        resolve({ blob: new Blob(chunks, { type }), mimeType: type, durationMs });
      };
      try {
        if (rec.state === 'inactive') rec.onstop(new Event('stop'));
        else rec.stop();
      } catch {
        // The recorder failed to stop: release the mic and keep what was captured.
        rec.onstop?.(new Event('stop'));
      }
    });
    return finished;
  };

  rec.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };
  let capTimer: ReturnType<typeof setTimeout> | undefined;
  const armCap = () => {
    clearTimeout(capTimer);
    capTimer = setTimeout(() => finish().then((r) => opts.onAutoStop?.(r)), Math.max(0, maxMs - elapsed));
  };
  try {
    rec.start(1000);
  } catch (err) {
    release();
    return { status: 'error', message: String((err as Error)?.message ?? err) };
  }
  segmentStart = Date.now();
  armCap();

  return {
    status: 'ok',
    value: {
      pause() {
        if (rec.state !== 'recording') return;
        elapsed += Date.now() - segmentStart;
        rec.pause();
        clearTimeout(capTimer);
      },
      resume() {
        if (rec.state !== 'paused') return;
        segmentStart = Date.now();
        rec.resume();
        armCap();
      },
      stop: finish,
      cancel() {
        chunks.length = 0;
        rec.onstop = null;
        try {
          if (rec.state !== 'inactive') rec.stop();
        } catch {
          /* the recorder failed to stop — the microphone is still released below */
        } finally {
          release();
        }
      },
      state: () => rec.state as 'recording' | 'paused' | 'inactive',
      elapsedMs,
    },
  };
}

// ─── Drafts (IndexedDB, this device only) ───────────────────────────────────

const DB = 'iluase-audio-drafts';
const STORE = 'drafts';

export interface AudioDraft extends Recording {
  /** `${ownerId}::${place}` — one draft per member per place. */
  key: string;
  ownerId: string;
  savedAt: number;
}

/** Drafts older than this are deleted, never offered back. */
export const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60_000;

export const draftKey = (ownerId: string, place: string) => `${ownerId}::${place}`;

/** A stored draft may only be offered to its owner, and only while fresh. */
export function isDraftUsable(d: Pick<AudioDraft, 'ownerId' | 'savedAt'> | null | undefined, ownerId: string, now = Date.now()): boolean {
  return !!d && !!ownerId && d.ownerId === ownerId && now - d.savedAt < DRAFT_MAX_AGE_MS;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'key' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const r = run(db.transaction(STORE, mode).objectStore(STORE));
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  } finally {
    db.close();
  }
}

/** Keep an unfinished recording (for this member, at this place) so it survives the app being closed. */
export async function saveDraft(ownerId: string, place: string, rec: Recording): Promise<boolean> {
  if (!ownerId) return false;
  try {
    await tx('readwrite', (s) => s.put({ key: draftKey(ownerId, place), ownerId, ...rec, savedAt: Date.now() } satisfies AudioDraft));
    return true;
  } catch {
    return false;
  }
}

/** This member's fresh draft for this place, or null (expired drafts are deleted). */
export async function loadDraft(ownerId: string, place: string, now = Date.now()): Promise<AudioDraft | null> {
  if (!ownerId) return null;
  try {
    const d = ((await tx('readonly', (s) => s.get(draftKey(ownerId, place)))) as AudioDraft | undefined) ?? null;
    if (isDraftUsable(d, ownerId, now)) return d;
    if (d) await deleteDraft(ownerId, place);
    return null;
  } catch {
    return null;
  }
}

export async function deleteDraft(ownerId: string, place: string): Promise<void> {
  try {
    await tx('readwrite', (s) => s.delete(draftKey(ownerId, place)));
  } catch {
    /* nothing to delete */
  }
}

/** Delete every draft that isn't this member's or has expired (run when the recorder opens). */
export async function purgeDrafts(ownerId: string, now = Date.now()): Promise<number> {
  try {
    const all = (await tx('readonly', (s) => s.getAll())) as AudioDraft[];
    const stale = all.filter((d) => !isDraftUsable(d, ownerId, now));
    for (const d of stale) await tx('readwrite', (s) => s.delete(d.key));
    return stale.length;
  } catch {
    return 0;
  }
}

/** mm:ss for a duration. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
