export type LanguageCode = 'en' | 'hi' | 'ta' | 'gu' | 'mr' | 'pa' | 'bn';

export type TabType = 'songs' | 'playlists' | 'folders' | 'artists' | 'albums' | 'favorites';

export type RepeatMode = 'off' | 'all' | 'one';

export type ThemeMode = 'amoled' | 'light' | 'system' | 'pure-black' | 'dark' | 'dynamic';

export type ListDensity = 'compact' | 'cozy' | 'grid';

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number; // in seconds
  url?: string; // object URL or data URL
  filePath?: string; // native Android file path for fast MediaMetadataRetriever art
  contentUri?: string; // native Android MediaStore content:// URI
  coverArt?: string; // base64 or blob URL
  originalCoverArt?: string; // preserved original embedded art before custom edits
  rawAlbumArtUri?: string; // native content:// albumart URI
  dominantColor?: string; // rgb(r, g, b)
  folder?: string;
  format?: string;
  size?: number;
  dateAdded: number;
  isFavorite: boolean;
  playCount: number;
  lyrics?: string; // plain or LRC
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
  color?: string;
}

export type VisualizerStyle = 'harmony' | 'bounce' | 'pulse' | 'bars';

export interface EqualizerPreset {
  name: string;
  gains: number[]; // 10 bands in dB: 31, 63, 125, 250, 500, 1K, 2K, 4K, 8K, 16K Hz
}

export interface SoundStudioPreset {
  id: 'normal' | 'slowed_reverb' | 'spatial_8d' | 'lofi_bass';
  name: string;
}

export interface SoundStudioState {
  preset: 'normal' | 'slowed_reverb' | 'spatial_8d' | 'lofi_bass';
  reverbMix: number; // 0 to 1
  speed: number; // 0.70 to 1.30
  spatialSpeed: number; // seconds per cycle (e.g. 4 to 16, default 8)
  lofiGrooveVolume?: number; // 0 to 1 (default 0.65)
  ambience: {
    rain: { enabled: boolean; volume: number };
    thunder: { enabled: boolean; volume: number };
    vinyl: { enabled: boolean; volume: number };
    fireplace: { enabled: boolean; volume: number };
  };
  autoPauseAmbienceWithMusic: boolean;
}

export interface UserSettings {
  language: LanguageCode;
  hasCompletedOnboarding: boolean;
  hasGrantedPermission: boolean;
  theme: ThemeMode;
  accentColor: string;
  listDensity: ListDensity;
  wallpaperImage?: string;
  wallpaperBlur: number; // 0 to 24 px
  wallpaperDim: number; // 30 to 85 %
  playtimeSeconds: number;
  sleepTimerMinutes: number | null;
  sleepTimerTarget: number | null;
  sleepTimerEndOfTrack?: boolean;
  playbackSpeed: number;
  preservesPitch: boolean; // false for slowed+reverb aesthetic
  gapless: boolean;
  crossfade: number; // 0 to 12 seconds
  equalizerEnabled: boolean;
  equalizerGains: number[];
  equalizerPreset: string;
  visualizerEnabled: boolean;
  visualizerStyle: VisualizerStyle;
  autoOledBatterySaver?: boolean;
  autoPauseOnDisconnect?: boolean;
  autoResumeOnConnect?: boolean;
  bluetoothEqPreset?: string;
  hiddenTrackIds: string[];
  recentlyDeleted: { track: Track; deletedAt: number }[];
  handsFreeVoice?: boolean;
  mediaNotificationEnabled?: boolean;
  microphoneEnabled?: boolean;
  soundStudio?: SoundStudioState;
}

export interface LyricLine {
  time: number; // seconds
  text: string;
}

export interface SongDailyStats {
  durationSeconds: number;
  playCount: number;
}

export interface SongListeningRecord {
  trackId: string;
  title: string;
  artist: string;
  coverArt?: string;
  durationSeconds: number;
  playCount: number;
  daily: Record<string, SongDailyStats>;
  lastPlayedAt?: number;
}

export interface ListeningStatsStore {
  version: 1;
  migratedLegacySeconds: number;
  totalSeconds: number;
  songs: Record<string, SongListeningRecord>;
  dailyTotals: Record<string, SongDailyStats>;
}
