/**
 * VoiceListeningSheet.tsx
 * Aurora Particle-Mesh "Hey Raag" hands-free voice UI overlay.
 * Features:
 * - Screen-edge Royal Purple / Electric Violet ambient border glow
 * - Frosted bottom dark glass sheet with grabber pill and quick chips
 * - 3D Particle-Mesh Aurora Waveform Canvas (#6D28D9, #A855F7, #6366F1)
 * - Pulsing live microphone icon undulating to RMS mic audio input
 * - Action feedback banner with smooth minimization to a compact badge
 */

import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Mic, X } from 'lucide-react';
import { Track } from '../types';
import { VoiceCommand, VoiceCommandEngine, VoiceState, voiceEngine } from '../utils/voiceCommands';

// ─── Types ────────────────────────────────────────────────────────────────────

interface VoiceListeningSheetProps {
  isOpen: boolean;
  onClose: () => void;
  tracks: Track[];
  onCommand: (cmd: VoiceCommand) => void;
  handsFreeMode: boolean;
  onShowToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

// ─── Aurora 3D Particle-Mesh Canvas ───────────────────────────────────────────

const AURORA_COLORS = [
  '#6D28D9', // Royal Purple
  '#A855F7', // Electric Violet
  '#6366F1', // Indigo
  '#8B5CF6', // Purple Glow
  '#38BDF8', // Cyan Highlight
] as const;

interface WaveNode {
  x: number;
  y: number;
  baseY: number;
  phase: number;
  speed: number;
  freq: number;
  color: string;
  radius: number;
}

const LAYER_COUNT = 4;
const NODES_PER_LAYER = 28;

function initWaveLayers(width: number, height: number): WaveNode[][] {
  const layers: WaveNode[][] = [];
  for (let l = 0; l < LAYER_COUNT; l++) {
    const nodes: WaveNode[] = [];
    const color = AURORA_COLORS[l % AURORA_COLORS.length];
    const baseOffset = (l - (LAYER_COUNT - 1) / 2) * 12;

    for (let i = 0; i <= NODES_PER_LAYER; i++) {
      const x = (i / NODES_PER_LAYER) * width;
      const phase = (i / NODES_PER_LAYER) * Math.PI * 2 + l * 0.8;
      nodes.push({
        x,
        y: height / 2 + baseOffset,
        baseY: height / 2 + baseOffset,
        phase,
        speed: 0.02 + l * 0.007,
        freq: 1.5 + l * 0.4,
        color,
        radius: 1.6 + (l % 2) * 1.2,
      });
    }
    layers.push(nodes);
  }
  return layers;
}

interface AuroraCanvasProps {
  amplitude: number; // 0–1
  isActive: boolean;
}

const AuroraCanvas: React.FC<AuroraCanvasProps> = ({ amplitude, isActive }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layersRef = useRef<WaveNode[][]>([]);
  const rafRef = useRef<number>(0);
  const tRef = useRef<number>(0);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);

    tRef.current += 0.022;
    const t = tRef.current;

    // Organic speech activity or gentle idle drift
    const activeAmp = isActive
      ? (0.16 + Math.max(amplitude, 0.08) * 0.6) * height
      : 0.08 * height;

    const layers = layersRef.current;

    layers.forEach((nodes, l) => {
      const layerAmp = activeAmp * (0.65 + (l / LAYER_COUNT) * 0.5);

      // Update positions
      nodes.forEach((node) => {
        const wave1 = Math.sin(t * node.speed * 45 + node.phase) * layerAmp;
        const wave2 = Math.cos(t * 1.2 + node.x * 0.015) * (layerAmp * 0.35);
        node.y = node.baseY + wave1 + wave2;
      });

      // Draw smooth Bezier curve for each wave ribbon
      if (nodes.length > 2) {
        ctx.beginPath();
        ctx.moveTo(nodes[0].x, nodes[0].y);
        for (let i = 0; i < nodes.length - 1; i++) {
          const xc = (nodes[i].x + nodes[i + 1].x) / 2;
          const yc = (nodes[i].y + nodes[i + 1].y) / 2;
          ctx.quadraticCurveTo(nodes[i].x, nodes[i].y, xc, yc);
        }
        ctx.strokeStyle = nodes[0].color + (isActive ? '88' : '33');
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Cross-layer mesh links for the 3D ribbon look
        if (l < layers.length - 1) {
          const nextLayer = layers[l + 1];
          ctx.lineWidth = 0.6;
          for (let i = 0; i < nodes.length; i += 2) {
            if (nextLayer[i]) {
              ctx.strokeStyle = nodes[0].color + (isActive ? '35' : '12');
              ctx.beginPath();
              ctx.moveTo(nodes[i].x, nodes[i].y);
              ctx.lineTo(nextLayer[i].x, nextLayer[i].y);
              ctx.stroke();
            }
          }
        }
      }

      // Draw shimmering particle nodes
      nodes.forEach((node) => {
        const dynamicRadius = node.radius * (1 + amplitude * 1.2);
        const glow = ctx.createRadialGradient(
          node.x,
          node.y,
          0,
          node.x,
          node.y,
          dynamicRadius * 3
        );
        glow.addColorStop(0, node.color + 'FF');
        glow.addColorStop(1, node.color + '00');

        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(node.x, node.y, dynamicRadius, 0, Math.PI * 2);
        ctx.fill();
      });
    });

    rafRef.current = requestAnimationFrame(draw);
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
      layersRef.current = initWaveLayers(rect.width, rect.height);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    rafRef.current = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafRef.current);
  }, [draw]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-full block"
      style={{ touchAction: 'none' }}
    />
  );
};

// ─── Live Mic Input Hook ──────────────────────────────────────────────────────

function useMicAmplitude(isActive: boolean): number {
  const [amplitude, setAmplitude] = useState(0);
  const streamRef = useRef<MediaStream | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number>(0);
  const ctxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    if (!isActive) {
      cancelAnimationFrame(rafRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (ctxRef.current && ctxRef.current.state !== 'closed') {
        ctxRef.current.close().catch(() => {});
        ctxRef.current = null;
      }
      setAmplitude(0);
      return;
    }

    let isSubscribed = true;

    navigator.mediaDevices
      ?.getUserMedia({ audio: true, video: false })
      .then((stream) => {
        if (!isSubscribed) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        ctxRef.current = ctx;

        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.8;
        src.connect(analyser);
        analyserRef.current = analyser;

        const buffer = new Uint8Array(analyser.frequencyBinCount);
        const sample = () => {
          if (!isSubscribed) return;
          analyser.getByteTimeDomainData(buffer);
          let sumSquares = 0;
          for (let i = 0; i < buffer.length; i++) {
            const norm = (buffer[i] - 128) / 128;
            sumSquares += norm * norm;
          }
          const rms = Math.sqrt(sumSquares / buffer.length);
          setAmplitude(Math.min(rms * 4.2, 1));
          rafRef.current = requestAnimationFrame(sample);
        };
        rafRef.current = requestAnimationFrame(sample);
      })
      .catch(() => {
        // Fallback gentle wave undulation when mic hardware capture is unavailable
        let phase = 0;
        const sim = () => {
          if (!isSubscribed) return;
          phase += 0.04;
          const fakeAmp = (Math.sin(phase) + 1) * 0.14;
          setAmplitude(fakeAmp);
          rafRef.current = requestAnimationFrame(sim);
        };
        rafRef.current = requestAnimationFrame(sim);
      });

    return () => {
      isSubscribed = false;
      cancelAnimationFrame(rafRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (ctxRef.current && ctxRef.current.state !== 'closed') {
        ctxRef.current.close().catch(() => {});
        ctxRef.current = null;
      }
    };
  }, [isActive]);

  return amplitude;
}

// ─── Quick Chips Definition ───────────────────────────────────────────────────

const QUICK_CHIPS = [
  { label: 'Next song', command: 'next' as const },
  { label: 'Pause', command: 'pause' as const },
  { label: 'Volume up', command: 'volumeUp' as const },
] as const;

// ─── Main Component ───────────────────────────────────────────────────────────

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
  const [commandFeedback, setCommandFeedback] = useState('');
  const [isEntered, setIsEntered] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const amplitude = useMicAmplitude(isOpen);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Reset enter/minimized animation on open
  useEffect(() => {
    if (isOpen) {
      setIsMinimized(false);
      requestAnimationFrame(() => setIsEntered(true));
    } else {
      setIsEntered(false);
      setIsMinimized(false);
    }
  }, [isOpen]);

  // Display feedback then smoothly minimize to compact badge
  const showFeedback = useCallback((text: string) => {
    setCommandFeedback(text);
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => {
      setCommandFeedback('');
      // Minimize to floating compact pill upon command execution
      setIsMinimized(true);
    }, 1500);
  }, []);

  // Configure voice engine
  useEffect(() => {
    if (!isOpen) {
      voiceEngine.stop();
      setTranscript('');
      setVoiceState('idle');
      return;
    }

    voiceEngine.setTracks(tracks);
    voiceEngine.setHandsFreeMode(handsFreeMode);

    voiceEngine.setup(
      (text, isFinal) => {
        setTranscript(isFinal ? `“${text}”` : text);
      },
      (cmd) => {
        onCommand(cmd);
        const actionLabels: Record<string, string> = {
          next: 'Next track',
          prev: 'Previous track',
          pause: 'Playback paused',
          play: 'Playback resumed',
          volumeUp: 'Volume increased',
          volumeDown: 'Volume decreased',
          playTrack: cmd.track ? `Playing "${cmd.track.title}"` : 'Playing track',
        };
        showFeedback(`✓ ${actionLabels[cmd.type] || 'Action Executed'}`);
        setTranscript('');
      },
      (err) => {
        onShowToast(err, 'error');
        if (err.toLowerCase().includes('denied')) {
          onClose();
        }
      },
      (state) => setVoiceState(state),
    );

    if (!VoiceCommandEngine.isSupported()) {
      onShowToast('Voice recognition is not supported on this device', 'error');
      onClose();
      return;
    }

    voiceEngine.start();

    return () => {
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

  // Minimized Compact Listening Badge
  if (isMinimized) {
    return (
      <div
        className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+5.5rem)] left-1/2 -translate-x-1/2 z-[60] flex items-center gap-2.5 px-4 py-2.5 rounded-full shadow-[0_12px_36px_rgba(109,40,217,0.45)] border backdrop-blur-2xl cursor-pointer select-none animate-in fade-in zoom-in-95 duration-200"
        style={{
          backgroundColor: 'rgba(10, 8, 20, 0.92)',
          borderColor: 'rgba(124, 58, 237, 0.55)',
        }}
        onClick={() => setIsMinimized(false)}
        role="button"
        tabIndex={0}
        aria-label="Expand voice assistant"
      >
        <span className="w-2.5 h-2.5 rounded-full bg-[#A855F7] animate-pulse" />
        <Mic className="w-4 h-4 text-[#A855F7]" strokeWidth={2.5} />
        <span className="text-[11px] font-bold tracking-widest uppercase text-white">
          Hey Raag • Listening...
        </span>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className="ml-1 p-1 rounded-full text-zinc-400 hover:text-white active:scale-90 transition-transform"
          aria-label="Close voice assistant"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  const statusLabel =
    voiceState === 'processing'
      ? 'HEY RAAG • PROCESSING...'
      : voiceState === 'error'
      ? 'HEY RAAG • ERROR'
      : 'HEY RAAG • LISTENING...';

  return (
    <>
      {/* ── Screen-Edge Royal Purple Ambient Glow ── */}
      <div
        className="fixed inset-0 pointer-events-none z-[60]"
        style={{
          boxShadow:
            'inset 0 0 60px 10px rgba(109, 40, 217, 0.65), inset 0 0 140px 30px rgba(139, 92, 246, 0.25)',
          border: '2px solid rgba(139, 92, 246, 0.45)',
          borderRadius: 'inherit',
          transition: 'opacity 320ms cubic-bezier(0.32, 0.72, 0, 1)',
          opacity: isEntered ? 1 : 0,
        }}
        aria-hidden="true"
      />

      {/* ── Tap Outside to Minimize / Dismiss ── */}
      <div
        className="fixed inset-0 z-[61]"
        onClick={() => setIsMinimized(true)}
        aria-hidden="true"
      />

      {/* ── Frosted Dark Glass Sheet ── */}
      <div
        className="fixed bottom-0 left-0 right-0 z-[62] rounded-t-[32px] overflow-hidden"
        style={{
          background: 'rgba(5, 5, 5, 0.88)',
          backdropFilter: 'blur(22px)',
          WebkitBackdropFilter: 'blur(22px)',
          border: '1px solid rgba(109, 40, 217, 0.35)',
          borderBottom: 'none',
          boxShadow: '0 -16px 48px rgba(0, 0, 0, 0.75)',
          transform: isEntered ? 'translateY(0)' : 'translateY(100%)',
          transition: 'transform 320ms cubic-bezier(0.32, 0.72, 0, 1)',
          paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 20px)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Grabber Pill */}
        <div
          className="flex justify-center pt-3.5 pb-2 cursor-pointer active:scale-95 transition-transform"
          onClick={() => setIsMinimized(true)}
          title="Minimize"
        >
          <div className="w-12 h-1.5 rounded-full bg-white/25" />
        </div>

        <div className="px-5 pt-1 pb-3 space-y-3.5">
          {/* Quick Command Chips */}
          <div className="flex items-center gap-2.5 flex-wrap">
            {QUICK_CHIPS.map(({ label, command }) => (
              <button
                key={command}
                onClick={() =>
                  onCommand({ type: command, rawText: label.toLowerCase() })
                }
                className="px-4 py-2 rounded-full text-xs font-semibold active:scale-95 transition-all min-h-[38px] shadow-sm"
                style={{
                  border: '1.5px solid rgba(109, 40, 217, 0.7)',
                  color: '#C084FC',
                  backgroundColor: 'rgba(109, 40, 217, 0.12)',
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Live Status Label with Pulsing Dot */}
          <div className="flex items-center gap-2 pt-0.5">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0 shadow-[0_0_10px_#6D28D9]"
              style={{
                backgroundColor: voiceState === 'error' ? '#EF4444' : '#6D28D9',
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

          {/* Live Speech Transcript or Action Feedback Text */}
          <div className="min-h-[44px] flex items-center">
            {commandFeedback ? (
              <p className="text-[20px] font-bold text-emerald-400 leading-snug">
                {commandFeedback}
              </p>
            ) : transcript ? (
              <p className="text-[22px] font-bold text-white tracking-tight leading-snug">
                {transcript}
              </p>
            ) : (
              <p className="text-[14px] text-zinc-500 italic">
                “Play O Sanam...” or say “Skip”
              </p>
            )}
          </div>

          {/* 3D Particle-Mesh Aurora Waveform Canvas with Centered Undulating Mic */}
          <div
            className="relative rounded-2xl overflow-hidden shadow-inner"
            style={{
              height: 180,
              backgroundColor: 'rgba(10, 8, 20, 0.6)',
              border: '1px solid rgba(109, 40, 217, 0.25)',
            }}
          >
            <AuroraCanvas
              amplitude={amplitude}
              isActive={voiceState === 'listening'}
            />

            {/* Glowing Centered Mic Icon */}
            <div
              className="absolute inset-0 flex items-center justify-center pointer-events-none"
              style={{
                transform: `scale(${1 + amplitude * 0.35})`,
                transition: 'transform 80ms ease-out',
              }}
            >
              <div
                className="w-13 h-13 rounded-full flex items-center justify-center p-3.5"
                style={{
                  background:
                    'radial-gradient(circle, rgba(109, 40, 217, 0.95) 0%, rgba(124, 58, 237, 0.45) 55%, transparent 100%)',
                  boxShadow: `0 0 ${20 + amplitude * 36}px rgba(109, 40, 217, ${
                    0.6 + amplitude * 0.4
                  })`,
                }}
              >
                <Mic className="w-6 h-6 text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.6)]" strokeWidth={2.4} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
