/**
 * voiceCommands.ts
 * Flagship Offline Natural Language & Hinglish Voice Command Engine for Raag Player.
 * Features:
 * - Phonetic Wake-Word Matching: "Hey Raag", "Hi Raag", "Ok Raag", "Suno Raag", "Hey Rock", "Hey Rag"
 * - Instant single-breath execution: "Hey Raag play O Sanam" -> plays immediately
 * - Conversational Voice Prompt: TTS "Kya sunna chahte ho?" with speech recognition ducking
 * - Token overlap + Levenshtein fuzzy offline song matcher (threshold >= 0.55)
 * - Comprehensive natural English & Hinglish command dictionary
 */

import { Capacitor, PluginListenerHandle } from '@capacitor/core';
import { SpeechRecognition as NativeSpeechRecognition } from '@capacitor-community/speech-recognition';
import { Track } from '../types';

// ─── Types ───────────────────────────────────────────────────────────────────

export type VoiceCommandType =
  | 'next'
  | 'prev'
  | 'pause'
  | 'play'
  | 'volumeUp'
  | 'volumeDown'
  | 'volumeFull'
  | 'volumeMute'
  | 'shuffle'
  | 'repeat'
  | 'like'
  | 'playTrack';

export interface VoiceCommand {
  type: VoiceCommandType;
  track?: Track; // set when type === 'playTrack'
  rawText: string;
}

export type VoiceState = 'idle' | 'listening' | 'speaking' | 'processing' | 'error';

type TranscriptCallback = (transcript: string, isFinal: boolean) => void;
type CommandCallback = (cmd: VoiceCommand) => void;
type ErrorCallback = (err: string) => void;
type StateChangeCallback = (state: VoiceState) => void;
type WakeWordCallback = (fullPhrase: string, queryAfterWake?: string) => void;

// ─── Wake-Word Patterns & Phonetic Variants ───────────────────────────────────

export const WAKE_PATTERNS = [
  'hey raag',
  'hi raag',
  'ok raag',
  'hello raag',
  'suno raag',
  'hey rock',
  'hey rag',
  'hey rug',
  'he raag',
  'hay raag',
  'hey rad',
  'hey ran',
];

// ─── Filler words to strip before parsing ─────────────────────────────────────

const FILLER_WORDS = [
  'please',
  'can you',
  'could you',
  'yaar',
  'bhai',
  'zara',
  'ek',
  'kripya',
  'thoda',
  'sirf',
  'just',
  'for me',
  'to',
  'the',
];

// ─── Levenshtein & Fuzzy Match Scoring ────────────────────────────────────────

/** Levenshtein distance calculation */
export function levenshteinDistance(a: string, b: string): number {
  const la = Math.min(a.length, 40);
  const lb = Math.min(b.length, 40);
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

/** Normalized similarity score between 0.0 and 1.0 */
export function stringSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  const s1 = a.toLowerCase().trim();
  const s2 = b.toLowerCase().trim();
  if (s1 === s2) return 1.0;

  const maxLen = Math.max(s1.length, s2.length);
  if (maxLen === 0) return 1.0;

  const dist = levenshteinDistance(s1, s2);
  return 1 - dist / maxLen;
}

/** Tokenize and clean text into normalized words */
function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\w\s]/gi, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0 && !FILLER_WORDS.includes(w));
}

/**
 * Token Overlap + Fuzzy Levenshtein offline song & artist matcher.
 * Tests Title, Artist, Album, and Filename.
 * Meets the requirement threshold >= 0.55.
 */
export function fuzzyMatchTrack(query: string, tracks: Track[]): Track | null {
  const qClean = query.toLowerCase().trim();
  if (!qClean || tracks.length === 0) return null;

  const qTokens = tokenize(qClean);
  if (qTokens.length === 0) return null;

  let bestTrack: Track | null = null;
  let bestScore = 0;

  for (const track of tracks) {
    const title = (track.title || '').toLowerCase().trim();
    const artist = (track.artist || '').toLowerCase().trim();
    const album = (track.album || '').toLowerCase().trim();

    // 1. Direct exact or substring match wins immediately
    if (
      title === qClean ||
      artist === qClean ||
      title.includes(qClean) ||
      artist.includes(qClean)
    ) {
      return track;
    }

    // 2. Token overlap score
    const targetTokens = tokenize(`${title} ${artist} ${album}`);
    let matchedTokenCount = 0;

    for (const qt of qTokens) {
      const match = targetTokens.some((tt) => {
        if (tt === qt || tt.includes(qt) || qt.includes(tt)) return true;
        return stringSimilarity(qt, tt) >= 0.75;
      });
      if (match) matchedTokenCount++;
    }

    const tokenScore = matchedTokenCount / qTokens.length;

    // 3. String Levenshtein Similarity with Title and Artist
    const titleSim = stringSimilarity(qClean, title);
    const artistSim = stringSimilarity(qClean, artist);
    const maxSim = Math.max(titleSim, artistSim);

    // Blended score (weighted toward token overlap + max Levenshtein similarity)
    const combinedScore = tokenScore * 0.65 + maxSim * 0.35;

    if (combinedScore > bestScore) {
      bestScore = combinedScore;
      bestTrack = track;
    }
  }

  // Threshold >= 0.55
  return bestScore >= 0.55 ? bestTrack : null;
}

// ─── Command Parsing with Hinglish & Natural Language ─────────────────────────

export function cleanSpokenText(text: string): string {
  let cleaned = text.toLowerCase().trim();

  // Strip known wake prefixes
  for (const wp of WAKE_PATTERNS) {
    if (cleaned.startsWith(wp)) {
      cleaned = cleaned.slice(wp.length).trim();
      break;
    }
  }

  // Strip filler words at edges
  cleaned = cleaned.replace(/^[,.?!]+|[,.?!]+$/g, '').trim();
  return cleaned;
}

export function parseCommand(rawText: string, tracks: Track[]): VoiceCommand | null {
  const text = cleanSpokenText(rawText);
  if (!text) return null;

  // 1. Next Track
  const NEXT_MATCHES = [
    'next',
    'next song',
    'another song',
    'change song',
    'change the song',
    'skip',
    'skip song',
    'next track',
    'agla',
    'agla gaana',
    'gaana badlo',
    'next karo',
    'aage badhao',
    'forward',
  ];
  if (NEXT_MATCHES.some((kw) => text === kw || text.startsWith(kw + ' '))) {
    return { type: 'next', rawText };
  }

  // 2. Previous Track
  const PREV_MATCHES = [
    'previous',
    'previous song',
    'prev',
    'back',
    'go back',
    'last song',
    'pichhla',
    'pichhla gaana',
    'peeche karo',
    'wapas lagao',
    'prev song',
    'previous track',
  ];
  if (PREV_MATCHES.some((kw) => text === kw || text.startsWith(kw + ' '))) {
    return { type: 'prev', rawText };
  }

  // 3. Pause / Stop
  const PAUSE_MATCHES = [
    'pause',
    'pause music',
    'pause song',
    'stop',
    'stop music',
    'band karo',
    'gaana roko',
    'roko',
    'ruko',
    'chup',
  ];
  if (PAUSE_MATCHES.some((kw) => text === kw || text.startsWith(kw + ' '))) {
    return { type: 'pause', rawText };
  }

  // 4. Play / Resume
  const RESUME_MATCHES = [
    'resume',
    'continue',
    'start',
    'chalao',
    'gaana bajao',
    'shuru karo',
    'play music',
    'resume music',
  ];
  if (RESUME_MATCHES.some((kw) => text === kw || text.startsWith(kw + ' '))) {
    return { type: 'play', rawText };
  }

  // 5. Volume Mute & Full
  if (text === 'mute' || text === 'aawaz band' || text === 'shant') {
    return { type: 'volumeMute', rawText };
  }
  if (
    text === 'full volume' ||
    text === 'maximum volume' ||
    text === 'poori aawaz' ||
    text === 'full aawaz'
  ) {
    return { type: 'volumeFull', rawText };
  }

  // 6. Volume Up
  const VOL_UP_MATCHES = [
    'volume up',
    'increase volume',
    'louder',
    'aawaz badhao',
    'tez karo',
    'turn up',
    'aawaz tez',
  ];
  if (VOL_UP_MATCHES.some((kw) => text === kw || text.startsWith(kw + ' '))) {
    return { type: 'volumeUp', rawText };
  }

  // 7. Volume Down
  const VOL_DOWN_MATCHES = [
    'volume down',
    'decrease volume',
    'quieter',
    'lower volume',
    'aawaz kam karo',
    'dheere karo',
    'turn down',
    'aawaz kam',
  ];
  if (VOL_DOWN_MATCHES.some((kw) => text === kw || text.startsWith(kw + ' '))) {
    return { type: 'volumeDown', rawText };
  }

  // 8. Shuffle / Repeat / Like
  if (text.includes('shuffle') || text.includes('random')) {
    return { type: 'shuffle', rawText };
  }
  if (text.includes('repeat') || text.includes('loop')) {
    return { type: 'repeat', rawText };
  }
  if (
    text.includes('like') ||
    text.includes('favorite') ||
    text.includes('pasand')
  ) {
    return { type: 'like', rawText };
  }

  // 9. Play [Query] or [Query] lagao / bajao / sunao
  // Pattern: "play <query>", "lagao <query>", "gana lagao <query>"
  const playPrefixes = [
    'play song ',
    'play track ',
    'play ',
    'chalao ',
    'gana lagao ',
    'gaana lagao ',
    'song lagao ',
    'put on ',
    'listen to ',
  ];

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

  // Pattern suffix: "<query> lagao", "<query> bajao", "<query> sunao"
  const suffixMatches = [' lagao', ' bajao', ' sunao', ' chalao'];
  for (const suffix of suffixMatches) {
    if (text.endsWith(suffix)) {
      const query = text.slice(0, -suffix.length).trim();
      if (query) {
        const track = fuzzyMatchTrack(query, tracks);
        if (track) {
          return { type: 'playTrack', track, rawText };
        }
      }
    }
  }

  // 10. Fallback: If text itself fuzzy-matches a track above >= 0.55
  if (text.length > 2 && text !== 'play') {
    const track = fuzzyMatchTrack(text, tracks);
    if (track) {
      return { type: 'playTrack', track, rawText };
    }
  }

  // Generic single word "play" -> resume
  if (text === 'play') {
    return { type: 'play', rawText };
  }

  return null;
}

// ─── Conversational Speech Synthesis Prompt (TTS) ─────────────────────────────

export function speakPrompt(
  text: string,
  onStart?: () => void,
  onEnd?: () => void
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    if (onEnd) onEnd();
    return;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'hi-IN';
    utterance.rate = 1.0;
    utterance.pitch = 1.05;

    const voices = window.speechSynthesis.getVoices();
    const preferredVoice = voices.find(
      (v) =>
        (v.lang.startsWith('hi') || v.lang.startsWith('en-IN')) &&
        (v.name.includes('Google') || v.name.includes('Natural') || v.name.includes('India'))
    );
    if (preferredVoice) {
      utterance.voice = preferredVoice;
    }

    if (onStart) utterance.onstart = onStart;
    utterance.onend = () => {
      if (onEnd) onEnd();
    };
    utterance.onerror = () => {
      if (onEnd) onEnd();
    };

    window.speechSynthesis.speak(utterance);
  } catch {
    if (onEnd) onEnd();
  }
}

// ─── VoiceCommandEngine ───────────────────────────────────────────────────────

export class VoiceCommandEngine {
  private recognition: SpeechRecognition | null = null;
  private nativeHandles: PluginListenerHandle[] = [];
  private latestNativeTranscript = '';
  private finalizeTimer: ReturnType<typeof setTimeout> | null = null;
  private isStartingNative = false;
  private onTranscript: TranscriptCallback = () => {};
  private onCommand: CommandCallback = () => {};
  private onError: ErrorCallback = () => {};
  private onStateChange: StateChangeCallback = () => {};
  private onWakeWord: WakeWordCallback = () => {};
  private tracks: Track[] = [];
  private handsFreeMode = false;
  private isRunning = false;
  private isTemporarilyPaused = false;
  private restartTimeout: ReturnType<typeof setTimeout> | null = null;
  private currentLang: string = 'en-IN';

  static isNative(): boolean {
    return Capacitor.isNativePlatform();
  }

  private static hasNativeSpeechPlugin(): boolean {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('SpeechRecognition');
  }

  private static isWebSpeechSupported(): boolean {
    return typeof window !== 'undefined' && !!(
      (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
    );
  }

  static isSupported(): boolean {
    if (VoiceCommandEngine.hasNativeSpeechPlugin()) {
      return true;
    }
    return VoiceCommandEngine.isWebSpeechSupported();
  }

  async requestPermission(): Promise<'granted' | 'denied' | 'unsupported'> {
    if (VoiceCommandEngine.hasNativeSpeechPlugin()) {
      try {
        const { available } = await NativeSpeechRecognition.available();
        if (!available) {
          return VoiceCommandEngine.isWebSpeechSupported() ? 'granted' : 'unsupported';
        }

        let perm = await NativeSpeechRecognition.checkPermissions();
        if (perm.speechRecognition !== 'granted') {
          perm = await NativeSpeechRecognition.requestPermissions();
        }
        return perm.speechRecognition === 'granted' ? 'granted' : 'denied';
      } catch {
        // Fallback if native plugin fails or isn't implemented in older APK
        return VoiceCommandEngine.isWebSpeechSupported() ? 'granted' : 'denied';
      }
    }
    return VoiceCommandEngine.isWebSpeechSupported() ? 'granted' : 'unsupported';
  }

  setup(
    onTranscript: TranscriptCallback,
    onCommand: CommandCallback,
    onError: ErrorCallback,
    onStateChange: StateChangeCallback,
    onWakeWord: WakeWordCallback
  ): void {
    this.onTranscript = onTranscript;
    this.onCommand = onCommand;
    this.onError = onError;
    this.onStateChange = onStateChange;
    this.onWakeWord = onWakeWord;
  }

  setTracks(tracks: Track[]): void {
    this.tracks = tracks;
  }

  setHandsFreeMode(enabled: boolean): void {
    this.handsFreeMode = enabled;
  }

  private async clearNativeListeners(): Promise<void> {
    for (const handle of this.nativeHandles) {
      try {
        await handle.remove();
      } catch {
        // ignore
      }
    }
    this.nativeHandles = [];
  }

  private async beginNativeUtterance(): Promise<void> {
    if (!this.isRunning || this.isTemporarilyPaused) return;
    this.latestNativeTranscript = '';

    try {
      await NativeSpeechRecognition.start({
        language: this.currentLang,
        maxResults: 3,
        partialResults: true,
        popup: false,
      });
    } catch (err) {
      const msg = String((err as Error)?.message || err || '').toLowerCase();
      if (msg.includes('permission') || msg.includes('insufficient')) {
        this.isRunning = false;
        this.onError('Microphone permission denied');
        this.onStateChange('error');
        return;
      }
      if ((msg.includes('language') || msg.includes('not supported')) && this.currentLang !== 'en-US') {
        this.currentLang = 'en-US';
      }
      if (this.isRunning && !this.isTemporarilyPaused) {
        if (this.restartTimeout !== null) clearTimeout(this.restartTimeout);
        this.restartTimeout = setTimeout(() => {
          if (this.isRunning && !this.isTemporarilyPaused) {
            void this.beginNativeUtterance();
          }
        }, 450);
      }
    }
  }

  private async startNative(): Promise<void> {
    if (this.isRunning || this.isStartingNative) return;
    this.isStartingNative = true;

    const perm = await this.requestPermission();
    if (perm === 'unsupported') {
      this.isStartingNative = false;
      this.onError('Speech recognition is not available on this device.');
      this.onStateChange('error');
      return;
    }
    if (perm === 'denied') {
      this.isStartingNative = false;
      this.onError('Microphone permission denied');
      this.onStateChange('error');
      return;
    }

    await this.clearNativeListeners();

    this.isRunning = true;
    this.isStartingNative = false;
    this.onStateChange('listening');

    try {
      const partialHandle = await NativeSpeechRecognition.addListener(
        'partialResults',
        (data: { matches: string[] }) => {
          if (this.isTemporarilyPaused) return;
          const text = (data.matches?.[0] || '').trim();
          if (!text) return;

          this.latestNativeTranscript = text;
          this.onTranscript(text, false);
          this.onStateChange('listening');

          const activeLower = text.toLowerCase();
          for (const pattern of WAKE_PATTERNS) {
            if (activeLower.includes(pattern)) {
              const afterWake = activeLower.split(pattern)[1]?.trim() || '';
              this.onWakeWord(activeLower, afterWake);
              break;
            }
          }
        }
      );

      const stateHandle = await NativeSpeechRecognition.addListener(
        'listeningState',
        (data: { status: 'started' | 'stopped' }) => {
          if (data.status === 'started') {
            if (!this.isTemporarilyPaused) {
              this.onStateChange('listening');
            }
            return;
          }

          if (data.status === 'stopped') {
            if (this.finalizeTimer !== null) clearTimeout(this.finalizeTimer);
            this.finalizeTimer = setTimeout(() => {
              if (!this.isTemporarilyPaused && this.latestNativeTranscript) {
                const finalText = this.latestNativeTranscript;
                this.latestNativeTranscript = '';
                this.onTranscript(finalText, true);
                this.onStateChange('processing');

                const cmd = parseCommand(finalText, this.tracks);
                if (cmd) {
                  this.onCommand(cmd);
                }

                setTimeout(() => {
                  if (this.isRunning && !this.isTemporarilyPaused) {
                    this.onStateChange('listening');
                  }
                }, 900);
              }

              if (this.isRunning && !this.isTemporarilyPaused) {
                if (this.restartTimeout !== null) clearTimeout(this.restartTimeout);
                this.restartTimeout = setTimeout(() => {
                  if (this.isRunning && !this.isTemporarilyPaused) {
                    void this.beginNativeUtterance();
                  }
                }, 250);
              }
            }, 150);
          }
        }
      );

      this.nativeHandles = [partialHandle, stateHandle];
    } catch {
      // ignore listener setup errors
    }

    await this.beginNativeUtterance();
  }

  pauseListeningForSpeech(): void {
    this.isTemporarilyPaused = true;
    if (VoiceCommandEngine.hasNativeSpeechPlugin()) {
      NativeSpeechRecognition.stop().catch(() => {});
      return;
    }
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        // ignore
      }
    }
  }

  resumeListeningAfterSpeech(): void {
    this.isTemporarilyPaused = false;
    if (this.isRunning) {
      if (VoiceCommandEngine.hasNativeSpeechPlugin()) {
        void this.beginNativeUtterance();
      } else {
        this.restart();
      }
    }
  }

  start(): void {
    if (VoiceCommandEngine.hasNativeSpeechPlugin()) {
      void this.startNative();
      return;
    }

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
      if (this.isTemporarilyPaused) return;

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

      const activeText = (finalTranscript || interimTranscript).toLowerCase().trim();

      // Check for wake word in hands-free background mode
      for (const pattern of WAKE_PATTERNS) {
        if (activeText.includes(pattern)) {
          const afterWake = activeText.split(pattern)[1]?.trim() || '';
          this.onWakeWord(activeText, afterWake);
          break;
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
          if (this.isRunning && !this.isTemporarilyPaused) {
            this.onStateChange('listening');
          }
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
    };

    r.onend = () => {
      this.isRunning = false;
      if (this.isTemporarilyPaused) return;

      if (this.handsFreeMode) {
        this.restartTimeout = setTimeout(() => {
          if (this.handsFreeMode && !this.isRunning) {
            this.start();
          }
        }, 350);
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

  restart(): void {
    this.stop();
    setTimeout(() => this.start(), 150);
  }

  stop(): void {
    if (this.restartTimeout !== null) {
      clearTimeout(this.restartTimeout);
      this.restartTimeout = null;
    }
    if (this.finalizeTimer !== null) {
      clearTimeout(this.finalizeTimer);
      this.finalizeTimer = null;
    }
    this.isRunning = false;
    this.isStartingNative = false;
    this.isTemporarilyPaused = false;
    this.latestNativeTranscript = '';

    if (VoiceCommandEngine.hasNativeSpeechPlugin()) {
      NativeSpeechRecognition.stop().catch(() => {});
      void this.clearNativeListeners();
      this.onStateChange('idle');
      return;
    }

    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // already stopped
      }
      this.recognition = null;
    }
    this.onStateChange('idle');
  }

  get running(): boolean {
    return this.isRunning;
  }
}

export const voiceEngine = new VoiceCommandEngine();
