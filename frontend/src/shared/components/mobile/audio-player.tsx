/**
 * Audio player for lessons and teachings (audit MD-05): play/pause, ±15 s,
 * speed (1× / 1.25× / 1.5× / 2×), resume where you left off (this device),
 * and lock-screen / headphone controls through the Media Session API.
 *
 * Background playback on iOS needs UIBackgroundModes=audio (set in Info.plist);
 * Android keeps WebView audio playing in the background on most devices, but a
 * foreground service (K-5) is needed for guaranteed playback — unverified.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, RotateCw } from 'lucide-react';
import { formatDuration } from '@/lib/native';

const RATES = [1, 1.25, 1.5, 2] as const;
/**
 * Keyed by a stable id (e.g. `lesson:<id>`), never the audio URL — a URL can
 * carry a signed query string, which must not end up in localStorage.
 */
const posKey = (progressKey: string) => `audio-pos:${progressKey}`;

export function savedPosition(progressKey: string | undefined): number {
  if (!progressKey) return 0;
  try {
    return Number(localStorage.getItem(posKey(progressKey))) || 0;
  } catch {
    return 0;
  }
}

function writePosition(progressKey: string | undefined, seconds: number | null): void {
  if (!progressKey) return; // no stable id: don't remember a position
  try {
    if (seconds === null) localStorage.removeItem(posKey(progressKey));
    else localStorage.setItem(posKey(progressKey), String(Math.floor(seconds)));
  } catch {
    /* ignore */
  }
}

interface Props {
  src: string;
  /** Stable identifier for resuming (e.g. `lesson:<id>`). Omit to not remember the position. */
  progressKey?: string;
  title: string;
  /** e.g. course name — shown on the lock screen. */
  subtitle?: string;
  artworkUrl?: string;
  onEnded?: () => void;
}

export const AudioPlayer: React.FC<Props> = ({ src, progressKey, title, subtitle, artworkUrl, onEnded }) => {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState<(typeof RATES)[number]>(1);

  const seekBy = (s: number) => {
    const a = ref.current;
    if (a) a.currentTime = Math.max(0, Math.min((a.duration || Infinity) - 0.25, a.currentTime + s));
  };

  // Lock screen / headphone controls.
  useEffect(() => {
    const ms = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined;
    if (!ms || typeof MediaMetadata === 'undefined') return;
    ms.metadata = new MediaMetadata({ title, artist: subtitle ?? 'Ìlú Àṣẹ', album: 'Ìlú Àṣẹ', artwork: artworkUrl ? [{ src: artworkUrl, sizes: '512x512' }] : [] });
    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ['play', () => ref.current?.play()],
      ['pause', () => ref.current?.pause()],
      ['seekbackward', () => seekBy(-15)],
      ['seekforward', () => seekBy(15)],
    ];
    for (const [a, h] of handlers) {
      try {
        ms.setActionHandler(a, h);
      } catch {
        /* action not supported here */
      }
    }
    return () => {
      for (const [a] of handlers) {
        try {
          ms.setActionHandler(a, null);
        } catch {
          /* ignore */
        }
      }
    };
  }, [title, subtitle, artworkUrl]);

  useEffect(() => {
    if (ref.current) ref.current.playbackRate = rate;
  }, [rate]);

  return (
    <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
      <audio
        ref={ref}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const a = e.currentTarget;
          setDuration(a.duration || 0);
          const resumeAt = savedPosition(progressKey);
          if (resumeAt > 5 && resumeAt < (a.duration || 0) - 5) a.currentTime = resumeAt;
          a.playbackRate = rate;
        }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          setTime(t);
          if (Math.floor(t) % 5 === 0) writePosition(progressKey, t);
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          writePosition(progressKey, null);
          onEnded?.();
        }}
      />
      <div>
        <p className="font-medium text-foreground">{title}</p>
        {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      <input
        type="range"
        min={0}
        max={Math.max(1, duration)}
        step={1}
        value={Math.min(time, duration || 0)}
        onChange={(e) => {
          if (ref.current) ref.current.currentTime = Number(e.target.value);
        }}
        aria-label="Position"
        aria-valuetext={`${formatDuration(time * 1000)} of ${formatDuration(duration * 1000)}`}
        className="w-full accent-primary"
      />
      <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
        <span>{formatDuration(time * 1000)}</span>
        <span>{formatDuration(duration * 1000)}</span>
      </div>
      <div className="flex items-center justify-center gap-4">
        <button type="button" onClick={() => seekBy(-15)} aria-label="Back 15 seconds" className="h-12 w-12 rounded-full inline-flex items-center justify-center text-foreground active:bg-muted">
          <RotateCcw size={22} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => (playing ? ref.current?.pause() : ref.current?.play())}
          aria-label={playing ? 'Pause' : 'Play'}
          className="h-14 w-14 rounded-full bg-primary text-primary-foreground inline-flex items-center justify-center"
        >
          {playing ? <Pause size={26} aria-hidden="true" /> : <Play size={26} aria-hidden="true" />}
        </button>
        <button type="button" onClick={() => seekBy(15)} aria-label="Forward 15 seconds" className="h-12 w-12 rounded-full inline-flex items-center justify-center text-foreground active:bg-muted">
          <RotateCw size={22} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setRate(RATES[(RATES.indexOf(rate) + 1) % RATES.length])}
          aria-label={`Playback speed ${rate}×`}
          className="h-12 min-w-[56px] px-2 rounded-full border border-border text-sm font-semibold text-foreground"
        >
          {rate}×
        </button>
      </div>
    </div>
  );
};
