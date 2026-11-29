/**
 * voiceCommands.ts
 * Offline-capable voice command engine for Raag Player.
 * Uses Web Speech Recognition API with auto-restart for Hands-Free mode.
 * No external dependencies — fuzzy matching is built-in via edit distance.
 */

import { Track } from '../types';

// ─── Types ───────────────────────────────────────────────────────────────────

export type VoiceCommandType =
  | 'next'
  | 'prev'
  | 'pause'
  | 'play'
  | 'volumeUp'
  | 'volumeDown'
  | 'playTrack';

export interface VoiceCommand {
  type: VoiceCommandType;
  track?: Track; // set when type === 'playTrack'
  rawText: string;
}

export type VoiceState = 'idle' | 'listening' | 'processing' | 'error';

type TranscriptCallback = (transcript: string, isFinal: boolean) => void;
type CommandCallback = (cmd: VoiceCommand) => void;
type ErrorCallback = (err: string) => void;
type StateChangeCallback = (state: VoiceState) => void;

// ─── Wake-word prefixes to strip before parsing ───────────────────────────────

const WAKE_PREFIXES = ['hey raag', 'hey rag', 'ok raag', 'hello raag', 'raag'];

// ─── Command keyword maps ─────────────────────────────────────────────────────

const NEXT_KEYWORDS = ['next song', 'next track', 'next', 'skip', 'skip song', 'forward'];
const PREV_KEYWORDS = ['previous song', 'previous track', 'previous', 'prev song', 'prev', 'back', 'go back'];
const PAUSE_KEYWORDS = ['pause music', 'pause song', 'pause', 'stop music', 'stop'];
const PLAY_KEYWORDS = ['resume music', 'resume', 'start music', 'start', 'play'];
const VOLUME_UP_KEYWORDS = ['volume up', 'louder', 'increase volume', 'turn up'];
const VOLUME_DOWN_KEYWORDS = ['volume down', 'quieter', 'lower volume', 'decrease volume', 'turn down'];

// ─── Fuzzy match helpers ──────────────────────────────────────────────────────

/** Levenshtein edit distance (capped at 32 chars for performance) */
function editDistance(a: string, b: string): number {
  const la = Math.min(a.length, 32);
  const lb = Math.min(b.length, 32);
  const dp: number[][] = Array.from({ length: la + 1 }, (_, i) =>
    Array.from({ length: lb + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  );
  for (let i = 1; i <= la; i++) {
    for (let j = 1; j <= lb; j++) {
      dp[i][j] =
        a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[la][lb];
}

/** Similarity score 0–1 (higher = better match). */
function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - editDistance(a, b) / maxLen;
}

/**
 * Fuzzy-match a query against track titles and artists.
 * Returns the best match above 0.35 threshold, or null.
 */
export function fuzzyMatchTrack(query: string, tracks: Track[]): Track | null {
  const q = query.toLowerCase().trim();
  if (!q || tracks.length === 0) return null;

  let best: Track | null = null;
  let bestScore = 0;

  for (const track of tracks) {
    const title = (track.title || '').toLowerCase();
    const artist = (track.artist || '').toLowerCase();

    // Exact substring wins immediately
    if (title === q || title.includes(q) || artist === q || artist.includes(q)) {
      return track;
    }

    // Partial word match scoring
    const titleScore = similarity(q, title.slice(0, q.length + 4));
    const artistScore = similarity(q, artist.slice(0, q.length + 4));
    const score = Math.max(titleScore, artistScore);

    if (score > bestScore) {
      bestScore = score;
      best = track;
    }
  }

  return bestScore >= 0.35 ? best : null;
}

/** Strip a wake-word prefix from the beginning of a phrase. */
function stripWakeWord(text: string): string {
  for (const prefix of WAKE_PREFIXES) {
    if (text.startsWith(prefix)) {
      return text.slice(prefix.length).replace(/^[\s,]+/, '');
    }
  }
  return text;
}

/** Check if text matches any keyword from a list (exact or starts-with). */
function matchesAny(text: string, keywords: string[]): boolean {
  return keywords.some((kw) => text === kw || text.startsWith(kw + ' '));
}

/**
 * Parse a voice transcript into a structured VoiceCommand.
 * Returns null if the text doesn't match any known command.
 */
export function parseCommand(rawText: string, tracks: Track[]): VoiceCommand | null {
  const text = stripWakeWord(rawText.toLowerCase().trim());
  if (!text) return null;

  if (matchesAny(text, NEXT_KEYWORDS)) {
    return { type: 'next', rawText };
  }
  if (matchesAny(text, PREV_KEYWORDS)) {
    return { type: 'prev', rawText };
  }
  if (matchesAny(text, PAUSE_KEYWORDS)) {
    return { type: 'pause', rawText };
  }
  if (matchesAny(text, VOLUME_UP_KEYWORDS)) {
    return { type: 'volumeUp', rawText };
  }
  if (matchesAny(text, VOLUME_DOWN_KEYWORDS)) {
    return { type: 'volumeDown', rawText };
  }

  // "play [song or artist name]" — must check before generic 'play'
  const playPrefixes = ['play ', 'put on ', 'queue ', 'listen to '];
  for (const prefix of playPrefixes) {
    if (text.startsWith(prefix)) {
      const query = text.slice(prefix.length).trim();
      if (query) {
        const track = fuzzyMatchTrack(query, tracks);
        if (track) {
          return { type: 'playTrack', track, rawText };
        }
      }
    }
  }

  // Generic "play" / "resume"
  if (matchesAny(text, PLAY_KEYWORDS)) {
    return { type: 'play', rawText };
  }

  return null;
}

// ─── SpeechRecognition engine ─────────────────────────────────────────────────

export class VoiceCommandEngine {
  private recognition: SpeechRecognition | null = null;
  private onTranscript: TranscriptCallback = () => {};
  private onCommand: CommandCallback = () => {};
  private onError: ErrorCallback = () => {};
  private onStateChange: StateChangeCallback = () => {};
  private tracks: Track[] = [];
  private handsFreeMode = false;
  private isRunning = false;
  private restartTimeout: ReturnType<typeof setTimeout> | null = null;
  private currentLang: string = 'en-IN';

  /** Returns true if Web Speech Recognition is available in this browser. */
  static isSupported(): boolean {
    return typeof window !== 'undefined' && !!(
      (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
    );
  }

  setup(
    onTranscript: TranscriptCallback,
    onCommand: CommandCallback,
    onError: ErrorCallback,
    onStateChange: StateChangeCallback,
  ): void {
    this.onTranscript = onTranscript;
    this.onCommand = onCommand;
    this.onError = onError;
    this.onStateChange = onStateChange;
  }

  setTracks(tracks: Track[]): void {
    this.tracks = tracks;
  }

  setHandsFreeMode(enabled: boolean): void {
    this.handsFreeMode = enabled;
  }

  start(): void {
    if (this.isRunning) return;
    if (!VoiceCommandEngine.isSupported()) {
      this.onError('Speech recognition is not supported in this browser.');
      this.onStateChange('error');
      return;
    }

    const SpeechRecognitionCtor =
      (window as unknown as { SpeechRecognition?: typeof SpeechRecognition }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: typeof SpeechRecognition }).webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) return;

    try {
      this.recognition = new SpeechRecognitionCtor();
    } catch {
      this.onError('Unable to initialize speech recognition');
      this.onStateChange('error');
      return;
    }

    const r = this.recognition;

    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 1;

    try {
      r.lang = this.currentLang;
    } catch {
      r.lang = 'en-US';
      this.currentLang = 'en-US';
    }

    r.onstart = () => {
      this.isRunning = true;
      this.onStateChange('listening');
    };

    r.onresult = (event: SpeechRecognitionEvent) => {
      let interimTranscript = '';
      let finalTranscript = '';

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result[0].transcript;
        if (result.isFinal) {
          finalTranscript += text;
        } else {
          interimTranscript += text;
        }
      }

      if (interimTranscript) {
        this.onTranscript(interimTranscript, false);
        this.onStateChange('listening');
      }

      if (finalTranscript) {
        this.onTranscript(finalTranscript, true);
        this.onStateChange('processing');

        const cmd = parseCommand(finalTranscript, this.tracks);
        if (cmd) {
          this.onCommand(cmd);
        }
        setTimeout(() => {
          if (this.isRunning) this.onStateChange('listening');
        }, 1200);
      }
    };

    r.onerror = (event: SpeechRecognitionErrorEvent) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        this.onError('Microphone permission denied');
        this.onStateChange('error');
        this.isRunning = false;
        return;
      }
      if (event.error === 'language-not-supported' && this.currentLang !== 'en-US') {
        this.currentLang = 'en-US';
        this.stop();
        setTimeout(() => this.start(), 200);
        return;
      }
      if (event.error === 'no-speech' || event.error === 'audio-capture') {
        // Non-fatal — continuous listening keeps going or restarts via onend
        return;
      }
      this.onError(`Voice: ${event.error}`);
    };

    r.onend = () => {
      this.isRunning = false;
      // Auto-restart when hands-free mode is active
      if (this.handsFreeMode && this.recognition) {
        this.restartTimeout = setTimeout(() => {
          if (this.handsFreeMode) {
            this.start();
          }
        }, 300);
      } else {
        this.onStateChange('idle');
      }
    };

    try {
      r.start();
    } catch {
      this.isRunning = false;
      this.onStateChange('idle');
    }
  }

  stop(): void {
    this.handsFreeMode = false;
    if (this.restartTimeout !== null) {
      clearTimeout(this.restartTimeout);
      this.restartTimeout = null;
    }
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // Already stopped
      }
      this.recognition = null;
    }
    this.isRunning = false;
    this.onStateChange('idle');
  }

  get running(): boolean {
    return this.isRunning;
  }
}

/** Singleton engine instance shared across the app. */
export const voiceEngine = new VoiceCommandEngine();
