/**
 * Voice recorder (audit MD-04): record, pause/resume, level meter, timer,
 * listen back, discard or use. Drafts are kept on this device so a recording
 * survives the app being backgrounded or closed; going to the background
 * (a call, Siri, switching apps) pauses and saves the draft.
 *
 * Not wired to any screen yet: audio needs somewhere to be stored (backend
 * B-6/B-7, owner decision). 1:1 voice messages stay off — messaging is paused.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, Pause, Play, Square, Trash2, Check } from 'lucide-react';
import { startRecording, saveDraft, loadDraft, deleteDraft, purgeDrafts, formatDuration, type Recording, type RecorderHandle } from '@/lib/native';

type Phase = 'idle' | 'recording' | 'paused' | 'review';

interface Props {
  /** The signed-in member: drafts belong to them and are never shown to anyone else. */
  ownerId: string;
  /** Where the draft belongs, e.g. `forum-reply:<threadId>` — one draft per member per place. */
  place: string;
  maxMs?: number;
  onUse: (recording: Recording) => void;
  onMessage: (message: string) => void;
}

export const AudioRecorder: React.FC<Props> = ({ ownerId, place, maxMs = 5 * 60_000, onUse, onMessage }) => {
  const [phase, setPhase] = useState<Phase>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const handle = useRef<RecorderHandle | null>(null);
  const starting = useRef(false);
  const previewRef = useRef<string | null>(null);
  /** Bumped whenever the member or place changes: late async results from before are dropped. */
  const generation = useRef(0);

  const showReview = useCallback((r: Recording) => {
    setRecording(r);
    setPreviewUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      previewRef.current = URL.createObjectURL(r.blob);
      return previewRef.current;
    });
    setElapsed(r.durationMs);
    setPhase('review');
  }, []);

  // Member or place changed: discard whatever belonged to the previous one at once,
  // then clear other members' and expired drafts and restore this member's draft.
  useEffect(() => {
    generation.current += 1;
    handle.current?.cancel();
    handle.current = null;
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = null;
    setPreviewUrl(null);
    setRecording(null);
    setElapsed(0);
    setLevel(0);
    setPhase('idle');
    let alive = true;
    purgeDrafts(ownerId)
      .then(() => loadDraft(ownerId, place))
      .then((d) => {
        if (alive && d) showReview(d);
      });
    return () => {
      alive = false;
    };
  }, [ownerId, place, showReview]);

  // Timer while recording.
  useEffect(() => {
    if (phase !== 'recording') return;
    const t = setInterval(() => setElapsed(handle.current?.elapsedMs() ?? 0), 250);
    return () => clearInterval(t);
  }, [phase]);

  const finishAndKeep = useCallback(async () => {
    const h = handle.current;
    if (!h) return;
    handle.current = null;
    const gen = generation.current;
    const r = await h.stop();
    if (gen !== generation.current) return; // member/place changed meanwhile: keep nothing
    await saveDraft(ownerId, place, r);
    showReview(r);
  }, [ownerId, place, showReview]);

  // Interruption: app backgrounded / page hidden → pause and save what we have.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden' && handle.current?.state() === 'recording') {
        void finishAndKeep();
      }
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [finishAndKeep]);

  // Release the microphone and the preview if the screen goes away. Bumping the
  // generation also makes a start still waiting on the microphone permission
  // cancel its handle when it resolves, and drop any late stop/auto-stop result.
  useEffect(
    () => () => {
      generation.current += 1;
      handle.current?.cancel();
      handle.current = null;
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    },
    [],
  );

  const start = async () => {
    if (starting.current || handle.current) return; // one recording at a time
    starting.current = true;
    const gen = generation.current;
    const owner = ownerId;
    const where = place;
    const r = await startRecording({ maxMs, onLevel: setLevel, onAutoStop: async (rec) => {
      if (gen !== generation.current) return;
      handle.current = null;
      await saveDraft(owner, where, rec);
      showReview(rec);
      onMessage('That’s the longest a recording can be — listen back, then use it or record again.');
    } }).finally(() => {
      starting.current = false;
    });
    if (gen !== generation.current) {
      // The member or place changed while the microphone was starting: never hand it to the new one.
      if (r.status === 'ok') r.value.cancel();
      return;
    }
    if (r.status === 'ok') {
      handle.current = r.value;
      setElapsed(0);
      setPhase('recording');
      return;
    }
    onMessage(
      r.status === 'blocked'
        ? 'Microphone access is off for Ìlú Àṣẹ. You can turn it on in Settings.'
        : r.status === 'unsupported'
          ? 'Recording isn’t available on this device.'
          : 'Couldn’t start recording. Please try again.',
    );
  };

  const discard = async () => {
    handle.current?.cancel();
    handle.current = null;
    await deleteDraft(ownerId, place);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewRef.current = null;
    setPreviewUrl(null);
    setRecording(null);
    setElapsed(0);
    setPhase('idle');
  };

  const btn = 'min-h-[48px] min-w-[48px] rounded-full inline-flex items-center justify-center gap-2 px-4 text-sm font-semibold';

  return (
    <div className="rounded-2xl border border-border bg-card p-4 space-y-3" aria-live="polite">
      <div className="flex items-center gap-3">
        <span className="font-mono text-lg tabular-nums text-foreground" aria-label={`Recorded ${formatDuration(elapsed)}`}>
          {formatDuration(elapsed)}
        </span>
        <span className="text-xs text-muted-foreground">/ {formatDuration(maxMs)}</span>
        <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden" aria-hidden="true">
          <div className="h-full bg-primary transition-[width] duration-100" style={{ width: `${Math.round((phase === 'recording' ? level : 0) * 100)}%` }} />
        </div>
      </div>

      {phase === 'review' && previewUrl && <audio src={previewUrl} controls className="w-full" aria-label="Your recording" />}

      <div className="flex items-center gap-2">
        {phase === 'idle' && (
          <button type="button" onClick={start} className={`${btn} bg-primary text-primary-foreground`}>
            <Mic size={18} aria-hidden="true" /> Record
          </button>
        )}
        {phase === 'recording' && (
          <>
            <button type="button" onClick={() => { handle.current?.pause(); setPhase('paused'); }} className={`${btn} border border-border text-foreground`} aria-label="Pause recording">
              <Pause size={18} aria-hidden="true" />
            </button>
            <button type="button" onClick={finishAndKeep} className={`${btn} bg-primary text-primary-foreground`}>
              <Square size={16} aria-hidden="true" /> Stop
            </button>
          </>
        )}
        {phase === 'paused' && (
          <>
            <button type="button" onClick={() => { handle.current?.resume(); setPhase('recording'); }} className={`${btn} border border-border text-foreground`}>
              <Play size={18} aria-hidden="true" /> Resume
            </button>
            <button type="button" onClick={finishAndKeep} className={`${btn} bg-primary text-primary-foreground`}>
              <Square size={16} aria-hidden="true" /> Stop
            </button>
          </>
        )}
        {(phase === 'paused' || phase === 'review') && (
          <button type="button" onClick={discard} className={`${btn} text-muted-foreground`} aria-label="Discard recording">
            <Trash2 size={18} aria-hidden="true" />
          </button>
        )}
        {phase === 'review' && recording && (
          <button
            type="button"
            onClick={async () => {
              onUse(recording);
              await deleteDraft(ownerId, place);
            }}
            className={`${btn} bg-primary text-primary-foreground ml-auto`}
          >
            <Check size={18} aria-hidden="true" /> Use recording
          </button>
        )}
      </div>
    </div>
  );
};
