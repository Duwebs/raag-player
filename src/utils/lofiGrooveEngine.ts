/**
 * lofiGrooveEngine.ts
 * 100% Offline Procedural Bollywood Lo-Fi Remix Accompaniment Engine (~78 BPM)
 * Pure fast Float32Array synthesis (< 15ms) — zero nested OfflineAudioContext overhead.
 * Generates a seamless 4-bar 78 BPM loop:
 * - Chill Boom-Bap Drums (55Hz pitch-drop kick, soft filtered snare/rimshot on 2 & 4, swung hi-hats)
 * - Deep Warm Sub-Bass (49-61.7Hz low-passed sine)
 * - Dreamy Ambient Synth Pad + subtle Vinyl Dust texture
 */

let cachedGrooveBuffer: AudioBuffer | null = null;
let cachedSampleRate = 0;

/**
 * Generates a sample-accurate 4-bar 78 BPM Bollywood Lo-Fi accompaniment AudioBuffer.
 * Cached in memory so live playback and offline export share the exact groove with zero CPU jitter.
 */
export function getLofiGrooveBuffer(
  ctx: BaseAudioContext,
  sampleRate = 44100
): AudioBuffer {
  if (cachedGrooveBuffer && cachedSampleRate === sampleRate) {
    return cachedGrooveBuffer;
  }

  const bpm = 78;
  const beatSec = 60 / bpm; // ~0.76923s
  const barSec = beatSec * 4; // ~3.07692s
  const totalBars = 4;
  const loopDuration = barSec * totalBars;
  const totalFrames = Math.ceil(loopDuration * sampleRate);

  const buffer = ctx.createBuffer(2, totalFrames, sampleRate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  const barFrames = Math.floor(barSec * sampleRate);
  const beatFrames = Math.floor(beatSec * sampleRate);

  // 1. Dreamy Ambient Synth Pad (warm detuned sine/triangle chords across 4 bars)
  const padFreqs = [
    [146.83, 220.0, 261.63], // Bar 1: Dm7 warmth
    [130.81, 196.0, 246.94], // Bar 2: Cmaj7 warmth
    [116.54, 174.61, 220.0], // Bar 3: Bbmaj7 warmth
    [110.0, 164.81, 196.0],  // Bar 4: Am7 warmth
  ];

  let padLpL = 0;
  let padLpR = 0;
  const padAlpha = 0.08;

  for (let bar = 0; bar < totalBars; bar++) {
    const startIdx = bar * barFrames;
    const endIdx = Math.min(totalFrames, startIdx + barFrames);
    const len = endIdx - startIdx;
    const freqs = padFreqs[bar];
    const fadeFrames = Math.floor(0.35 * sampleRate);

    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      let env = 1.0;
      if (i < fadeFrames) env = i / fadeFrames;
      else if (i > len - fadeFrames) env = (len - i) / fadeFrames;

      let sL = 0;
      let sR = 0;
      for (let f = 0; f < freqs.length; f++) {
        const base = freqs[f];
        sL += Math.sin(2 * Math.PI * (base * 0.9965) * t);
        sR += Math.sin(2 * Math.PI * (base * 1.0035) * t);
      }
      sL = (sL / freqs.length) * 0.065 * env;
      sR = (sR / freqs.length) * 0.065 * env;

      padLpL += padAlpha * (sL - padLpL);
      padLpR += padAlpha * (sR - padLpR);

      left[startIdx + i] += padLpL;
      right[startIdx + i] += padLpR;
    }
  }

  // 2. Deep Warm Sub-Bass (49 - 61.7 Hz locking with kick)
  const subBassNotes = [49.0, 55.0, 61.74, 55.0];
  for (let bar = 0; bar < totalBars; bar++) {
    const barStart = bar * barFrames;
    const freq = subBassNotes[bar];
    const hits = [0, Math.floor(1.5 * beatFrames), Math.floor(2.5 * beatFrames)];
    const durFrames = Math.floor(beatSec * 1.1 * sampleRate);

    for (const offset of hits) {
      const start = barStart + offset;
      const count = Math.min(durFrames, totalFrames - start);
      const attack = Math.floor(0.03 * sampleRate);
      for (let i = 0; i < count; i++) {
        const t = i / sampleRate;
        const env =
          i < attack
            ? i / attack
            : Math.exp(-3.2 * ((i - attack) / Math.max(1, count - attack)));
        const val = Math.sin(2 * Math.PI * freq * t) * 0.24 * env;
        left[start + i] += val;
        right[start + i] += val;
      }
    }
  }

  // 3. Chill Boom-Bap Drums
  for (let bar = 0; bar < totalBars; bar++) {
    const barStart = bar * barFrames;

    // Kick (110Hz -> 52Hz sine pitch-drop)
    const kickOffsets =
      bar % 2 === 0
        ? [0, Math.floor(1.5 * beatFrames), Math.floor(2.0 * beatFrames)]
        : [0, Math.floor(1.5 * beatFrames), Math.floor(2.5 * beatFrames)];

    const kickLen = Math.floor(0.28 * sampleRate);
    for (const offset of kickOffsets) {
      const start = barStart + offset;
      const count = Math.min(kickLen, totalFrames - start);
      let phase = 0;
      for (let i = 0; i < count; i++) {
        const t = i / sampleRate;
        const freq = 50 + 65 * Math.exp(-26 * t);
        phase += (2 * Math.PI * freq) / sampleRate;
        const env = Math.exp(-10.5 * t);
        const val = Math.sin(phase) * 0.42 * env;
        left[start + i] += val;
        right[start + i] += val;
      }
    }

    // Soft Filtered Snare / Rimshot on beats 2 & 4
    const snareLen = Math.floor(0.15 * sampleRate);
    for (const beatIdx of [1, 3]) {
      const start = barStart + beatIdx * beatFrames;
      const count = Math.min(snareLen, totalFrames - start);
      let lp = 0;
      for (let i = 0; i < count; i++) {
        const t = i / sampleRate;
        const noise = Math.random() * 2 - 1;
        lp += 0.22 * (noise - lp);
        const noiseEnv = Math.exp(-24 * t);
        const body = Math.sin(2 * Math.PI * (185 - 65 * Math.min(1, t * 18)) * t) * Math.exp(-32 * t);
        const val = lp * 0.18 * noiseEnv + body * 0.14;
        left[start + i] += val;
        right[start + i] += val;
      }
    }

    // Gentle Swung Hi-Hat Ticks (8th notes with swing)
    const hatLen = Math.floor(0.045 * sampleRate);
    for (let step = 0; step < 8; step++) {
      const isOffbeat = step % 2 === 1;
      const swingSamples = isOffbeat ? Math.floor(0.028 * sampleRate) : 0;
      const start = barStart + Math.floor(step * (beatFrames / 2)) + swingSamples;
      const count = Math.min(hatLen, totalFrames - start);
      const vel = isOffbeat ? 0.045 : 0.07;
      let prev = 0;
      for (let i = 0; i < count; i++) {
        const t = i / sampleRate;
        const white = Math.random() * 2 - 1;
        // Simple highpass differentiation for silky hat
        const hp = white - prev * 0.75;
        prev = white;
        const val = hp * vel * Math.exp(-75 * t);
        left[start + i] += val;
        right[start + i] += val;
      }
    }
  }

  // 4. Subtle Vinyl Dust Texture
  for (let i = 0; i < totalFrames; i++) {
    let s = (Math.random() * 2 - 1) * 0.004;
    if (Math.random() < 0.0004) {
      s += (Math.random() > 0.5 ? 1 : -1) * (0.04 + Math.random() * 0.06);
    }
    left[i] += s;
    right[i] += s;
  }

  cachedGrooveBuffer = buffer;
  cachedSampleRate = sampleRate;
  return buffer;
}
