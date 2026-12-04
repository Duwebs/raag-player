/**
 * SoundStudioSheet.tsx
 * Unified Sound Studio Bottom Sheet matching Royal Purple (#6D28D9) & Matte Black (#050505) design.
 * Features:
 * - Two segmented tabs: Sound FX | Ambience
 * - Tab 1 (Sound FX): 2x2 Preset Cards (Normal, Slowed+Reverb, 8D Spatial, Lo-Fi Bass) + Fine-tune sliders
 * - Tab 2 (Ambience): 100% Offline Procedural Sound Mixer (Soft Rain, Distant Thunder, Vinyl Crackle, Warm Fireplace) + Auto-Pause with Music
 * - Lark-style buttery smooth slide-up + fade sheet transitions
 */

import React, { useMemo, useState } from 'react';
import {
  Activity,
  CloudRain,
  Flame,
  Disc3,
  Download,
  Share2,
  Sliders,
  Sparkles,
  Volume2,
  VolumeX,
  Waves,
  Zap,
  Check,
} from 'lucide-react';
import { SoundStudioState, Track } from '../types';
import { AnimatedBottomSheet } from './MotionPrimitives';
import { ExtractedPalette } from '../utils/colorExtractor';
import {
  ExportStudioMixResult,
  exportStudioMix,
  getStudioMixModeInfo,
} from '../utils/studioMixExporter';

interface SoundStudioSheetProps {
  isOpen: boolean;
  onClose: () => void;
  state: SoundStudioState;
  onChangeState: (newState: SoundStudioState) => void;
  onOpenEqualizer?: () => void;
  palette?: ExtractedPalette;
  currentTrack?: Track | null;
  equalizerEnabled?: boolean;
  equalizerGains?: number[];
  onExportedTrack?: (track: Track) => void;
}

export const SoundStudioSheet: React.FC<SoundStudioSheetProps> = ({
  isOpen,
  onClose,
  state,
  onChangeState,
  onOpenEqualizer,
  palette,
  currentTrack,
  equalizerEnabled = false,
  equalizerGains = [],
  onExportedTrack,
}) => {
  const [activeTab, setActiveTab] = useState<'soundfx' | 'ambience'>('soundfx');
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportError, setExportError] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState<ExportStudioMixResult | null>(null);

  const modeInfo = useMemo(
    () => getStudioMixModeInfo(state, equalizerEnabled, equalizerGains),
    [state, equalizerEnabled, equalizerGains]
  );

  const handleExportMix = async () => {
    if (!currentTrack || !modeInfo.isExportable || isExporting) return;
    setIsExporting(true);
    setExportProgress(5);
    setExportError(null);
    setSavedToast(null);

    try {
      const result = await exportStudioMix({
        track: currentTrack,
        studioState: state,
        eqEnabled: equalizerEnabled,
        eqGains: equalizerGains,
        onProgress: (pct) => setExportProgress(pct),
      });
      onExportedTrack?.(result.track);
      setSavedToast(result);
      window.setTimeout(() => {
        setSavedToast((prev) => (prev?.track.id === result.track.id ? null : prev));
      }, 6500);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Failed to render offline studio mix.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleShareExported = async () => {
    if (!savedToast) return;
    try {
      const file = new File([savedToast.blob], savedToast.filename, {
        type: 'audio/wav',
      });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: savedToast.track.title,
          text: `Check out my ${modeInfo.modeTag} mix created with Raag Player!`,
          files: [file],
        });
        return;
      }
      if (navigator.share) {
        await navigator.share({
          title: savedToast.track.title,
          text: `${savedToast.filename} saved to ${savedToast.savedLocationLabel}`,
        });
      }
    } catch {
      // user cancelled or share unavailable
    }
  };

  // Handle Preset change
  const handleSelectPreset = (preset: SoundStudioState['preset']) => {
    let speed = state.speed;
    let reverbMix = state.reverbMix;
    let spatialSpeed = state.spatialSpeed;

    if (preset === 'normal') {
      speed = 1.0;
      reverbMix = 0.0;
    } else if (preset === 'slowed_reverb') {
      speed = 0.85;
      reverbMix = 0.65;
    } else if (preset === 'spatial_8d') {
      speed = 1.0;
      reverbMix = 0.25;
      spatialSpeed = 8;
    } else if (preset === 'lofi_bass') {
      speed = 0.98;
      reverbMix = 0.42;
    }

    onChangeState({
      ...state,
      preset,
      speed,
      reverbMix,
      spatialSpeed,
      lofiGrooveVolume: state.lofiGrooveVolume ?? 0.65,
    });
  };

  // Sound FX sliders
  const handleReverbChange = (val: number) => {
    onChangeState({
      ...state,
      reverbMix: val,
    });
  };

  const handleSpeedChange = (val: number) => {
    onChangeState({
      ...state,
      speed: val,
    });
  };

  const handleSpatialSpeedChange = (val: number) => {
    onChangeState({
      ...state,
      spatialSpeed: val,
    });
  };

  const handleLofiGrooveVolumeChange = (val: number) => {
    onChangeState({
      ...state,
      lofiGrooveVolume: val,
    });
  };

  // Ambience Layer controls
  const handleToggleAmbienceLayer = (layer: keyof SoundStudioState['ambience']) => {
    const current = state.ambience[layer];
    onChangeState({
      ...state,
      ambience: {
        ...state.ambience,
        [layer]: {
          ...current,
          enabled: !current.enabled,
        },
      },
    });
  };

  const handleAmbienceVolumeChange = (
    layer: keyof SoundStudioState['ambience'],
    volume: number
  ) => {
    onChangeState({
      ...state,
      ambience: {
        ...state.ambience,
        [layer]: {
          ...state.ambience[layer],
          volume,
        },
      },
    });
  };

  const handleToggleAutoPause = () => {
    onChangeState({
      ...state,
      autoPauseAmbienceWithMusic: !state.autoPauseAmbienceWithMusic,
    });
  };

  const isLight = palette?.isLight ?? false;

  return (
    <AnimatedBottomSheet
      isOpen={isOpen}
      onClose={onClose}
      zIndexClass="z-[70]"
      backgroundColor="#0D0D11"
      borderColor="rgba(109, 40, 217, 0.25)"
      maxHeightClass="max-h-[85dvh]"
    >
      <div className="px-5 pb-8 flex flex-col text-white">
        {/* Title & Subtitle */}
        <div className="flex flex-col items-center text-center mb-4">
          <h2 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
            <span>Sound Studio</span>
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            {activeTab === 'soundfx'
              ? 'Studio effects, spatial audio & slowed aesthetic'
              : 'Layer background sounds over your music'}
          </p>
        </div>

        {/* Segmented Tab Bar */}
        <div className="flex items-center justify-center border-b border-white/10 mb-5 relative">
          <button
            onClick={() => setActiveTab('soundfx')}
            className={`flex-1 py-2.5 text-sm font-semibold transition-colors relative flex items-center justify-center gap-1.5 ${
              activeTab === 'soundfx' ? 'text-[#A855F7]' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Sound FX</span>
            {activeTab === 'soundfx' && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-gradient-to-r from-[#6D28D9] to-[#A855F7] rounded-full" />
            )}
          </button>

          {onOpenEqualizer && (
            <button
              onClick={() => {
                onClose();
                onOpenEqualizer();
              }}
              className="px-3 py-2.5 text-sm font-medium text-zinc-500 hover:text-zinc-300 transition-colors flex items-center gap-1"
              title="Open Equalizer"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Equalizer</span>
            </button>
          )}

          <button
            onClick={() => setActiveTab('ambience')}
            className={`flex-1 py-2.5 text-sm font-semibold transition-colors relative flex items-center justify-center gap-1.5 ${
              activeTab === 'ambience' ? 'text-[#A855F7]' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Waves className="w-3.5 h-3.5" />
            <span>Ambience</span>
            {activeTab === 'ambience' && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-gradient-to-r from-[#6D28D9] to-[#A855F7] rounded-full" />
            )}
          </button>
        </div>

        {/* Tab 1: Sound FX */}
        {activeTab === 'soundfx' && (
          <div className="flex flex-col gap-5">
            {/* 2x2 Preset Cards */}
            <div className="grid grid-cols-2 gap-3">
              {/* Normal */}
              <button
                onClick={() => handleSelectPreset('normal')}
                className={`min-h-[76px] rounded-2xl p-3.5 flex flex-col justify-center items-center text-center transition-all relative border ${
                  state.preset === 'normal'
                    ? 'bg-[#6D28D9]/20 border-[#A855F7] text-white shadow-[0_0_15px_rgba(109,40,217,0.4)]'
                    : 'bg-[#16161D] border-white/5 text-zinc-300 hover:bg-[#1C1C24]'
                }`}
              >
                {state.preset === 'normal' && (
                  <Check className="w-4 h-4 text-[#A855F7] absolute top-2.5 right-2.5" />
                )}
                <Activity className="w-5 h-5 mb-1.5 text-zinc-400 group-hover:text-white" />
                <span className="text-sm font-semibold">Normal</span>
              </button>

              {/* Slowed + Reverb */}
              <button
                onClick={() => handleSelectPreset('slowed_reverb')}
                className={`min-h-[76px] rounded-2xl p-3.5 flex flex-col justify-center items-center text-center transition-all relative border ${
                  state.preset === 'slowed_reverb'
                    ? 'bg-[#6D28D9]/20 border-[#A855F7] text-white shadow-[0_0_15px_rgba(109,40,217,0.4)]'
                    : 'bg-[#16161D] border-white/5 text-zinc-300 hover:bg-[#1C1C24]'
                }`}
              >
                {state.preset === 'slowed_reverb' && (
                  <Check className="w-4 h-4 text-[#A855F7] absolute top-2.5 right-2.5" />
                )}
                <div className="w-5 h-5 mb-1.5 flex items-center justify-center">
                  <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                    <path d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm2 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm12 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm-8 1h4v2h-4v-2z" />
                  </svg>
                </div>
                <span className="text-sm font-semibold">Slowed + Reverb</span>
              </button>

              {/* 8D Spatial */}
              <button
                onClick={() => handleSelectPreset('spatial_8d')}
                className={`min-h-[76px] rounded-2xl p-3.5 flex flex-col justify-center items-center text-center transition-all relative border ${
                  state.preset === 'spatial_8d'
                    ? 'bg-[#6D28D9]/20 border-[#A855F7] text-white shadow-[0_0_15px_rgba(109,40,217,0.4)]'
                    : 'bg-[#16161D] border-white/5 text-zinc-300 hover:bg-[#1C1C24]'
                }`}
              >
                {state.preset === 'spatial_8d' && (
                  <Check className="w-4 h-4 text-[#A855F7] absolute top-2.5 right-2.5" />
                )}
                <Zap className="w-5 h-5 mb-1.5 text-zinc-400" />
                <span className="text-sm font-semibold">8D Spatial</span>
              </button>

              {/* Lo-Fi Bass */}
              <button
                onClick={() => handleSelectPreset('lofi_bass')}
                className={`min-h-[76px] rounded-2xl p-3.5 flex flex-col justify-center items-center text-center transition-all relative border ${
                  state.preset === 'lofi_bass'
                    ? 'bg-[#6D28D9]/20 border-[#A855F7] text-white shadow-[0_0_15px_rgba(109,40,217,0.4)]'
                    : 'bg-[#16161D] border-white/5 text-zinc-300 hover:bg-[#1C1C24]'
                }`}
              >
                {state.preset === 'lofi_bass' && (
                  <Check className="w-4 h-4 text-[#A855F7] absolute top-2.5 right-2.5" />
                )}
                <Disc3 className="w-5 h-5 mb-1.5 text-zinc-400" />
                <span className="text-sm font-semibold">Lo-Fi Bass</span>
              </button>
            </div>

            {/* Fine-Tune Sliders */}
            <div className="flex flex-col gap-4 bg-[#14141B] p-4 rounded-2xl border border-white/5">
              {/* Reverb Mix Slider */}
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between items-center text-xs font-medium">
                  <span className="text-zinc-300">Reverb Mix ({Math.round(state.reverbMix * 100)}%)</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={state.reverbMix}
                  onChange={(e) => handleReverbChange(parseFloat(e.target.value))}
                  className="w-full accent-[#8B5CF6] h-1.5 bg-zinc-800 rounded-lg cursor-pointer"
                />
              </div>

              {/* Speed / Pitch Slider */}
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between items-center text-xs font-medium">
                  <span className="text-zinc-300">Speed / Pitch ({state.speed.toFixed(2)}x)</span>
                </div>
                <input
                  type="range"
                  min="0.70"
                  max="1.30"
                  step="0.01"
                  value={state.speed}
                  onChange={(e) => handleSpeedChange(parseFloat(e.target.value))}
                  className="w-full accent-[#8B5CF6] h-1.5 bg-zinc-800 rounded-lg cursor-pointer"
                />
              </div>

              {/* 8D Rotation Speed Slider */}
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between items-center text-xs font-medium">
                  <span className="text-zinc-300">8D Rotation Speed ({state.spatialSpeed}s / cycle)</span>
                </div>
                <input
                  type="range"
                  min="4"
                  max="16"
                  step="1"
                  value={state.spatialSpeed}
                  onChange={(e) => handleSpatialSpeedChange(parseInt(e.target.value, 10))}
                  className="w-full accent-[#8B5CF6] h-1.5 bg-zinc-800 rounded-lg cursor-pointer"
                />
              </div>

              {/* Lo-Fi Groove Volume Slider */}
              {state.preset === 'lofi_bass' && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between items-center text-xs font-medium">
                    <span className="text-zinc-300">
                      Lo-Fi Groove Volume ({Math.round((state.lofiGrooveVolume ?? 0.65) * 100)}%)
                    </span>
                    <span className="text-[10px] text-purple-300/80 font-medium">78 BPM • Sub + Pad</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={state.lofiGrooveVolume ?? 0.65}
                    onChange={(e) => handleLofiGrooveVolumeChange(parseFloat(e.target.value))}
                    className="w-full accent-[#8B5CF6] h-1.5 bg-zinc-800 rounded-lg cursor-pointer"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Ambience */}
        {activeTab === 'ambience' && (
          <div className="flex flex-col gap-4">
            {/* Layers List */}
            <div className="flex flex-col gap-3">
              {/* Soft Rain */}
              <div className="p-3.5 bg-[#14141B] rounded-2xl border border-white/5 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-purple-900/30 flex items-center justify-center text-[#A855F7]">
                      <CloudRain className="w-5 h-5" />
                    </div>
                    <span className="text-sm font-semibold text-white">Soft Rain</span>
                  </div>
                  <button
                    onClick={() => handleToggleAmbienceLayer('rain')}
                    role="switch"
                    aria-checked={state.ambience.rain.enabled}
                    className="w-12 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 min-h-[24px]"
                    style={{
                      backgroundColor: state.ambience.rain.enabled ? '#6D28D9' : 'rgba(255,255,255,0.15)',
                    }}
                  >
                    <span
                      className="w-5 h-5 rounded-full bg-white shadow transition-transform"
                      style={{
                        transform: state.ambience.rain.enabled ? 'translateX(24px)' : 'translateX(0px)',
                      }}
                    />
                  </button>
                </div>
                {state.ambience.rain.enabled && (
                  <div className="flex items-center gap-3 pt-1">
                    <Volume2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={state.ambience.rain.volume}
                      onChange={(e) => handleAmbienceVolumeChange('rain', parseFloat(e.target.value))}
                      className="flex-1 accent-[#8B5CF6] h-1.5 bg-zinc-800 rounded-lg"
                    />
                    <span className="text-xs text-zinc-400 min-w-[32px] text-right">
                      {Math.round(state.ambience.rain.volume * 100)}%
                    </span>
                  </div>
                )}
              </div>

              {/* Distant Thunder */}
              <div className="p-3.5 bg-[#14141B] rounded-2xl border border-white/5 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-purple-900/30 flex items-center justify-center text-[#A855F7]">
                      <Zap className="w-5 h-5" />
                    </div>
                    <span className="text-sm font-semibold text-white">Distant Thunder</span>
                  </div>
                  <button
                    onClick={() => handleToggleAmbienceLayer('thunder')}
                    role="switch"
                    aria-checked={state.ambience.thunder.enabled}
                    className="w-12 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 min-h-[24px]"
                    style={{
                      backgroundColor: state.ambience.thunder.enabled ? '#6D28D9' : 'rgba(255,255,255,0.15)',
                    }}
                  >
                    <span
                      className="w-5 h-5 rounded-full bg-white shadow transition-transform"
                      style={{
                        transform: state.ambience.thunder.enabled ? 'translateX(24px)' : 'translateX(0px)',
                      }}
                    />
                  </button>
                </div>
                {state.ambience.thunder.enabled && (
                  <div className="flex items-center gap-3 pt-1">
                    <Volume2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={state.ambience.thunder.volume}
                      onChange={(e) => handleAmbienceVolumeChange('thunder', parseFloat(e.target.value))}
                      className="flex-1 accent-[#8B5CF6] h-1.5 bg-zinc-800 rounded-lg"
                    />
                    <span className="text-xs text-zinc-400 min-w-[32px] text-right">
                      {Math.round(state.ambience.thunder.volume * 100)}%
                    </span>
                  </div>
                )}
              </div>

              {/* Vinyl Crackle */}
              <div className="p-3.5 bg-[#14141B] rounded-2xl border border-white/5 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-purple-900/30 flex items-center justify-center text-[#A855F7]">
                      <Disc3 className="w-5 h-5" />
                    </div>
                    <span className="text-sm font-semibold text-white">Vinyl Crackle</span>
                  </div>
                  <button
                    onClick={() => handleToggleAmbienceLayer('vinyl')}
                    role="switch"
                    aria-checked={state.ambience.vinyl.enabled}
                    className="w-12 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 min-h-[24px]"
                    style={{
                      backgroundColor: state.ambience.vinyl.enabled ? '#6D28D9' : 'rgba(255,255,255,0.15)',
                    }}
                  >
                    <span
                      className="w-5 h-5 rounded-full bg-white shadow transition-transform"
                      style={{
                        transform: state.ambience.vinyl.enabled ? 'translateX(24px)' : 'translateX(0px)',
                      }}
                    />
                  </button>
                </div>
                {state.ambience.vinyl.enabled && (
                  <div className="flex items-center gap-3 pt-1">
                    <Volume2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={state.ambience.vinyl.volume}
                      onChange={(e) => handleAmbienceVolumeChange('vinyl', parseFloat(e.target.value))}
                      className="flex-1 accent-[#8B5CF6] h-1.5 bg-zinc-800 rounded-lg"
                    />
                    <span className="text-xs text-zinc-400 min-w-[32px] text-right">
                      {Math.round(state.ambience.vinyl.volume * 100)}%
                    </span>
                  </div>
                )}
              </div>

              {/* Warm Fireplace */}
              <div className="p-3.5 bg-[#14141B] rounded-2xl border border-white/5 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-purple-900/30 flex items-center justify-center text-[#A855F7]">
                      <Flame className="w-5 h-5" />
                    </div>
                    <span className="text-sm font-semibold text-white">Warm Fireplace</span>
                  </div>
                  <button
                    onClick={() => handleToggleAmbienceLayer('fireplace')}
                    role="switch"
                    aria-checked={state.ambience.fireplace.enabled}
                    className="w-12 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 min-h-[24px]"
                    style={{
                      backgroundColor: state.ambience.fireplace.enabled ? '#6D28D9' : 'rgba(255,255,255,0.15)',
                    }}
                  >
                    <span
                      className="w-5 h-5 rounded-full bg-white shadow transition-transform"
                      style={{
                        transform: state.ambience.fireplace.enabled ? 'translateX(24px)' : 'translateX(0px)',
                      }}
                    />
                  </button>
                </div>
                {state.ambience.fireplace.enabled && (
                  <div className="flex items-center gap-3 pt-1">
                    <Volume2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={state.ambience.fireplace.volume}
                      onChange={(e) => handleAmbienceVolumeChange('fireplace', parseFloat(e.target.value))}
                      className="flex-1 accent-[#8B5CF6] h-1.5 bg-zinc-800 rounded-lg"
                    />
                    <span className="text-xs text-zinc-400 min-w-[32px] text-right">
                      {Math.round(state.ambience.fireplace.volume * 100)}%
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Auto-Pause with Music Toggle */}
            <div className="flex items-center justify-between p-3.5 bg-[#14141B] rounded-2xl border border-white/5 mt-1">
              <span className="text-sm font-medium text-white">Auto-Pause with Music</span>
              <button
                onClick={handleToggleAutoPause}
                role="switch"
                aria-checked={state.autoPauseAmbienceWithMusic}
                className="w-12 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 min-h-[24px]"
                style={{
                  backgroundColor: state.autoPauseAmbienceWithMusic ? '#6D28D9' : 'rgba(255,255,255,0.15)',
                }}
              >
                <span
                  className="w-5 h-5 rounded-full bg-white shadow transition-transform"
                  style={{
                    transform: state.autoPauseAmbienceWithMusic ? 'translateX(24px)' : 'translateX(0px)',
                  }}
                />
              </button>
            </div>
          </div>
        )}

        {/* Download / Export Current FX Mix Action */}
        <div className="mt-5 pt-4 border-t border-white/10 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => void handleExportMix()}
            disabled={!currentTrack || !modeInfo.isExportable || isExporting}
            className={`relative w-full overflow-hidden rounded-2xl py-3.5 px-4 font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98] ${
              !currentTrack || !modeInfo.isExportable
                ? 'bg-[#14141B] text-zinc-500 border border-white/5 cursor-not-allowed'
                : 'text-white shadow-[0_6px_24px_rgba(109,40,217,0.4)] border border-[#8B5CF6]/40'
            }`}
            style={{
              backgroundColor:
                !currentTrack || !modeInfo.isExportable
                  ? undefined
                  : isExporting
                  ? '#1A122B'
                  : '#6D28D9',
            }}
          >
            {isExporting && (
              <div
                className="absolute inset-y-0 left-0 bg-[#6D28D9] transition-all duration-200"
                style={{ width: `${Math.max(5, Math.min(100, exportProgress))}%` }}
              />
            )}
            <span className="relative z-10 flex items-center gap-2">
              <Download className={`w-4 h-4 ${isExporting ? 'animate-bounce' : ''}`} />
              <span>
                {isExporting
                  ? `Rendering Studio Mix... ${exportProgress}%`
                  : modeInfo.buttonLabel}
              </span>
            </span>
          </button>

          {!modeInfo.isExportable && (
            <p className="text-[11px] text-center text-zinc-500">
              Select an FX or Ambience mode to export
            </p>
          )}
          {exportError && (
            <p className="text-[11px] text-center text-rose-400">{exportError}</p>
          )}
        </div>

        {/* Saved Toast with Quick Share Button */}
        {savedToast && (
          <div className="mt-3 p-3 rounded-2xl bg-[#14141B] border border-emerald-500/35 flex items-center justify-between gap-2.5 shadow-lg">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                <Check className="w-3.5 h-3.5" />
              </div>
              <span className="text-xs font-medium text-emerald-300 truncate">
                ✓ Saved to {savedToast.savedLocationLabel}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleShareExported()}
              className="px-3 py-1.5 rounded-full bg-[#6D28D9] hover:bg-[#7C3AED] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 active:scale-95 transition-transform"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share</span>
            </button>
          </div>
        )}
      </div>
    </AnimatedBottomSheet>
  );
};
