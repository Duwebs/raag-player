import React, { useEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import {
  BellRing,
  CheckCircle2,
  Download,
  Minus,
  Pause,
  Play,
  Plus,
  Scissors,
  Settings,
  ShieldAlert,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { Track } from '../types';
import {
  canWriteSystemSettings,
  isNativeAndroid,
  isRingtonePluginAvailable,
  openSystemWriteSettings,
  trimAndSetNativeRingtone,
} from '../utils/nativeAudioBridge';
import {
  blobToBase64,
  computeWaveformPeaks,
  encodeAudioBufferSliceToWav,
  extractTrackAudioBuffer,
} from '../utils/ringtoneAudio';
import { AnimatedBottomSheet } from './MotionPrimitives';
import { RaagLogo } from './RaagLogo';

interface RingtoneStudioSheetProps {
  isOpen: boolean;
  track: Track | null;
  onClose: () => void;
  onNotify?: (message: string, type?: 'info' | 'success' | 'error', durationMs?: number) => void;
  onPauseMainPlayer?: () => void;
}

const MIN_CLIP_SEC = 5;
const MAX_CLIP_SEC = 40;
const DEFAULT_CLIP_SEC = 30;
const BAR_COUNT = 72;

function formatTimeSec(sec: number): string {
  const safe = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const RingtoneStudioSheet: React.FC<RingtoneStudioSheetProps> = ({
  isOpen,
  track,
  onClose,
  onNotify,
  onPauseMainPlayer,
}) => {
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [totalDuration, setTotalDuration] = useState(45);
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(30);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [previewPos, setPreviewPos] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [needsWritePermission, setNeedsWritePermission] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSuccess, setStatusSuccess] = useState<string | null>(null);
  const [draggingHandle, setDraggingHandle] = useState<'start' | 'end' | null>(null);

  const waveRef = useRef<HTMLDivElement>(null);
  const previewCtxRef = useRef<AudioContext | null>(null);
  const previewSrcRef = useRef<AudioBufferSourceNode | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number>(0);
  const awaitingSettingsGrantRef = useRef(false);

  const stopPreview = () => {
    cancelAnimationFrame(rafRef.current);
    if (previewSrcRef.current) {
      try {
        previewSrcRef.current.stop();
        previewSrcRef.current.disconnect();
      } catch {
        // ignore already stopped
      }
      previewSrcRef.current = null;
    }
    if (previewCtxRef.current) {
      previewCtxRef.current.close().catch(() => {});
      previewCtxRef.current = null;
    }
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.src = '';
      previewAudioRef.current = null;
    }
    setIsPreviewing(false);
  };

  // Load waveform buffer & reset trim window whenever opened for a track
  useEffect(() => {
    if (!isOpen || !track) {
      stopPreview();
      setNeedsWritePermission(false);
      setStatusError(null);
      setStatusSuccess(null);
      awaitingSettingsGrantRef.current = false;
      return;
    }

    let cancelled = false;
    const baseDur = track.duration && track.duration > 6 ? track.duration : 45;
    const initStart = baseDur > 55 ? Math.round(baseDur * 0.15) : 0;
    const initEnd = Math.min(baseDur, initStart + DEFAULT_CLIP_SEC);

    setTotalDuration(baseDur);
    setStartSec(initStart);
    setEndSec(initEnd);
    setPreviewPos(initStart);
    setAudioBuffer(null);
    setNeedsWritePermission(false);
    setStatusError(null);
    setStatusSuccess(null);
    setIsAnalyzing(true);

    extractTrackAudioBuffer(track)
      .then((buf) => {
        if (cancelled) return;
        if (buf && buf.duration > 2) {
          setAudioBuffer(buf);
          const actualDur = buf.duration;
          const nextStart = actualDur > 55 ? Math.round(actualDur * 0.15) : 0;
          const nextEnd = Math.min(actualDur, nextStart + DEFAULT_CLIP_SEC);
          setTotalDuration(actualDur);
          setStartSec(nextStart);
          setEndSec(nextEnd);
          setPreviewPos(nextStart);
        }
      })
      .finally(() => {
        if (!cancelled) setIsAnalyzing(false);
      });

    return () => {
      cancelled = true;
      stopPreview();
    };
  }, [isOpen, track?.id]);

  // Auto-resume & finish setting ringtone after returning from Android WRITE_SETTINGS screen
  useEffect(() => {
    if (!isOpen || !isNativeAndroid()) return;
    const subPromise = CapApp.addListener('appStateChange', async (state) => {
      if (state.isActive && awaitingSettingsGrantRef.current) {
        const granted = await canWriteSystemSettings();
        if (granted) {
          awaitingSettingsGrantRef.current = false;
          setNeedsWritePermission(false);
          performApplyRingtone();
        }
      }
    });
    return () => {
      subPromise.then((h) => h.remove()).catch(() => {});
    };
  });

  const peaks = useMemo(
    () => computeWaveformPeaks(audioBuffer, BAR_COUNT, track?.id || track?.title || 'raag'),
    [audioBuffer, track?.id, track?.title]
  );

  const minClip = Math.min(MIN_CLIP_SEC, Math.max(1, totalDuration));
  const clipLength = Math.max(0, endSec - startSec);

  const clampStart = (rawStart: number) => {
    const clamped = Math.max(0, Math.min(endSec - minClip, rawStart));
    const adjustedEnd =
      endSec - clamped > MAX_CLIP_SEC ? clamped + MAX_CLIP_SEC : endSec;
    setStartSec(clamped);
    setEndSec(adjustedEnd);
    if (previewPos < clamped || previewPos > adjustedEnd) {
      setPreviewPos(clamped);
    }
  };

  const clampEnd = (rawEnd: number) => {
    const clamped = Math.min(totalDuration, Math.max(startSec + minClip, rawEnd));
    const adjustedStart =
      clamped - startSec > MAX_CLIP_SEC ? clamped - MAX_CLIP_SEC : startSec;
    setStartSec(adjustedStart);
    setEndSec(clamped);
    if (previewPos < adjustedStart || previewPos > clamped) {
      setPreviewPos(adjustedStart);
    }
  };

  const updateHandleFromClientX = (clientX: number, which: 'start' | 'end') => {
    const el = waveRef.current;
    if (!el || totalDuration <= 0) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const sec = ratio * totalDuration;
    if (which === 'start') {
      clampStart(sec);
    } else {
      clampEnd(sec);
    }
  };

  const togglePreviewLoop = async () => {
    if (!track) return;
    if (isPreviewing) {
      stopPreview();
      return;
    }

    setStatusError(null);
    onPauseMainPlayer?.();

    if (audioBuffer) {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        await ctx.resume();
        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        source.loop = true;
        source.loopStart = startSec;
        source.loopEnd = Math.max(startSec + 0.5, Math.min(audioBuffer.duration, endSec));
        source.connect(ctx.destination);
        source.start(0, startSec);

        previewCtxRef.current = ctx;
        previewSrcRef.current = source;
        setIsPreviewing(true);

        const startedAt = ctx.currentTime;
        const loopDur = Math.max(0.5, source.loopEnd - startSec);
        const tick = () => {
          if (!previewCtxRef.current) return;
          const elapsed = (previewCtxRef.current.currentTime - startedAt) % loopDur;
          setPreviewPos(startSec + elapsed);
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
        return;
      } catch {
        stopPreview();
      }
    }

    // Fallback HTML5 <audio> slice loop
    if (track.url) {
      const audio = new Audio(track.url);
      previewAudioRef.current = audio;
      audio.currentTime = startSec;
      const onTime = () => {
        if (!previewAudioRef.current) return;
        if (audio.currentTime >= endSec || audio.currentTime < startSec) {
          audio.currentTime = startSec;
        }
        setPreviewPos(audio.currentTime);
      };
      audio.addEventListener('timeupdate', onTime);
      try {
        await audio.play();
        setIsPreviewing(true);
      } catch {
        stopPreview();
        setStatusError('Tap Play again to preview this track');
      }
    }
  };

  const downloadWavClipOnWeb = (wavBlob: Blob, filename: string) => {
    const url = URL.createObjectURL(wavBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const performApplyRingtone = async () => {
    if (!track || isSaving) return;
    stopPreview();
    setStatusError(null);
    setStatusSuccess(null);
    setIsSaving(true);

    try {
      const cleanTitle = (track.title || 'Track').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'Track';

      if (isNativeAndroid() && isRingtonePluginAvailable()) {
        const hasWritePerm = await canWriteSystemSettings();
        if (!hasWritePerm) {
          setNeedsWritePermission(true);
          setIsSaving(false);
          return;
        }

        const isNativeCompressed = Boolean(
          (track.filePath || track.contentUri) &&
            /mp3|m4a|aac|mp4/i.test(track.format || track.filePath || '')
        );

        let wavBase64: string | undefined = undefined;
        let workingBuffer = audioBuffer;
        if (!isNativeCompressed) {
          if (!workingBuffer) {
            workingBuffer = await extractTrackAudioBuffer(track);
          }
          if (workingBuffer) {
            const wavBlob = encodeAudioBufferSliceToWav(workingBuffer, startSec, endSec);
            wavBase64 = await blobToBase64(wavBlob);
          }
        }

        const result = await trimAndSetNativeRingtone({
          filePath: track.filePath,
          contentUri: track.contentUri,
          audioBase64: wavBase64,
          startSec,
          endSec,
          title: track.title || cleanTitle,
        });

        const msg = `Ringtone set: ${result.fileName || `Raag_${cleanTitle}`}`;
        setStatusSuccess(msg);
        onNotify?.(msg, 'success', 3600);
        window.setTimeout(() => onClose(), 1100);
        return;
      }

      // Web fallback: slice decoded AudioBuffer cleanly and download WAV clip
      let workingBuffer = audioBuffer;
      if (!workingBuffer) {
        workingBuffer = await extractTrackAudioBuffer(track);
      }
      if (!workingBuffer) {
        throw new Error('Audio track is unavailable for browser slicing');
      }

      const wavBlob = encodeAudioBufferSliceToWav(workingBuffer, startSec, endSec);
      const dlName = `Raag_${cleanTitle.slice(0, 36)}.wav`;
      downloadWavClipOnWeb(wavBlob, dlName);

      const msg = `Saved ${dlName} (${Math.round(clipLength)}s clip)`;
      setStatusSuccess(msg);
      onNotify?.(msg, 'success', 3400);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === 'WRITE_SETTINGS_REQUIRED') {
        setNeedsWritePermission(true);
      } else {
        const msg = err instanceof Error ? err.message : 'Unable to save trimmed ringtone';
        setStatusError(msg);
        onNotify?.(msg, 'error', 3600);
      }
    } finally {
      setIsSaving(false);
    }
  };

  if (!track) return null;

  const startPct = totalDuration > 0 ? (startSec / totalDuration) * 100 : 0;
  const endPct = totalDuration > 0 ? (endSec / totalDuration) * 100 : 100;
  const playPct = totalDuration > 0 ? (previewPos / totalDuration) * 100 : startPct;

  return (
    <AnimatedBottomSheet
      isOpen={isOpen}
      onClose={() => {
        stopPreview();
        onClose();
      }}
      zIndexClass="z-[75]"
      backgroundColor="#0C0B10"
      borderColor="#262038"
      maxHeightClass="max-h-[90dvh]"
    >
      <div className="px-5 pb-7 pt-1 space-y-4 text-white select-none">
        {/* Top Studio Title & Track Pill */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#6D28D9]/20 border border-[#8B5CF6]/40 flex items-center justify-center shrink-0">
              <Scissors className="w-5 h-5 text-[#A78BFA]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-extrabold tracking-tight leading-none">
                  Ringtone Studio
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-[#6D28D9]/25 border border-[#8B5CF6]/40 text-[10px] font-bold text-[#DDD6FE] font-mono">
                  {Math.round(clipLength)}s
                </span>
              </div>
              <p className="text-xs text-zinc-400 truncate mt-1">
                {track.title} · {track.artist}
              </p>
            </div>
          </div>

          <div className="w-10 h-10 rounded-xl overflow-hidden shrink-0 border border-white/10 bg-[#F8F7FC] flex items-center justify-center">
            {track.coverArt ? (
              <img src={track.coverArt} alt={track.title} className="w-full h-full object-cover" />
            ) : (
              <RaagLogo size={32} contained={false} />
            )}
          </div>
        </div>

        {/* WRITE_SETTINGS Explanation Prompt */}
        {needsWritePermission && (
          <div className="rounded-2xl bg-[#19132B] border border-[#7C3AED]/50 p-4 space-y-3 animate-in fade-in duration-200">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#6D28D9]/25 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5 text-[#C4B5FD]" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-white">Allow Modify System Settings</h4>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  Android requires <strong>Modify system settings</strong> permission so Raag Player can assign your trimmed clip as your default phone ringtone.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setNeedsWritePermission(false)}
                className="flex-1 min-h-[42px] rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-zinc-300"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  awaitingSettingsGrantRef.current = true;
                  await openSystemWriteSettings();
                }}
                className="flex-[1.5] min-h-[42px] rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-xs font-bold text-white flex items-center justify-center gap-1.5 shadow-lg shadow-[#6D28D9]/30"
              >
                <Settings className="w-4 h-4" />
                <span>Allow in Settings</span>
              </button>
            </div>
          </div>
        )}

        {/* Interactive Waveform Range Trimmer */}
        <div className="rounded-[22px] bg-[#13111C] border border-white/10 p-4 space-y-3">
          <div className="flex items-center justify-between text-[11px] text-zinc-400 font-medium">
            <span className="flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5 text-[#A78BFA]" />
              <span>{isAnalyzing ? 'Decoding waveform...' : 'Drag handles (5s – 40s window)'}</span>
            </span>
            <span className="font-mono text-[#C4B5FD]">
              {formatTimeSec(startSec)} — {formatTimeSec(endSec)}
            </span>
          </div>

          <div
            ref={waveRef}
            onPointerMove={(e) => {
              if (draggingHandle) updateHandleFromClientX(e.clientX, draggingHandle);
            }}
            onPointerUp={() => setDraggingHandle(null)}
            onPointerCancel={() => setDraggingHandle(null)}
            className="relative h-28 w-full flex items-center touch-none select-none px-1"
          >
            {/* Inactive Left & Right Shade Masks */}
            <div
              className="absolute inset-y-1 left-0 rounded-l-xl bg-black/45 pointer-events-none z-10"
              style={{ width: `${startPct}%` }}
            />
            <div
              className="absolute inset-y-1 right-0 rounded-r-xl bg-black/45 pointer-events-none z-10"
              style={{ width: `${Math.max(0, 100 - endPct)}%` }}
            />

            {/* Active Royal Purple Highlight Box */}
            <div
              className="absolute inset-y-1 border-y-2 border-[#8B5CF6] bg-[#6D28D9]/15 pointer-events-none z-10"
              style={{
                left: `${startPct}%`,
                width: `${Math.max(2, endPct - startPct)}%`,
              }}
            />

            {/* Waveform Bars */}
            <div className="w-full h-20 flex items-center justify-between gap-[2px]">
              {peaks.map((amp, i) => {
                const barPct = (i / (BAR_COUNT - 1)) * 100;
                const inside = barPct >= startPct && barPct <= endPct;
                return (
                  <span
                    key={i}
                    className="flex-1 rounded-full transition-colors duration-100"
                    style={{
                      height: `${Math.round(amp * 100)}%`,
                      background: inside
                        ? 'linear-gradient(180deg, #C4B5FD 0%, #7C3AED 55%, #6D28D9 100%)'
                        : 'rgba(255, 255, 255, 0.16)',
                    }}
                  />
                );
              })}
            </div>

            {/* Live Preview Loop Playhead */}
            {isPreviewing && (
              <div
                className="absolute inset-y-0 w-0.5 bg-white shadow-[0_0_8px_#fff] pointer-events-none z-20"
                style={{ left: `${playPct}%` }}
              />
            )}

            {/* Draggable Start Range Handle */}
            <div
              role="slider"
              aria-label="Ringtone start time"
              aria-valuemin={0}
              aria-valuemax={Math.round(totalDuration)}
              aria-valuenow={Math.round(startSec)}
              onPointerDown={(e) => {
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                setDraggingHandle('start');
              }}
              onPointerMove={(e) => {
                if (draggingHandle === 'start') {
                  updateHandleFromClientX(e.clientX, 'start');
                }
              }}
              onPointerUp={(e) => {
                setDraggingHandle(null);
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
              }}
              className="absolute inset-y-0 -translate-x-1/2 w-6 flex items-center justify-center cursor-ew-resize z-30 touch-none"
              style={{ left: `${startPct}%` }}
            >
              <div className="w-2.5 h-24 rounded-full bg-white border-2 border-[#6D28D9] shadow-lg flex flex-col items-center justify-center gap-0.5">
                <span className="w-1 h-4 rounded-full bg-[#6D28D9]" />
              </div>
            </div>

            {/* Draggable End Range Handle */}
            <div
              role="slider"
              aria-label="Ringtone end time"
              aria-valuemin={0}
              aria-valuemax={Math.round(totalDuration)}
              aria-valuenow={Math.round(endSec)}
              onPointerDown={(e) => {
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                setDraggingHandle('end');
              }}
              onPointerMove={(e) => {
                if (draggingHandle === 'end') {
                  updateHandleFromClientX(e.clientX, 'end');
                }
              }}
              onPointerUp={(e) => {
                setDraggingHandle(null);
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
              }}
              className="absolute inset-y-0 -translate-x-1/2 w-6 flex items-center justify-center cursor-ew-resize z-30 touch-none"
              style={{ left: `${endPct}%` }}
            >
              <div className="w-2.5 h-24 rounded-full bg-white border-2 border-[#6D28D9] shadow-lg flex flex-col items-center justify-center gap-0.5">
                <span className="w-1 h-4 rounded-full bg-[#6D28D9]" />
              </div>
            </div>
          </div>

          {/* Precision Start / End Stepper Controls */}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <div className="rounded-xl bg-[#1A1726] border border-white/5 px-2.5 py-2 flex items-center justify-between">
              <button
                onClick={() => clampStart(startSec - 1)}
                className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center active:scale-90"
                aria-label="Decrease start time"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <div className="text-center">
                <span className="text-[10px] uppercase tracking-wider text-zinc-400 block leading-none">
                  Start
                </span>
                <span className="text-xs font-mono font-bold text-white">
                  {formatTimeSec(startSec)}
                </span>
              </div>
              <button
                onClick={() => clampStart(startSec + 1)}
                className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center active:scale-90"
                aria-label="Increase start time"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="rounded-xl bg-[#1A1726] border border-white/5 px-2.5 py-2 flex items-center justify-between">
              <button
                onClick={() => clampEnd(endSec - 1)}
                className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center active:scale-90"
                aria-label="Decrease end time"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <div className="text-center">
                <span className="text-[10px] uppercase tracking-wider text-zinc-400 block leading-none">
                  End
                </span>
                <span className="text-xs font-mono font-bold text-white">
                  {formatTimeSec(endSec)}
                </span>
              </div>
              <button
                onClick={() => clampEnd(endSec + 1)}
                className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center active:scale-90"
                aria-label="Increase end time"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Status Messages */}
        {statusError && (
          <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300 font-medium text-center">
            {statusError}
          </div>
        )}
        {statusSuccess && (
          <div className="px-3.5 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300 font-medium flex items-center justify-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusSuccess}</span>
          </div>
        )}

        {/* Action Footer: Preview Loop + Set Ringtone */}
        <div className="flex items-center gap-3 pt-1">
          <button
            onClick={togglePreviewLoop}
            className={`min-h-[50px] px-4 rounded-2xl border font-bold text-sm flex items-center justify-center gap-2 transition-all active:scale-95 ${
              isPreviewing
                ? 'bg-[#6D28D9]/25 border-[#8B5CF6] text-[#EDE9FE]'
                : 'bg-[#171522] border-white/15 text-white hover:bg-[#1E1B2B]'
            }`}
          >
            {isPreviewing ? (
              <>
                <Pause className="w-4 h-4 fill-current" />
                <span>Stop Loop</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-current" />
                <span>Preview Loop</span>
              </>
            )}
          </button>

          <button
            onClick={performApplyRingtone}
            disabled={isSaving}
            className="flex-1 min-h-[50px] px-5 rounded-2xl bg-[#6D28D9] hover:bg-[#5B21B6] active:scale-[0.98] text-white font-bold text-sm shadow-[0_10px_24px_rgba(109,40,217,0.38)] flex items-center justify-center gap-2 transition-all disabled:opacity-65"
          >
            {isSaving ? (
              <>
                <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                <span>Saving Clip...</span>
              </>
            ) : isNativeAndroid() ? (
              <>
                <BellRing className="w-4 h-4" />
                <span>Set as Ringtone</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>Export Ringtone</span>
              </>
            )}
          </button>
        </div>

        <p className="text-[11px] text-center text-zinc-500 flex items-center justify-center gap-1">
          <Sparkles className="w-3 h-3 text-[#8B5CF6]" />
          <span>
            {isNativeAndroid()
              ? 'Saves clip to Music/Ringtones & registers in Android RingtoneManager'
              : 'Downloads lossless trimmed WAV clip on web browser'}
          </span>
        </p>
      </div>
    </AnimatedBottomSheet>
  );
};
