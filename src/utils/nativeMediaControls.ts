import { Capacitor, registerPlugin, PluginListenerHandle } from '@capacitor/core';
import { Track } from '../types';

export interface MediaActionEvent {
  action: 'play' | 'pause' | 'next' | 'prev' | 'seek' | 'stop';
  position?: number;
}

export interface WidgetLaunchPayload {
  openNowPlaying: boolean;
  action: '' | 'play' | 'next' | 'prev';
}

export interface AudioRouteChangeEvent {
  connected: boolean;
  routeType: 'bluetooth' | 'wired';
  deviceName?: string;
}

export interface MediaControlsPluginInterface {
  updateMetadata(options: {
    title: string;
    artist: string;
    album: string;
    duration: number;
    artwork: string;
    filePath: string;
  }): Promise<void>;
  updatePlaybackState(options: {
    isPlaying: boolean;
    position: number;
    duration: number;
    playbackRate: number;
  }): Promise<void>;
  stopService(): Promise<void>;
  consumePendingLaunchAction(): Promise<WidgetLaunchPayload>;
  setAudioBehaviorPreferences(options: { autoPauseOnDisconnect: boolean }): Promise<void>;
  addListener(
    eventName: 'mediaAction',
    listenerFunc: (event: MediaActionEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'audioRouteChange',
    listenerFunc: (event: AudioRouteChangeEvent) => void
  ): Promise<PluginListenerHandle>;
}

const MediaControls = registerPlugin<MediaControlsPluginInterface>('MediaControls', {
  web: {
    updateMetadata: async () => {},
    updatePlaybackState: async () => {},
    stopService: async () => {},
    consumePendingLaunchAction: async () => ({ openNowPlaying: false, action: '' }),
    setAudioBehaviorPreferences: async () => {},
    addListener: async () => ({ remove: async () => {} }),
  },
});

const isMediaPluginReady = (): boolean => {
  return (
    Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === 'android' &&
    Capacitor.isPluginAvailable('MediaControls')
  );
};

export async function consumePendingWidgetLaunch(): Promise<WidgetLaunchPayload> {
  if (!isMediaPluginReady()) {
    return { openNowPlaying: false, action: '' };
  }
  try {
    const res = await MediaControls.consumePendingLaunchAction();
    return {
      openNowPlaying: Boolean(res?.openNowPlaying),
      action: (res?.action as WidgetLaunchPayload['action']) || '',
    };
  } catch {
    return { openNowPlaying: false, action: '' };
  }
}

let nativeNotificationEnabled = true;

export function setNativeNotificationEnabled(enabled: boolean): void {
  nativeNotificationEnabled = enabled;
  if (!enabled) {
    void stopNativeMediaService();
  }
}

export async function updateNativeMediaMetadata(track: Track, resolvedDuration?: number): Promise<void> {
  if (!isMediaPluginReady() || !nativeNotificationEnabled) return;

  try {
    const dur = resolvedDuration && isFinite(resolvedDuration) && resolvedDuration > 0
      ? resolvedDuration
      : track.duration || 0;

    // Prefer custom/edited coverArt data URI first when set, else native content:// URI
    let artSource = track.coverArt || track.rawAlbumArtUri || '';
    if (artSource.startsWith('blob:')) {
      artSource = track.rawAlbumArtUri || '';
    }

    await MediaControls.updateMetadata({
      title: track.title || 'Raag Player',
      artist: track.artist || 'Unknown Artist',
      album: track.album || 'Raag Player',
      duration: dur,
      artwork: artSource,
      filePath: track.filePath || '',
    });
  } catch (err) {
    console.warn('[MediaControls] updateMetadata error:', err);
  }
}

export async function updateNativePlaybackState(
  isPlaying: boolean,
  position: number,
  duration: number,
  playbackRate = 1
): Promise<void> {
  if (!isMediaPluginReady() || !nativeNotificationEnabled) return;

  try {
    await MediaControls.updatePlaybackState({
      isPlaying,
      position: isFinite(position) && position >= 0 ? position : 0,
      duration: isFinite(duration) && duration >= 0 ? duration : 0,
      playbackRate: playbackRate > 0 ? playbackRate : 1,
    });
  } catch (err) {
    console.warn('[MediaControls] updatePlaybackState error:', err);
  }
}

export async function stopNativeMediaService(): Promise<void> {
  if (!isMediaPluginReady()) return;

  try {
    await MediaControls.stopService();
  } catch {
    // ignore
  }
}

export async function subscribeNativeMediaActions(
  onAction: (event: MediaActionEvent) => void
): Promise<() => void> {
  if (!isMediaPluginReady()) {
    return () => {};
  }

  try {
    const handle = await MediaControls.addListener('mediaAction', onAction);
    return () => {
      handle.remove().catch(() => {});
    };
  } catch {
    return () => {};
  }
}

export async function syncNativeAudioBehaviorPrefs(
  autoPauseOnDisconnect: boolean
): Promise<void> {
  if (!isMediaPluginReady()) return;
  try {
    await MediaControls.setAudioBehaviorPreferences({ autoPauseOnDisconnect });
  } catch {
    // Ignore on legacy native hosts
  }
}

export async function subscribeNativeAudioRouteChanges(
  onRouteChange: (event: AudioRouteChangeEvent) => void
): Promise<() => void> {
  if (!isMediaPluginReady()) {
    return () => {};
  }

  try {
    const handle = await MediaControls.addListener('audioRouteChange', onRouteChange);
    return () => {
      handle.remove().catch(() => {});
    };
  } catch {
    return () => {};
  }
}
