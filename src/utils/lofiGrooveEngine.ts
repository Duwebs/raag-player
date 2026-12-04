/**
 * lofiGrooveEngine.ts
 * 100% Offline Procedural Bollywood Lo-Fi Remix Accompaniment Engine (~78 BPM)
 * Generates:
 * - Lush 2.8s Stereo Hall Impulse Response for ConvolverNode vocal reverb
 * - Seamless 4-bar 78 BPM procedural Lo-Fi Groove AudioBuffer:
 *   - Chill Boom-Bap Drums (55Hz pitch-drop kick, soft filtered snare/rimshot on 2 & 4, swung hi-hats)
 *   - Deep Warm Sub-Bass (45-65Hz low-passed sine/triangle)
 *   - Dreamy Ambient Synth Pad + subtle Vinyl Dust texture
 * Works identically in both live AudioContext playback and OfflineAudioContext WAV export.
 */

let cachedGrooveBuffer: AudioBuffer | null = null;
let grooveRenderPromise: Promise<AudioBuffer | null> | null = null;

/**
 * Generates a lush stereo hall impulse response (2.8s exponential decay) for ConvolverNode.
 */
export function createHallImpulseResponse(
  ctx: BaseAudioContext,
  durationSec = 2.8,
  decay = 2.4
): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(rate * durationSec));
  const impulse = ctx.createBuffer(2, length, rate);

  for (let ch = 0; ch < 2; ch++) {
    const channelData = impulse.getChannelData(ch);
    let lpState = 0;
    for (let i = 0; i < length; i++) {
      const n = i / length;
      const env = Math.pow(1 - n, decay);
      const white = Math.random() * 2 - 1;
      // Gentle damping on reverb tail for warm Bollywood lo-fi smoothness
      lpState = lpState * 0.45 + white * 0.55;
      channelData[i] = lpState * env;
    }
  }
  return impulse;
}

/**
 * Pre-renders a sample-accurate 4-bar 78 BPM Bollywood Lo-Fi accompaniment loop.
 * Cached in memory so live playback and offline export share the exact groove with zero CPU jitter.
 */
export async function getLofiGrooveBuffer(sampleRate = 44100): Promise<AudioBuffer | null> {
  if (cachedGrooveBuffer && cachedGrooveBuffer.sampleRate === sampleRate) {
    return cachedGrooveBuffer;
  }
  if (grooveRenderPromise) {
    return grooveRenderPromise;
  }

  grooveRenderPromise = (async () => {
    try {
      const bpm = 78;
      const beatSec = 60 / bpm; // ~0.76923s
      const barSec = beatSec * 4; // ~3.07692s
      const totalBars = 4;
      const loopDuration = barSec * totalBars; // ~12.30769s
      const totalFrames = Math.ceil(loopDuration * sampleRate);

      const offline = new OfflineAudioContext(2, totalFrames, sampleRate);

      const grooveBus = offline.createGain();
      grooveBus.gain.setValueAtTime(0.85, 0);
      grooveBus.connect(offline.destination);

      // Shared white-noise buffer for snare/hats/vinyl
      const noiseLen = Math.floor(sampleRate * 0.5);
      const noiseBuf = offline.createBuffer(1, noiseLen, sampleRate);
      const noiseData = noiseBuf.getChannelData(0);
      for (let i = 0; i < noiseLen; i++) {
        noiseData[i] = Math.random() * 2 - 1;
      }

      // 1. Dreamy Ambient Synth Pad (warm detuned sine/triangle chords across 4 bars)
      const padFreqs = [
        [146.83, 220.0, 261.63], // Bar 1: Dm7-ish warmth
        [130.81, 196.0, 246.94], // Bar 2: Cmaj7 warmth
        [116.54, 174.61, 220.0], // Bar 3: Bbmaj7 warmth
        [110.0, 164.81, 196.0],  // Bar 4: Am7 warmth
      ];

      const padFilter = offline.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.setValueAtTime(680, 0);
      padFilter.Q.setValueAtTime(0.6, 0);

      const padGain = offline.createGain();
      padGain.gain.setValueAtTime(0.14, 0);
      padFilter.connect(padGain);
      padGain.connect(grooveBus);

      for (let bar = 0; bar < totalBars; bar++) {
        const barStart = bar * barSec;
        const barEnd = Math.min(loopDuration, barStart + barSec);
        const freqs = padFreqs[bar];

        for (const freq of freqs) {
          for (const detune of [-6, 6]) {
            const osc = offline.createOscillator();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(freq, barStart);
            osc.detune.setValueAtTime(detune, barStart);

            const vGain = offline.createGain();
            vGain.gain.setValueAtTime(0.001, barStart);
            vGain.gain.linearRampToValueAtTime(0.18, barStart + 0.45);
            vGain.gain.setValueAtTime(0.18, Math.max(barStart + 0.45, barEnd - 0.35));
            vGain.gain.linearRampToValueAtTime(0.001, barEnd);

            osc.connect(vGain);
            vGain.connect(padFilter);
            osc.start(barStart);
            osc.stop(barEnd);
          }
        }
      }

      // 2. Deep Warm Sub-Bass (45-65 Hz locking with kick)
      const subBassNotes = [49.0, 55.0, 61.74, 55.0]; // G1, A1, B1, A1 (49-61.7Hz)
      const subFilter = offline.createBiquadFilter();
      subFilter.type = 'lowpass';
      subFilter.frequency.setValueAtTime(115, 0);
      subFilter.connect(grooveBus);

      for (let bar = 0; bar < totalBars; bar++) {
        const barStart = bar * barSec;
        const bassFreq = subBassNotes[bar];
        const hits = [0, 1.5 * beatSec, 2.5 * beatSec];

        for (const offset of hits) {
          const t = barStart + offset;
          const dur = Math.min(beatSec * 1.15, loopDuration - t);
          if (dur <= 0.05) continue;

          const osc = offline.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(bassFreq, t);

          const g = offline.createGain();
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(0.38, t + 0.04);
          g.gain.exponentialRampToValueAtTime(0.001, t + dur);

          osc.connect(g);
          g.connect(subFilter);
          osc.start(t);
          osc.stop(t + dur);
        }
      }

      // 3. Chill Boom-Bap Drums (Kick, Snare/Rimshot on 2 & 4, Swung Hi-Hats)
      const drumKickFilter = offline.createBiquadFilter();
      drumKickFilter.type = 'lowpass';
      drumKickFilter.frequency.setValueAtTime(175, 0);
      drumKickFilter.connect(grooveBus);

      for (let bar = 0; bar < totalBars; bar++) {
        const barStart = bar * barSec;

        // Kick hits: beat 1, syncopated 2-and, and 3-and on alternate bars
        const kickOffsets =
          bar % 2 === 0
            ? [0, 1.5 * beatSec, 2.0 * beatSec]
            : [0, 1.5 * beatSec, 2.5 * beatSec];

        for (const offset of kickOffsets) {
          const t = barStart + offset;
          if (t >= loopDuration) continue;
          const osc = offline.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(112, t);
          osc.frequency.exponentialRampToValueAtTime(55, t + 0.085);
          osc.frequency.exponentialRampToValueAtTime(42, t + 0.24);

          const g = offline.createGain();
          g.gain.setValueAtTime(0.62, t);
          g.gain.exponentialRampToValueAtTime(0.001, Math.min(loopDuration, t + 0.28));

          osc.connect(g);
          g.connect(drumKickFilter);
          osc.start(t);
          osc.stop(Math.min(loopDuration, t + 0.3));
        }

        // Soft Filtered Snare / Rimshot on beats 2 & 4 (1-based: indices 1 & 3)
        for (const beatIdx of [1, 3]) {
          const t = barStart + beatIdx * beatSec;
          if (t >= loopDuration) continue;

          // Filtered noise burst
          const nSrc = offline.createBufferSource();
          nSrc.buffer = noiseBuf;
          const bp = offline.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(1150, t);
          bp.Q.setValueAtTime(0.9, t);

          const lp = offline.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(2600, t);

          const nGain = offline.createGain();
          nGain.gain.setValueAtTime(0.22, t);
          nGain.gain.exponentialRampToValueAtTime(0.001, Math.min(loopDuration, t + 0.14));

          nSrc.connect(bp);
          bp.connect(lp);
          lp.connect(nGain);
          nGain.connect(grooveBus);
          nSrc.start(t);
          nSrc.stop(Math.min(loopDuration, t + 0.16));

          // Soft rim/body tone
          const bodyOsc = offline.createOscillator();
          bodyOsc.type = 'triangle';
          bodyOsc.frequency.setValueAtTime(190, t);
          bodyOsc.frequency.exponentialRampToValueAtTime(115, t + 0.05);

          const bGain = offline.createGain();
          bGain.gain.setValueAtTime(0.16, t);
          bGain.gain.exponentialRampToValueAtTime(0.001, Math.min(loopDuration, t + 0.08));

          bodyOsc.connect(bGain);
          bGain.connect(grooveBus);
          bodyOsc.start(t);
          bodyOsc.stop(Math.min(loopDuration, t + 0.09));
        }

        // Gentle Swung Hi-Hat Ticks (8th notes with swing)
        for (let step = 0; step < 8; step++) {
          const isOffbeat = step % 2 === 1;
          const swingOffset = isOffbeat ? 0.028 : 0;
          const t = barStart + step * (beatSec / 2) + swingOffset;
          if (t >= loopDuration) continue;

          const hSrc = offline.createBufferSource();
          hSrc.buffer = noiseBuf;

          const hp = offline.createBiquadFilter();
          hp.type = 'highpass';
          hp.frequency.setValueAtTime(6400, t);

          const lp = offline.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(10200, t);

          const hGain = offline.createGain();
          const vel = isOffbeat ? 0.055 : 0.085;
          hGain.gain.setValueAtTime(vel, t);
          hGain.gain.exponentialRampToValueAtTime(0.001, Math.min(loopDuration, t + 0.05));

          hSrc.connect(hp);
          hp.connect(lp);
          lp.connect(hGain);
          hGain.connect(grooveBus);
          hSrc.start(t);
          hSrc.stop(Math.min(loopDuration, t + 0.06));
        }
      }

      // 4. Subtle Vinyl Dust Bed across the 4-bar loop
      const vinylBuf = offline.createBuffer(1, totalFrames, sampleRate);
      const vData = vinylBuf.getChannelData(0);
      for (let i = 0; i < totalFrames; i++) {
        let s = (Math.random() * 2 - 1) * 0.01;
        if (Math.random() < 0.0005) {
          s += (Math.random() > 0.5 ? 1 : -1) * (0.22 + Math.random() * 0.35);
        }
        vData[i] = s;
      }
      const vSrc = offline.createBufferSource();
      vSrc.buffer = vinylBuf;
      const vBp = offline.createBiquadFilter();
      vBp.type = 'bandpass';
      vBp.frequency.setValueAtTime(3000, 0);
      vBp.Q.setValueAtTime(1.1, 0);
      const vGain = offline.createGain();
      vGain.gain.setValueAtTime(0.18, 0);
      vSrc.connect(vBp);
      vBp.connect(vGain);
      vGain.connect(grooveBus);
      vSrc.start(0);

      cachedGrooveBuffer = await offline.startRendering();
      return cachedGrooveBuffer;
    } catch (err) {
      console.warn('[LofiGrooveEngine] Failed to render groove buffer:', err);
      return null;
    } finally {
      grooveRenderPromise = null;
    }
  })();

  return grooveRenderPromise;
}
