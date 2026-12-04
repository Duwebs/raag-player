import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { SoundStudioState, Track } from '../types';
import { EQUALIZER_FREQUENCIES } from './audioEngine';
import { dbGetAudioBlob, dbSaveTrack } from './db';
import { getLofiGrooveBuffer } from './lofiGrooveEngine';
import { extractTrackAudioBuffer } from './ringtoneAudio';

export interface StudioMixModeInfo {
  isExportable: boolean;
  buttonLabel: string;
  modeTag: string;
}

export interface ExportStudioMixResult {
  track: Track;
  blob: Blob;
  filename: string;
  savedLocationLabel: string;
  fileUri?: string;
}

/**
 * Computes export availability, dynamic button label, and filename mode tag.
 */
export function getStudioMixModeInfo(
  state: SoundStudioState,
  eqEnabled: boolean,
  eqGains: number[]
): StudioMixModeInfo {
  const activeAmbience: string[] = [];
  if (state.ambience.rain.enabled) activeAmbience.push('Rain');
  if (state.ambience.thunder.enabled) activeAmbience.push('Thunder');
  if (state.ambience.vinyl.enabled) activeAmbience.push('Vinyl');
  if (state.ambience.fireplace.enabled) activeAmbience.push('Fireplace');

  const hasCustomSpeed = Math.abs((state.speed ?? 1.0) - 1.0) > 0.01;
  const hasReverb = (state.reverbMix ?? 0) > 0.05;
  const hasEq = eqEnabled && eqGains.some((g) => Math.abs(g) > 0.01);
  const hasFxPreset = state.preset !== 'normal';

  const isExportable =
    hasFxPreset || hasCustomSpeed || hasReverb || hasEq || activeAmbience.length > 0;

  let buttonLabel = 'Download Custom Studio Mix';
  let baseTag = 'Custom Studio';

  if (state.preset === 'slowed_reverb') {
    buttonLabel = 'Download Slowed + Reverb Mix';
    baseTag = 'Slowed + Reverb';
  } else if (state.preset === 'spatial_8d') {
    buttonLabel = 'Download 8D Spatial Mix';
    baseTag = '8D Spatial';
  } else if (state.preset === 'lofi_bass') {
    buttonLabel = 'Download Lo-Fi Bass Mix';
    baseTag = 'Lo-Fi Bass';
  }

  const tagParts: string[] = [];
  if (hasFxPreset || hasCustomSpeed || hasReverb || hasEq) {
    tagParts.push(baseTag);
  }
  if (activeAmbience.length > 0) {
    tagParts.push(...activeAmbience);
  }

  const modeTag = tagParts.length > 0 ? tagParts.join(' + ') : 'Studio Mix';

  return {
    isExportable,
    buttonLabel,
    modeTag,
  };
}

function sanitizeFileName(name: string): string {
  return name
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'Raag Mix';
}

/**
 * Adds enabled procedural ambience layers into the OfflineAudioContext.
 */
function attachOfflineAmbienceLayers(
  ctx: OfflineAudioContext,
  state: SoundStudioState,
  destination: AudioNode,
  durationSec: number
): void {
  const sr = ctx.sampleRate;

  // 1. Soft Rain
  if (state.ambience.rain.enabled && state.ambience.rain.volume > 0) {
    const len = sr * 4;
    const buf = ctx.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      out[i] = ((lastOut + 0.02 * white) / 1.02) * 3.5;
      lastOut = (lastOut + 0.02 * white) / 1.02;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1200, 0);

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(200, 0);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(state.ambience.rain.volume * 0.7, 0);

    src.connect(lp);
    lp.connect(hp);
    hp.connect(gain);
    gain.connect(destination);
    src.start(0);
    src.stop(durationSec);
  }

  // 2. Distant Thunder (scheduled sub-bass bursts every ~16s)
  if (state.ambience.thunder.enabled && state.ambience.thunder.volume > 0) {
    const thunderGain = ctx.createGain();
    thunderGain.gain.setValueAtTime(state.ambience.thunder.volume * 0.9, 0);
    thunderGain.connect(destination);

    for (let t = 1.5; t < durationSec - 1; t += 16) {
      const osc = ctx.createOscillator();
      const rumble = ctx.createBiquadFilter();
      const burstGain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(48 + Math.random() * 20, t);
      osc.frequency.exponentialRampToValueAtTime(28, t + 3.5);

      rumble.type = 'lowpass';
      rumble.frequency.setValueAtTime(160, t);

      burstGain.gain.setValueAtTime(0.001, t);
      burstGain.gain.exponentialRampToValueAtTime(0.8, t + 0.6);
      burstGain.gain.exponentialRampToValueAtTime(0.001, Math.min(durationSec, t + 4.2));

      osc.connect(rumble);
      rumble.connect(burstGain);
      burstGain.connect(thunderGain);

      osc.start(t);
      osc.stop(Math.min(durationSec, t + 4.5));
    }
  }

  // 3. Vinyl Crackle
  if (state.ambience.vinyl.enabled && state.ambience.vinyl.volume > 0) {
    const len = sr * 3;
    const buf = ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      let sample = (Math.random() * 2 - 1) * 0.015;
      if (Math.random() < 0.0007) {
        sample += (Math.random() > 0.5 ? 1 : -1) * (0.3 + Math.random() * 0.5);
      }
      data[i] = sample;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3200, 0);
    bp.Q.setValueAtTime(1.2, 0);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(state.ambience.vinyl.volume * 0.8, 0);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(destination);
    src.start(0);
    src.stop(durationSec);
  }

  // 4. Warm Fireplace
  if (state.ambience.fireplace.enabled && state.ambience.fireplace.volume > 0) {
    const len = Math.floor(sr * 3.5);
    const buf = ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    let lastVal = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      lastVal = (lastVal + 0.03 * white) / 1.03;
      let sample = lastVal * 1.5;
      if (Math.random() < 0.0012) {
        sample += (Math.random() * 2 - 1) * (0.4 + Math.random() * 0.4);
      }
      data[i] = sample;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(850, 0);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(state.ambience.fireplace.volume * 0.75, 0);

    src.connect(lp);
    lp.connect(gain);
    gain.connect(destination);
    src.start(0);
    src.stop(durationSec);
  }
}

/**
 * Encodes a stereo AudioBuffer into a 16-bit PCM WAV Blob.
 */
function encodeStereoAudioBufferToWav(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels || 1);
  const sampleRate = buffer.sampleRate || 44100;
  const frameCount = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = frameCount * blockAlign;
  const arrayBuf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuf);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const left = buffer.getChannelData(0);
  const right = numChannels > 1 ? buffer.getChannelData(1) : left;

  let offset = 44;
  for (let i = 0; i < frameCount; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    view.setInt16(offset, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    offset += 2;

    if (numChannels > 1) {
      const r = Math.max(-1, Math.min(1, right[i]));
      view.setInt16(offset, r < 0 ? r * 0x8000 : r * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuf], { type: 'audio/wav' });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function decodeTrackWithNativeFallback(track: Track): Promise<AudioBuffer | null> {
  const direct = await extractTrackAudioBuffer(track);
  if (direct) return direct;

  // Fallback for native filePath if fetch(track.url) is restricted
  if (Capacitor.isNativePlatform() && track.filePath) {
    try {
      const read = await Filesystem.readFile({ path: track.filePath });
      if (typeof read.data === 'string' && read.data.length > 0) {
        const binary = atob(read.data);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        const ctx = new AudioCtx();
        try {
          return await ctx.decodeAudioData(bytes.buffer);
        } finally {
          await ctx.close().catch(() => {});
        }
      }
    } catch {
      return null;
    }
  }

  // Last resort: check IndexedDB blob directly
  const blob = await dbGetAudioBlob(track.id).catch(() => undefined);
  if (!blob) return null;
  const buf = await blob.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  const ctx = new AudioCtx();
  try {
    return await ctx.decodeAudioData(buf.slice(0));
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Renders the currently playing track with active Sound FX, EQ, and Ambience into an offline WAV,
 * saves it to device storage (Capacitor Filesystem or Browser Download), and registers it in IndexedDB.
 */
export async function exportStudioMix(options: {
  track: Track;
  studioState: SoundStudioState;
  eqEnabled: boolean;
  eqGains: number[];
  onProgress?: (percent: number) => void;
}): Promise<ExportStudioMixResult> {
  const { track, studioState, eqEnabled, eqGains, onProgress } = options;
  onProgress?.(8);

  const audioBuffer = await decodeTrackWithNativeFallback(track);
  if (!audioBuffer) {
    throw new Error('Unable to decode track audio for offline rendering.');
  }

  onProgress?.(22);

  const sampleRate = 32000;
  const playbackRate = Math.max(0.5, Math.min(1.5, studioState.speed || 1.0));
  const adjustedDuration = Math.max(1, audioBuffer.duration / playbackRate);
  const totalFrames = Math.ceil(adjustedDuration * sampleRate);

  const offlineCtx = new OfflineAudioContext(2, totalFrames, sampleRate);

  // Source node with speed/pitch
  const source = offlineCtx.createBufferSource();
  source.buffer = audioBuffer;
  source.playbackRate.setValueAtTime(playbackRate, 0);

  // Master -3.5 dB Pre-Amp Headroom GainNode
  const preAmp = offlineCtx.createGain();
  preAmp.gain.setValueAtTime(Math.pow(10, -3.5 / 20), 0);
  source.connect(preAmp);

  // 10-Band EQ
  let lastNode: AudioNode = preAmp;
  for (let i = 0; i < EQUALIZER_FREQUENCIES.length; i++) {
    const filter = offlineCtx.createBiquadFilter();
    filter.type =
      i === 0
        ? 'lowshelf'
        : i === EQUALIZER_FREQUENCIES.length - 1
        ? 'highshelf'
        : 'peaking';
    if (filter.type === 'peaking') filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(EQUALIZER_FREQUENCIES[i], 0);
    filter.gain.setValueAtTime(eqEnabled ? eqGains[i] || 0 : 0, 0);
    lastNode.connect(filter);
    lastNode = filter;
  }

  // Dry + Convolver Reverb Mix (2.8s lush stereo hall)
  const reverbMix =
    studioState.reverbMix > 0.05
      ? studioState.reverbMix
      : studioState.preset === 'slowed_reverb'
      ? 0.65
      : studioState.preset === 'lofi_bass'
      ? 0.42
      : studioState.preset === 'spatial_8d'
      ? 0.25
      : 0;

  const mixSumNode = offlineCtx.createGain();
  mixSumNode.gain.setValueAtTime(1.0, 0);

  const dryGain = offlineCtx.createGain();
  dryGain.gain.setValueAtTime(reverbMix > 0 ? Math.max(0.55, 1 - reverbMix * 0.4) : 1.0, 0);
  lastNode.connect(dryGain);
  dryGain.connect(mixSumNode);

  if (reverbMix > 0.02) {
    const delayNode = offlineCtx.createDelay(1.0);
    delayNode.delayTime.setValueAtTime(0.16, 0);

    const reverbLp = offlineCtx.createBiquadFilter();
    reverbLp.type = 'lowpass';
    reverbLp.frequency.setValueAtTime(2800, 0);

    const feedbackGain = offlineCtx.createGain();
    feedbackGain.gain.setValueAtTime(0.34, 0);

    const wetGain = offlineCtx.createGain();
    wetGain.gain.setValueAtTime(reverbMix * 0.55, 0);

    lastNode.connect(delayNode);
    delayNode.connect(reverbLp);
    reverbLp.connect(feedbackGain);
    feedbackGain.connect(delayNode);

    reverbLp.connect(wetGain);
    wetGain.connect(mixSumNode);
  }

  // Bollywood Lo-Fi Vocal Warmth filters (85Hz highpass, 240Hz +3dB, 160Hz +3.5dB, 5.2kHz Q:0.7 lowpass)
  const isLofi = studioState.preset === 'lofi_bass';

  const lofiHighPass = offlineCtx.createBiquadFilter();
  lofiHighPass.type = 'highpass';
  lofiHighPass.frequency.setValueAtTime(isLofi ? 85 : 20, 0);

  const lofiLowMid = offlineCtx.createBiquadFilter();
  lofiLowMid.type = 'peaking';
  lofiLowMid.frequency.setValueAtTime(240, 0);
  lofiLowMid.Q.setValueAtTime(1.0, 0);
  lofiLowMid.gain.setValueAtTime(isLofi ? 3.0 : 0, 0);

  const lofiBass = offlineCtx.createBiquadFilter();
  lofiBass.type = 'lowshelf';
  lofiBass.frequency.setValueAtTime(160, 0);
  lofiBass.gain.setValueAtTime(isLofi ? 3.5 : 0, 0);

  const lofiHighCut = offlineCtx.createBiquadFilter();
  lofiHighCut.type = 'lowpass';
  lofiHighCut.Q.setValueAtTime(0.7, 0);
  lofiHighCut.frequency.setValueAtTime(isLofi ? 5200 : 20000, 0);

  mixSumNode.connect(lofiHighPass);
  lofiHighPass.connect(lofiLowMid);
  lofiLowMid.connect(lofiBass);
  lofiBass.connect(lofiHighCut);

  // Studio Brickwall Limiter (final stage before destination)
  const limiter = offlineCtx.createDynamicsCompressor();
  limiter.threshold.setValueAtTime(-1.5, 0);
  limiter.knee.setValueAtTime(6, 0);
  limiter.ratio.setValueAtTime(20, 0);
  limiter.attack.setValueAtTime(0.002, 0);
  limiter.release.setValueAtTime(0.15, 0);
  limiter.connect(offlineCtx.destination);

  // Procedural 78 BPM Bollywood Lo-Fi Groove (drums, sub-bass, pad, vinyl dust) routed through -3.5 dB headroom -> limiter
  const grooveVol = studioState.lofiGrooveVolume ?? 0.65;
  if (isLofi && grooveVol > 0.01) {
    const grooveBuffer = getLofiGrooveBuffer(offlineCtx, sampleRate);
    const grooveSrc = offlineCtx.createBufferSource();
    grooveSrc.buffer = grooveBuffer;
    grooveSrc.loop = true;

    const grooveHeadroom = offlineCtx.createGain();
    grooveHeadroom.gain.setValueAtTime(Math.pow(10, -3.5 / 20), 0);

    const grooveGain = offlineCtx.createGain();
    grooveGain.gain.setValueAtTime(grooveVol * 0.55, 0);

    grooveSrc.connect(grooveGain);
    grooveGain.connect(grooveHeadroom);
    grooveHeadroom.connect(limiter);
    grooveSrc.start(0);
    grooveSrc.stop(adjustedDuration);
  }

  // 8D Spatial StereoPanner automation across full track duration
  if (studioState.preset === 'spatial_8d' && typeof offlineCtx.createStereoPanner === 'function') {
    const panner = offlineCtx.createStereoPanner();
    const cycleSec = Math.max(2, studioState.spatialSpeed || 8);
    const curveSamples = Math.max(64, Math.min(8000, Math.ceil(adjustedDuration * 24)));
    const panCurve = new Float32Array(curveSamples);
    for (let i = 0; i < curveSamples; i++) {
      const t = (i / (curveSamples - 1)) * adjustedDuration;
      panCurve[i] = Math.sin((2 * Math.PI * t) / cycleSec);
    }
    panner.pan.setValueCurveAtTime(panCurve, 0, adjustedDuration);
    lofiHighCut.connect(panner);
    panner.connect(limiter);
  } else {
    lofiHighCut.connect(limiter);
  }

  // Ambience layers routed into limiter
  attachOfflineAmbienceLayers(offlineCtx, studioState, limiter, adjustedDuration);

  source.start(0);
  onProgress?.(35);

  // Smooth simulated progress while OfflineAudioContext renders
  let simulated = 35;
  const progressTimer = window.setInterval(() => {
    simulated = Math.min(84, simulated + 4);
    onProgress?.(simulated);
  }, 250);

  let renderedBuffer: AudioBuffer;
  try {
    renderedBuffer = await Promise.race([
      offlineCtx.startRendering(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Offline rendering timed out. Try a shorter track or restart the app.')), 45000)
      ),
    ]);
  } finally {
    clearInterval(progressTimer);
  }

  onProgress?.(88);
  await new Promise((r) => setTimeout(r, 20));
  const wavBlob = encodeStereoAudioBufferToWav(renderedBuffer);
  onProgress?.(94);
  await new Promise((r) => setTimeout(r, 20));

  const modeInfo = getStudioMixModeInfo(studioState, eqEnabled, eqGains);
  const cleanTitle = sanitizeFileName(track.title);
  const filename = `${cleanTitle} (${modeInfo.modeTag}).wav`;

  let savedLocationLabel = 'Downloads';
  let fileUri: string | undefined;

  if (Capacitor.isNativePlatform()) {
    const writeChunked = async (path: string, directory: Directory): Promise<string> => {
      const base64Data = await blobToBase64(wavBlob);
      const CHUNK_SIZE = 1024 * 1024; // 1MB base64 chunks (divisible by 4)
      let resUri = '';
      for (let offset = 0; offset < base64Data.length; offset += CHUNK_SIZE) {
        const chunk = base64Data.slice(offset, offset + CHUNK_SIZE);
        if (offset === 0) {
          const res = await Filesystem.writeFile({
            path,
            data: chunk,
            directory,
            recursive: true,
          });
          resUri = res.uri;
        } else {
          await Filesystem.appendFile({
            path,
            data: chunk,
            directory,
          });
        }
      }
      return resUri;
    };

    const relativeMusicPath = `Music/Raag Player/${filename}`;
    try {
      fileUri = await writeChunked(relativeMusicPath, Directory.ExternalStorage);
      savedLocationLabel = 'Music/Raag Player';
    } catch {
      const docsPath = `Raag Player/${filename}`;
      fileUri = await writeChunked(docsPath, Directory.Documents);
      savedLocationLabel = 'Documents/Raag Player';
    }
  } else {
    // Web / PWA blob download
    const url = URL.createObjectURL(wavBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    savedLocationLabel = 'Downloads';
  }

  // Register exported mix directly into Raag Player's IndexedDB song library
  const exportedId = `mix_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const exportedTrack: Track = {
    id: exportedId,
    title: `${track.title} (${modeInfo.modeTag})`,
    artist: track.artist || 'Unknown Artist',
    album: track.album || 'Raag Sound Studio',
    duration: renderedBuffer.duration,
    url: URL.createObjectURL(wavBlob),
    coverArt: track.coverArt,
    fileName: filename,
    filePath: fileUri,
    addedAt: Date.now(),
    isFavorite: false,
    playCount: 0,
  };

  await dbSaveTrack(exportedTrack, wavBlob);
  onProgress?.(100);

  return {
    track: exportedTrack,
    blob: wavBlob,
    filename,
    savedLocationLabel,
    fileUri,
  };
}
