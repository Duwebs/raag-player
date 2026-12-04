/**
 * VoiceListeningSheet.tsx
 * Overhauled Flagship Frosted Aurora "Hey Raag" Voice UI Overlay.
 *
 * Design Language:
 * - Royal Purple (#7C3AED / #6D28D9) & Matte Dark (#050505)
 * - Screen-Edge Ambient Viewport Glow (`box-shadow: inset 0 0 24px rgba(139, 92, 246, 0.45)`)
 * - Centered Typography: "• HEY RAAG • LISTENING..." & bold white transcript e.g. "“Play O Sanam...”"
 * - Full-bleed edge-to-edge Aurora Waveform Canvas (zero boxy borders or rectangular backgrounds)
 * - 32 dense, luminous sine-ribbon curves with hundreds of micro-particles (`globalCompositeOperation = 'lighter'`)
 * - Speech-state reactive aurora energy (idle listening wave -> active high-amplitude speaking wave, zero mic-stream locking)
 * - Native Android SpeechRecognition + Web Speech fallback & Smart auto-music ducking (15% volume during listening)
 */

import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Mic, X } from 'lucide-react';
import { Track } from '../types';
import {
  VoiceCommand,
  VoiceCommandEngine,
  VoiceState,
  voiceEngine,
} from '../utils/voiceCommands';

// ─── Types ────────────────────────────────────────────────────────────────────

interface VoiceListeningSheetProps {
  isOpen: boolean;
  onClose: () => void;
  tracks: Track[];
  onCommand: (cmd: VoiceCommand) => void;
  handsFreeMode: boolean;
  onShowToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

// ─── Luminous Aurora Ribbon Waveform Engine ───────────────────────────────────

interface RibbonCurve {
  baseYOffset: number;
  speed: number;
  frequency: number;
  amplitudeScale: number;
  phase: number;
  color: string;
}

interface SparkleParticle {
  x: number;
  y: number;
  curveIndex: number;
  curveT: number;
  speed: number;
  size: number;
  alpha: number;
  color: string;
}

const RIBBON_COUNT = 32;
const PARTICLE_COUNT = 160;

const AURORA_PALETTE = [
  'rgba(124, 58, 237, ', // Royal Purple (#7C3AED)
  'rgba(168, 85, 247, ', // Electric Violet (#A855F7)
  'rgba(192, 132, 252, ', // Magenta-Violet (#C084FC)
  'rgba(99, 102, 241, ',  // Indigo (#6366F1)
  'rgba(96, 165, 250, ',  // Soft Cyan-Blue (#60A5FA)
];

function initRibbons(): RibbonCurve[] {
  const curves: RibbonCurve[] = [];
  for (let i = 0; i < RIBBON_COUNT; i++) {
    const p = i / (RIBBON_COUNT - 1);
    const color = AURORA_PALETTE[i % AURORA_PALETTE.length];
    curves.push({
      baseYOffset: (p - 0.5) * 36,
      speed: 0.018 + (i % 5) * 0.006,
      frequency: 1.1 + (i % 7) * 0.28,
      amplitudeScale: 0.65 + Math.sin(p * Math.PI) * 0.6,
      phase: i * 0.35,
      color,
    });
  }
  return curves;
}

function initParticles(curves: RibbonCurve[]): SparkleParticle[] {
  const particles: SparkleParticle[] = [];
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const curveIndex = Math.floor(Math.random() * curves.length);
    const curve = curves[curveIndex];
    particles.push({
      x: Math.random(),
      y: 0,
      curveIndex,
      curveT: Math.random(),
      speed: 0.001 + Math.random() * 0.003,
      size: 1.2 + Math.random() * 1.8,
      alpha: 0.3 + Math.random() * 0.7,
      color: curve.color,
    });
  }
  return particles;
}

interface FullBleedAuroraProps {
  amplitude: number; // 0..1
  isActive: boolean;
}

const FullBleedAurora: React.FC<FullBleedAuroraProps> = ({ amplitude, isActive }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ribbonsRef = useRef<RibbonCurve[]>(initRibbons());
  const particlesRef = useRef<SparkleParticle[]>([]);
  const rafRef = useRef<number>(0);
  const timeRef = useRef<number>(0);

  useEffect(() => {
    particlesRef.current = initParticles(ribbonsRef.current);
  }, []);

  const renderFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    const midY = height * 0.54;

    ctx.clearRect(0, 0, width, height);

    timeRef.current += 0.024;
    const t = timeRef.current;

    // Organic speech amplitude modulation
    const targetAmp = (0.12 + Math.max(amplitude, 0.08) * 0.88) * (height * 0.42);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const ribbons = ribbonsRef.current;

    // 1. Render dense 32 overlapping luminous ribbon curves
    for (let c = 0; c < ribbons.length; c++) {
      const r = ribbons[c];
      const curveAmp = targetAmp * r.amplitudeScale;

      ctx.beginPath();
      const steps = 60;
      for (let s = 0; s <= steps; s++) {
        const x = (s / steps) * width;
        const normX = s / steps;
        // Dual harmonic sine envelope pinched at edges
        const envelope = Math.sin(normX * Math.PI);
        const wave1 = Math.sin(t * r.speed * 40 + normX * r.frequency * Math.PI * 2 + r.phase);
        const wave2 = Math.cos(t * 1.4 + normX * 3.8);
        const y = midY + r.baseYOffset + (wave1 * 0.75 + wave2 * 0.25) * curveAmp * envelope;

        if (s === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }

      ctx.strokeStyle = `${r.color}${isActive ? '0.28' : '0.12'})`;
      ctx.lineWidth = c % 4 === 0 ? 1.8 : 1.1;
      ctx.stroke();
    }

    // 2. Render hundreds of glowing micro-particles shimmering along waves
    const particles = particlesRef.current;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.curveT = (p.curveT + p.speed) % 1.0;
      const x = p.curveT * width;
      const normX = p.curveT;
      const r = ribbons[p.curveIndex];
      const curveAmp = targetAmp * r.amplitudeScale;
      const envelope = Math.sin(normX * Math.PI);
      const wave = Math.sin(t * r.speed * 40 + normX * r.frequency * Math.PI * 2 + r.phase);
      const y = midY + r.baseYOffset + wave * curveAmp * envelope;

      const dynamicSize = p.size * (1 + amplitude * 1.4);
      const glow = ctx.createRadialGradient(x, y, 0, x, y, dynamicSize * 2.8);
      glow.addColorStop(0, `${p.color}${p.alpha})`);
      glow.addColorStop(1, `${p.color}0)`);

      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, dynamicSize, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    rafRef.current = requestAnimationFrame(renderFrame);
  }, [amplitude, isActive]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.scale(dpr, dpr);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    rafRef.current = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafRef.current);
  }, [renderFrame]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-full block pointer-events-none"
      style={{ touchAction: 'none' }}
    />
  );
};

// ─── Speech-State Aurora Energy Hook (Zero Hardware Mic Locking) ──────────────

function useSpeechStateEnergy(
  isActive: boolean,
  voiceState: VoiceState,
  transcript: string
): number {
  const [amplitude, setAmplitude] = useState(0);
  const boostUntilRef = useRef<number>(0);
  const rafRef = useRef<number>(0);

  // Surge wave energy whenever live interim/final speech transcript updates
  useEffect(() => {
    if (isActive && transcript.trim().length > 0) {
      boostUntilRef.current = performance.now() + 700;
    }
  }, [isActive, transcript]);

  useEffect(() => {
    if (!isActive) {
      cancelAnimationFrame(rafRef.current);
      setAmplitude(0);
      return;
    }

    let isSubscribed = true;
    let phase = 0;

    const tick = () => {
      if (!isSubscribed) return;
      const now = performance.now();
      const hasRecentSpeech = now < boostUntilRef.current;

      let target = 0.22;
      if (voiceState === 'error' || voiceState === 'idle') {
        target = 0.08;
      } else if (hasRecentSpeech || voiceState === 'speaking' || voiceState === 'processing') {
        phase += 0.16;
        target = 0.62 + Math.sin(phase) * 0.22 + Math.cos(phase * 1.7) * 0.1;
      } else {
        // Gentle breathing idle listening wave
        phase += 0.045;
        target = 0.2 + (Math.sin(phase) + 1) * 0.08;
      }

      setAmplitude((prev) => prev + (Math.min(Math.max(target, 0.05), 1) - prev) * 0.18);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      isSubscribed = false;
      cancelAnimationFrame(rafRef.current);
    };
  }, [isActive, voiceState]);

  return amplitude;
}

// ─── Quick Chips ──────────────────────────────────────────────────────────────

const QUICK_CHIPS = [
  { label: 'Next song', command: 'next' as const },
  { label: 'Pause', command: 'pause' as const },
  { label: 'Volume up', command: 'volumeUp' as const },
] as const;

// ─── VoiceListeningSheet Component ────────────────────────────────────────────

export const VoiceListeningSheet: React.FC<VoiceListeningSheetProps> = ({
  isOpen,
  onClose,
  tracks,
  onCommand,
  handsFreeMode,
  onShowToast,
}) => {
  const [transcript, setTranscript] = useState('');
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [micStatus, setMicStatus] = useState<'checking' | 'ready' | 'permission_needed'>('checking');
  const [commandFeedback, setCommandFeedback] = useState('');
  const [isEntered, setIsEntered] = useState(false);
  const amplitude = useSpeechStateEnergy(isOpen, voiceState, transcript);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Animate sheet entry
  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => setIsEntered(true));
    } else {
      setIsEntered(false);
    }
  }, [isOpen]);

  // Display feedback, then close sheet
  const showFeedback = useCallback(
    (text: string) => {
      setCommandFeedback(text);
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = setTimeout(() => {
        setCommandFeedback('');
        onClose();
      }, 1400);
    },
    [onClose]
  );

  const startVoiceCapture = useCallback(async () => {
    setMicStatus('checking');

    if (!VoiceCommandEngine.isSupported()) {
      onShowToast('Voice recognition is not supported on this device', 'error');
      onClose();
      return;
    }

    const perm = await voiceEngine.requestPermission();
    if (perm === 'unsupported') {
      onShowToast('Speech recognition is not available on this device', 'error');
      onClose();
      return;
    }
    if (perm === 'denied') {
      setMicStatus('permission_needed');
      setVoiceState('error');
      onShowToast('Microphone permission needed for Hey Raag', 'error');
      return;
    }

    setMicStatus('ready');
    voiceEngine.start();
  }, [onClose, onShowToast]);

  // Setup Voice Engine & Wake-Word
  useEffect(() => {
    if (!isOpen) {
      if (!handsFreeMode) {
        voiceEngine.stop();
      }
      setTranscript('');
      setVoiceState('idle');
      setMicStatus('checking');
      return;
    }

    let cancelled = false;
    voiceEngine.setTracks(tracks);
    voiceEngine.setHandsFreeMode(handsFreeMode);

    voiceEngine.setup(
      (text, isFinal) => {
        if (cancelled) return;
        setTranscript(isFinal ? `“${text}”` : text);
      },
      (cmd) => {
        if (cancelled) return;
        onCommand(cmd);
        const actionLabels: Record<string, string> = {
          next: 'Next track',
          prev: 'Previous track',
          pause: 'Playback paused',
          play: 'Playback resumed',
          volumeUp: 'Volume increased',
          volumeDown: 'Volume decreased',
          volumeFull: 'Volume maximum (100%)',
          volumeMute: 'Playback muted',
          shuffle: 'Shuffle mode toggled',
          repeat: 'Repeat mode toggled',
          like: 'Track saved to favorites',
          playTrack: cmd.track ? `Playing "${cmd.track.title}"` : 'Playing track',
        };
        showFeedback(`✓ ${actionLabels[cmd.type] || 'Action Executed'}`);
        setTranscript('');
      },
      (err) => {
        if (cancelled) return;
        if (err.toLowerCase().includes('denied') || err.toLowerCase().includes('permission')) {
          setMicStatus('permission_needed');
        }
        onShowToast(err, 'error');
      },
      (state) => {
        if (!cancelled) setVoiceState(state);
      },
      (_fullPhrase, queryAfterWake) => {
        if (queryAfterWake && queryAfterWake.length > 2) {
          // Handled via standard parseCommand
        }
      }
    );

    void startVoiceCapture();

    return () => {
      cancelled = true;
      if (!handsFreeMode) {
        voiceEngine.stop();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    voiceEngine.setTracks(tracks);
  }, [tracks]);

  useEffect(() => {
    voiceEngine.setHandsFreeMode(handsFreeMode);
  }, [handsFreeMode]);

  if (!isOpen) return null;

  const statusLabel =
    voiceState === 'speaking'
      ? 'HEY RAAG • SPEAKING...'
      : voiceState === 'processing'
      ? 'HEY RAAG • PROCESSING...'
      : voiceState === 'error'
      ? 'HEY RAAG • ERROR'
      : 'HEY RAAG • LISTENING...';

  return (
    <>
      {/* ── 1. Screen-Edge Royal Purple Ambient Viewport Glow (Matches Mockup) ── */}
      <div
        className="fixed inset-0 pointer-events-none z-[65]"
        style={{
          boxShadow: 'inset 0 0 24px rgba(139, 92, 246, 0.45), inset 0 0 70px rgba(109, 40, 217, 0.35)',
          border: '2px solid rgba(139, 92, 246, 0.55)',
          borderRadius: 'inherit',
          transition: 'opacity 320ms cubic-bezier(0.22, 1, 0.36, 1)',
          opacity: isEntered ? 1 : 0,
        }}
        aria-hidden="true"
      />

      {/* ── 2. Tap Outside to Dismiss ── */}
      <div
        className="fixed inset-0 z-[66] bg-black/40 backdrop-blur-[2px] transition-opacity duration-300"
        style={{ opacity: isEntered ? 1 : 0 }}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* ── 3. Frosted Dark Glass Bottom Sheet ── */}
      <div
        className="fixed bottom-0 left-0 right-0 z-[67] rounded-t-[32px] overflow-hidden"
        style={{
          background: 'rgba(5, 5, 5, 0.88)',
          backdropFilter: 'blur(24px)',
          WebkitBackdropFilter: 'blur(24px)',
          borderTop: '1px solid rgba(139, 92, 246, 0.35)',
          boxShadow: '0 -20px 50px rgba(0, 0, 0, 0.8)',
          transform: isEntered ? 'translateY(0)' : 'translateY(100%)',
          transition: 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)',
          paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 24px)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Grabber Pill */}
        <div
          className="flex justify-center pt-3.5 pb-2 cursor-pointer active:scale-95 transition-transform"
          onClick={onClose}
          title="Close voice"
        >
          <div className="w-11 h-1 rounded-full bg-white/20 hover:bg-white/40 transition-colors" />
        </div>

        {/* Top Controls: Quick Chips */}
        <div className="px-5 pt-1 pb-3 flex items-center justify-center gap-2.5">
          {QUICK_CHIPS.map(({ label, command }) => (
            <button
              key={command}
              onClick={() =>
                onCommand({ type: command, rawText: label.toLowerCase() })
              }
              className="px-4 py-1.5 rounded-full text-xs font-medium active:scale-95 transition-all shadow-sm"
              style={{
                border: '1.5px solid rgba(124, 58, 237, 0.65)',
                color: '#C084FC',
                backgroundColor: 'rgba(109, 40, 217, 0.12)',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Centered Typography: Status Label with Pulsing Dot + Live Mic Confirmation */}
        <div className="flex flex-col items-center justify-center gap-1 pt-1">
          <div className="flex items-center justify-center gap-2">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0 shadow-[0_0_12px_#6D28D9]"
              style={{
                backgroundColor:
                  micStatus === 'permission_needed' || voiceState === 'error'
                    ? '#EF4444'
                    : '#6D28D9',
                animation:
                  voiceState === 'listening'
                    ? 'pulse 1.3s cubic-bezier(0.4, 0, 0.6, 1) infinite'
                    : 'none',
              }}
            />
            <span
              className="text-[11px] font-bold tracking-[0.2em] uppercase"
              style={{ color: '#A855F7' }}
            >
              {statusLabel}
            </span>
          </div>

          {micStatus === 'permission_needed' ? (
            <button
              onClick={() => void startVoiceCapture()}
              className="mt-1 px-3 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/40 active:scale-95 transition-transform"
            >
              Permission needed • Tap to grant mic
            </button>
          ) : (
            <span className="text-[11px] font-medium tracking-wide text-emerald-400/90">
              {micStatus === 'ready' ? 'Mic Ready • Speak now' : 'Initializing mic...'}
            </span>
          )}
        </div>

        {/* Centered Bold Speech Transcript or Action Feedback */}
        <div className="px-6 min-h-[48px] flex items-center justify-center text-center mt-1 mb-2">
          {commandFeedback ? (
            <p className="text-[20px] font-bold text-emerald-400 tracking-tight leading-snug">
              {commandFeedback}
            </p>
          ) : transcript ? (
            <p className="text-[24px] font-bold text-white tracking-tight leading-snug">
              {transcript.startsWith('“') ? transcript : `“${transcript}”`}
            </p>
          ) : (
            <p className="text-[22px] font-bold text-white/90 tracking-tight leading-snug">
              “Play O Sanam...”
            </p>
          )}
        </div>

        {/* ── 4. Full-Bleed Luminous Aurora Waveform (Zero Boxy Borders) ── */}
        <div className="relative w-full h-[185px] overflow-hidden">
          <FullBleedAurora
            amplitude={amplitude}
            isActive={voiceState === 'listening' || voiceState === 'speaking'}
          />

          {/* Centered Glowing Microphone Icon Reacting to RMS Mic Amplitude */}
          <div
            className="absolute inset-0 flex items-center justify-center pointer-events-none"
            style={{
              transform: `translateY(${-amplitude * 6}px) scale(${1 + amplitude * 0.28})`,
              transition: 'transform 60ms ease-out',
            }}
          >
            <div
              className="w-14 h-14 rounded-full flex items-center justify-center p-3.5"
              style={{
                background:
                  'radial-gradient(circle, rgba(124, 58, 237, 0.95) 0%, rgba(109, 40, 217, 0.45) 55%, transparent 100%)',
                boxShadow: `0 0 ${24 + amplitude * 40}px rgba(139, 92, 246, ${
                  0.65 + amplitude * 0.35
                })`,
              }}
            >
              <Mic
                className="w-6 h-6 text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]"
                strokeWidth={2.5}
              />
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
