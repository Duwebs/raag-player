/**
 * ambienceEngine.ts
 * 100% Offline Procedural Ambient Sound Generator using Web Audio API.
 * Layers synthesized:
 * - Soft Rain: filtered pink/brown noise with random gentle droplets
 * - Distant Thunder: low-frequency bandpassed rumble with slow modulation
 * - Vinyl Crackle: sparse random impulse clicks + warm dust surface noise
 * - Warm Fireplace: low crackle pops + warm air rumble
 */

export interface AmbienceLayerConfig {
  enabled: boolean;
  volume: number; // 0 to 1
}

export interface AmbienceMixerState {
  rain: AmbienceLayerConfig;
  thunder: AmbienceLayerConfig;
  vinyl: AmbienceLayerConfig;
  fireplace: AmbienceLayerConfig;
}

export const DEFAULT_AMBIENCE_MIXER_STATE: AmbienceMixerState = {
  rain: { enabled: false, volume: 0.45 },
  thunder: { enabled: false, volume: 0.4 },
  vinyl: { enabled: false, volume: 0.3 },
  fireplace: { enabled: false, volume: 0.4 },
};

class AmbienceEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private isMutedForPause = false;

  // Individual Layer Gains
  private rainGain: GainNode | null = null;
  private thunderGain: GainNode | null = null;
  private vinylGain: GainNode | null = null;
  private fireplaceGain: GainNode | null = null;

  // Active Sources
  private rainSource: AudioBufferSourceNode | null = null;
  private thunderInterval: number | null = null;
  private vinylSource: AudioBufferSourceNode | null = null;
  private fireplaceSource: AudioBufferSourceNode | null = null;

  private state: AmbienceMixerState = { ...DEFAULT_AMBIENCE_MIXER_STATE };

  private ensureContext(): AudioContext | null {
    if (this.ctx && this.ctx.state !== 'closed') {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    try {
      const AudioContextClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextClass) return null;

      this.ctx = new AudioContextClass({ latencyHint: 'playback', sampleRate: 44100 });
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(1.0, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);
      return this.ctx;
    } catch (err) {
      console.warn('[AmbienceEngine] Failed to initialize AudioContext:', err);
      return null;
    }
  }

  // --- Rain Generator (Brownian / Pink Noise + Bandpass) ---
  private startRain(ctx: AudioContext) {
    if (this.rainSource) return;

    const bufferSize = ctx.sampleRate * 4; // 4 seconds loop
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = buffer.getChannelData(0);

    let lastOut = 0.0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      output[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = output[i];
      output[i] *= 3.5; // gain compensation
    }

    this.rainSource = ctx.createBufferSource();
    this.rainSource.buffer = buffer;
    this.rainSource.loop = true;

    // Filter to soft rain sound
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1200, ctx.currentTime);

    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.setValueAtTime(200, ctx.currentTime);

    this.rainGain = ctx.createGain();
    const vol = this.state.rain.enabled ? this.state.rain.volume : 0;
    this.rainGain.gain.setValueAtTime(vol * 0.7, ctx.currentTime);

    this.rainSource.connect(filter);
    filter.connect(highpass);
    highpass.connect(this.rainGain);
    if (this.masterGain) {
      this.rainGain.connect(this.masterGain);
    }
    this.rainSource.start();
  }

  private stopRain() {
    if (this.rainSource) {
      try {
        this.rainSource.stop();
        this.rainSource.disconnect();
      } catch {
        // ignore
      }
      this.rainSource = null;
    }
    this.rainGain = null;
  }

  // --- Distant Thunder Generator (Periodic deep sub-bass bursts) ---
  private startThunder(ctx: AudioContext) {
    if (this.thunderInterval !== null) return;

    this.thunderGain = ctx.createGain();
    const vol = this.state.thunder.enabled ? this.state.thunder.volume : 0;
    this.thunderGain.gain.setValueAtTime(vol * 0.9, ctx.currentTime);
    if (this.masterGain) {
      this.thunderGain.connect(this.masterGain);
    }

    const triggerBurst = () => {
      if (!this.state.thunder.enabled || !this.ctx || !this.thunderGain) return;
      try {
        const osc = this.ctx.createOscillator();
        const rumbleFilter = this.ctx.createBiquadFilter();
        const burstGain = this.ctx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(45 + Math.random() * 25, this.ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(28, this.ctx.currentTime + 3.5);

        rumbleFilter.type = 'lowpass';
        rumbleFilter.frequency.setValueAtTime(160, this.ctx.currentTime);

        burstGain.gain.setValueAtTime(0.001, this.ctx.currentTime);
        burstGain.gain.exponentialRampToValueAtTime(0.8, this.ctx.currentTime + 0.6);
        burstGain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 4.2);

        osc.connect(rumbleFilter);
        rumbleFilter.connect(burstGain);
        burstGain.connect(this.thunderGain);

        osc.start(this.ctx.currentTime);
        osc.stop(this.ctx.currentTime + 4.5);
      } catch {
        // ignore
      }
    };

    // Initial trigger after 2 seconds
    window.setTimeout(triggerBurst, 1500);

    // Repeat every 14-22 seconds
    this.thunderInterval = window.setInterval(() => {
      triggerBurst();
    }, 16000);
  }

  private stopThunder() {
    if (this.thunderInterval !== null) {
      clearInterval(this.thunderInterval);
      this.thunderInterval = null;
    }
    this.thunderGain = null;
  }

  // --- Vinyl Crackle Generator (Micro-pops + surface hiss) ---
  private startVinyl(ctx: AudioContext) {
    if (this.vinylSource) return;

    const bufferSize = ctx.sampleRate * 3; // 3 seconds loop
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < bufferSize; i++) {
      // Dust bed
      let sample = (Math.random() * 2 - 1) * 0.015;
      // Random pop/tick impulse
      if (Math.random() < 0.0007) {
        sample += (Math.random() > 0.5 ? 1 : -1) * (0.3 + Math.random() * 0.5);
      }
      data[i] = sample;
    }

    this.vinylSource = ctx.createBufferSource();
    this.vinylSource.buffer = buffer;
    this.vinylSource.loop = true;

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.setValueAtTime(3200, ctx.currentTime);
    bandpass.Q.setValueAtTime(1.2, ctx.currentTime);

    this.vinylGain = ctx.createGain();
    const vol = this.state.vinyl.enabled ? this.state.vinyl.volume : 0;
    this.vinylGain.gain.setValueAtTime(vol * 0.8, ctx.currentTime);

    this.vinylSource.connect(bandpass);
    bandpass.connect(this.vinylGain);
    if (this.masterGain) {
      this.vinylGain.connect(this.masterGain);
    }
    this.vinylSource.start();
  }

  private stopVinyl() {
    if (this.vinylSource) {
      try {
        this.vinylSource.stop();
        this.vinylSource.disconnect();
      } catch {
        // ignore
      }
      this.vinylSource = null;
    }
    this.vinylGain = null;
  }

  // --- Warm Fireplace Generator (Crackles + warm air) ---
  private startFireplace(ctx: AudioContext) {
    if (this.fireplaceSource) return;

    const bufferSize = ctx.sampleRate * 3.5;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    let lastVal = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      // Warm brown airflow
      lastVal = (lastVal + 0.03 * white) / 1.03;
      let sample = lastVal * 1.5;

      // Wood snap / pop impulse
      if (Math.random() < 0.0012) {
        sample += (Math.random() * 2 - 1) * (0.4 + Math.random() * 0.4);
      }
      data[i] = sample;
    }

    this.fireplaceSource = ctx.createBufferSource();
    this.fireplaceSource.buffer = buffer;
    this.fireplaceSource.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(800, ctx.currentTime);

    this.fireplaceGain = ctx.createGain();
    const vol = this.state.fireplace.enabled ? this.state.fireplace.volume : 0;
    this.fireplaceGain.gain.setValueAtTime(vol * 0.75, ctx.currentTime);

    this.fireplaceSource.connect(filter);
    filter.connect(this.fireplaceGain);
    if (this.masterGain) {
      this.fireplaceGain.connect(this.masterGain);
    }
    this.fireplaceSource.start();
  }

  private stopFireplace() {
    if (this.fireplaceSource) {
      try {
        this.fireplaceSource.stop();
        this.fireplaceSource.disconnect();
      } catch {
        // ignore
      }
      this.fireplaceSource = null;
    }
    this.fireplaceGain = null;
  }

  // --- Synchronize Active Mixer State ---
  public sync(state: AmbienceMixerState) {
    this.state = state;
    const anyActive =
      state.rain.enabled ||
      state.thunder.enabled ||
      state.vinyl.enabled ||
      state.fireplace.enabled;

    if (!anyActive) {
      this.stopAll();
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;

    // Rain
    if (state.rain.enabled) {
      this.startRain(ctx);
      if (this.rainGain) {
        this.rainGain.gain.setTargetAtTime(state.rain.volume * 0.7, ctx.currentTime, 0.03);
      }
    } else {
      this.stopRain();
    }

    // Thunder
    if (state.thunder.enabled) {
      this.startThunder(ctx);
      if (this.thunderGain) {
        this.thunderGain.gain.setTargetAtTime(state.thunder.volume * 0.9, ctx.currentTime, 0.03);
      }
    } else {
      this.stopThunder();
    }

    // Vinyl
    if (state.vinyl.enabled) {
      this.startVinyl(ctx);
      if (this.vinylGain) {
        this.vinylGain.gain.setTargetAtTime(state.vinyl.volume * 0.8, ctx.currentTime, 0.03);
      }
    } else {
      this.stopVinyl();
    }

    // Fireplace
    if (state.fireplace.enabled) {
      this.startFireplace(ctx);
      if (this.fireplaceGain) {
        this.fireplaceGain.gain.setTargetAtTime(state.fireplace.volume * 0.75, ctx.currentTime, 0.03);
      }
    } else {
      this.stopFireplace();
    }
  }

  public setPaused(paused: boolean) {
    if (!this.ctx || !this.masterGain) return;
    this.isMutedForPause = paused;
    const target = paused ? 0.0 : 1.0;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.05);
  }

  public stopAll() {
    this.stopRain();
    this.stopThunder();
    this.stopVinyl();
    this.stopFireplace();
  }

  public hasAnyActive(): boolean {
    return (
      this.state.rain.enabled ||
      this.state.thunder.enabled ||
      this.state.vinyl.enabled ||
      this.state.fireplace.enabled
    );
  }
}

export const ambienceEngine = new AmbienceEngine();
