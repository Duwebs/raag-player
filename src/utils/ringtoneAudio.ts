import { Track } from '../types';
import { dbGetAudioBlob } from './db';

/**
 * Loads raw audio bytes for a track (IndexedDB blob first, then playable URL) and decodes to an AudioBuffer.
 */
export async function extractTrackAudioBuffer(track: Track): Promise<AudioBuffer | null> {
  try {
    let arrayBuffer: ArrayBuffer | null = null;
    const blob = await dbGetAudioBlob(track.id);
    if (blob) {
      arrayBuffer = await blob.arrayBuffer();
    } else if (track.url) {
      const res = await fetch(track.url);
      if (res.ok) {
        arrayBuffer = await res.arrayBuffer();
      }
    }

    if (!arrayBuffer || arrayBuffer.byteLength === 0) return null;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    try {
      return await ctx.decodeAudioData(arrayBuffer.slice(0));
    } finally {
      await ctx.close().catch(() => {});
    }
  } catch {
    return null;
  }
}

/**
 * Computes normalized waveform amplitudes (0.16..1.0) across N bars from an AudioBuffer or deterministic seed fallback.
 */
export function computeWaveformPeaks(
  buffer: AudioBuffer | null,
  barCount = 72,
  seedKey = ''
): number[] {
  if (buffer && buffer.length > 0) {
    const channel = buffer.getChannelData(0);
    const step = Math.max(1, Math.floor(channel.length / barCount));
    const peaks: number[] = [];
    let maxPeak = 0.001;

    for (let i = 0; i < barCount; i++) {
      const start = i * step;
      const end = Math.min(channel.length, start + step);
      // Sample evenly inside bucket for instantaneous analysis on long audio files
      const innerStride = Math.max(1, Math.floor((end - start) / 48));
      let peak = 0;
      for (let j = start; j < end; j += innerStride) {
        const abs = Math.abs(channel[j]);
        if (abs > peak) peak = abs;
      }
      if (peak > maxPeak) maxPeak = peak;
      peaks.push(peak);
    }

    return peaks.map((p) => {
      const norm = p / maxPeak;
      return Math.max(0.16, Math.min(1, 0.16 + norm * 0.84));
    });
  }

  // Deterministic expressive contour fallback when browser WebView blocks decoding native URIs
  let hash = 2166136261;
  for (let i = 0; i < seedKey.length; i++) {
    hash ^= seedKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const bars: number[] = [];
  for (let i = 0; i < barCount; i++) {
    const t = i / barCount;
    const phrase = Math.sin(t * Math.PI * 5 + (hash % 17)) * 0.25 + 0.52;
    const micro = Math.abs(Math.sin(i * 1.45 + (hash % 31))) * 0.34;
    bars.push(Math.max(0.18, Math.min(0.96, phrase + micro - 0.14)));
  }
  return bars;
}

/**
 * Slices [startSec, endSec] from an AudioBuffer into a clean 16-bit PCM WAV Blob.
 */
export function encodeAudioBufferSliceToWav(
  buffer: AudioBuffer,
  startSec: number,
  endSec: number
): Blob {
  const sr = buffer.sampleRate || 44100;
  const startFrame = Math.max(0, Math.floor(startSec * sr));
  const endFrame = Math.min(buffer.length, Math.max(startFrame + sr, Math.floor(endSec * sr)));
  const frameCount = Math.max(1, endFrame - startFrame);

  // Mix down to mono 16-bit PCM WAV to keep trimmed Android ringtones crisp (~2.6MB for 30s)
  const channels = buffer.numberOfChannels || 1;
  const dataSize = frameCount * 2;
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
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sr, true);
  view.setUint32(28, sr * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channelRefs: Float32Array[] = [];
  for (let c = 0; c < channels; c++) {
    channelRefs.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    const idx = startFrame + i;
    for (let c = 0; c < channels; c++) {
      sum += channelRefs[c][idx] || 0;
    }
    const sample = Math.max(-1, Math.min(1, sum / channels));
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    offset += 2;
  }

  return new Blob([arrayBuf], { type: 'audio/wav' });
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma !== -1 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed reading trimmed audio blob'));
    reader.readAsDataURL(blob);
  });
}
