import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  LanguageCode,
  Track,
  Playlist,
  UserSettings,
  TabType,
  RepeatMode,
  ListeningStatsStore,
  VisualizerStyle,
  SoundStudioState,
} from './types';
import { ambienceEngine, DEFAULT_AMBIENCE_MIXER_STATE } from './utils/ambienceEngine';
import {
  loadListeningStats,
  syncLegacyPlaytime,
  recordTrackPlayStart,
  recordListeningSecond,
} from './utils/playtimeStats';
import {
  DEFAULT_ACCENT_COLOR,
  applyAppearanceCssVariables,
  computeAppearanceTokens,
  loadPersistedDensity,
  loadPersistedWallpaper,
  normalizeThemeMode,
  savePersistedDensity,
  savePersistedWallpaper,
} from './utils/appearanceTheme';
import {
  AudioRouteChangeEvent,
  consumePendingWidgetLaunch,
  subscribeNativeAudioRouteChanges,
  subscribeNativeMediaActions,
  syncNativeAudioBehaviorPrefs,
  setNativeNotificationEnabled,
  updateNativeMediaMetadata,
  updateNativePlaybackState,
} from './utils/nativeMediaControls';
import { voiceEngine } from './utils/voiceCommands';
import { TRANSLATIONS } from './utils/translations';
import {
  dbGetAllTracks,
  dbSaveMultipleTracks,
  dbSaveTrack,
  dbGetAudioBlob,
  dbToggleFavorite,
  dbGetSettings,
  dbSaveSettings,
  dbGetPlaylists,
  dbSavePlaylists,
  dbClearStorage,
  dbDeleteTrack,
} from './utils/db';
import { parseAudioFile } from './utils/id3Parser';
import { extractDominantColor } from './utils/colorExtractor';
import { audioEngine, EQUALIZER_PRESETS, normalizeEqGains } from './utils/audioEngine';
import { VoiceCommand, voiceEngine } from './utils/voiceCommands';
import { getDemoTracks } from './data/demoTracks';
import { isNativeAndroid, getAllDeviceAudio, requestAndroidNotificationPermission } from './utils/nativeAudioBridge';

import { OnboardingScreen } from './components/OnboardingScreen';
import { TopAppBar } from './components/TopAppBar';
import { FilterPills } from './components/FilterPills';
import { TrackItem } from './components/TrackItem';
import { MiniPlayer } from './components/MiniPlayer';
import { NowPlayingSheet } from './components/NowPlayingSheet';
import { SettingsScreen } from './components/SettingsScreen';
import { GroupedListView } from './components/GroupedListView';
import { TrackInfoModal } from './components/TrackInfoModal';
import { EditTrackSheet } from './components/EditTrackSheet';
import { RingtoneStudioSheet } from './components/RingtoneStudioSheet';
import { UpdateModal } from './components/UpdateModal';
import { SplashScreen } from './components/SplashScreen';
import { VoiceListeningSheet } from './components/VoiceListeningSheet';
import {
  notifyAppReady,
  getActiveBundleVersion,
  checkRemoteUpdate,
  getMockUpdate,
  UpdateCheckResult,
  OTA_BUNDLE_URL,
} from './utils/otaUpdater';
import { ArrowLeft, Plus, Music, BatteryLow } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
}

interface NavigatorWithBattery extends Navigator {
  getBattery?: () => Promise<BatteryManagerLike>;
}

const DEFAULT_SETTINGS: UserSettings = {
  language: 'en',
  hasCompletedOnboarding: false,
  hasGrantedPermission: false,
  theme: 'amoled',
  accentColor: DEFAULT_ACCENT_COLOR,
  listDensity: loadPersistedDensity(),
  wallpaperImage: loadPersistedWallpaper(),
  wallpaperBlur: 8,
  wallpaperDim: 60,
  playtimeSeconds: 0,
  sleepTimerMinutes: null,
  sleepTimerTarget: null,
  sleepTimerEndOfTrack: false,
  playbackSpeed: 1.0,
  preservesPitch: true,
  gapless: true,
  crossfade: 0,
  equalizerEnabled: false,
  equalizerGains: [...EQUALIZER_PRESETS.normal.gains],
  equalizerPreset: 'normal',
  visualizerEnabled: false,
  visualizerStyle: 'bars',
  autoOledBatterySaver: true,
  autoPauseOnDisconnect: true,
  autoResumeOnConnect: false,
  bluetoothEqPreset: 'keep',
  hiddenTrackIds: [],
  recentlyDeleted: [],
  handsFreeVoice: false,
  mediaNotificationEnabled: true,
  microphoneEnabled: true,
  soundStudio: {
    preset: 'normal',
    reverbMix: 0,
    speed: 1.0,
    spatialSpeed: 8,
    lofiGrooveVolume: 0.65,
    ambience: DEFAULT_AMBIENCE_MIXER_STATE,
    autoPauseAmbienceWithMusic: true,
  },
};

export const App: React.FC = () => {
  // App Settings
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const settingsRef = useRef<UserSettings>(settings);
  settingsRef.current = settings;
  const updateSettingsRef = useRef<(newPartial: Partial<UserSettings>) => void>(() => {});
  const showToastRef = useRef<(msg: string, type?: 'info' | 'success' | 'error', durationMs?: number) => void>(() => {});
  const [batteryState, setBatteryState] = useState<{
    supported: boolean;
    level: number;
    charging: boolean;
  }>({ supported: false, level: 1, charging: true });
  const isOledSaverActive =
    (settings.autoOledBatterySaver ?? true) &&
    batteryState.supported &&
    batteryState.level < 0.2 &&
    !batteryState.charging;
  const [isLoaded, setIsLoaded] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  const [hasDoneOnboarding, setHasDoneOnboarding] = useState<boolean>(() => {
    try {
      return localStorage.getItem('raag_onboarding_done') === 'true';
    } catch {
      return false;
    }
  });

  // PWA Install Prompt
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  // Library State
  const [tracks, setTracks] = useState<Track[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [activeTab, setActiveTab] = useState<TabType>('songs');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<'title' | 'artist' | 'duration' | 'date'>('date');

  // Playback State
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const currentTrackRef = useRef<Track | null>(null);
  const [listeningStats, setListeningStats] = useState<ListeningStatsStore>(() => loadListeningStats());
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('all');
  const [isShuffle, setIsShuffle] = useState(false);
  const [queue, setQueue] = useState<Track[]>([]);
  const [dynamicGradient, setDynamicGradient] = useState<string>('');
  const [sleepRemainingSeconds, setSleepRemainingSeconds] = useState<number | null>(null);
  const sleepEndOfTrackRef = useRef(false);
  const playbackSpeedRef = useRef(1.0);

  // UI Navigation
  const [isNowPlayingOpen, setIsNowPlayingOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const preVoiceVolumeRef = useRef<number>(1.0);
  const [selectedGroup, setSelectedGroup] = useState<{ name: string; tracks: Track[] } | null>(null);
  const [infoModalTrack, setInfoModalTrack] = useState<Track | null>(null);
  const [editingTrack, setEditingTrack] = useState<Track | null>(null);
  const [ringtoneTrack, setRingtoneTrack] = useState<Track | null>(null);
  const isCrossfadingRef = useRef(false);
  const widgetHandlersRef = useRef<{
    applyLaunch: (payload: { openNowPlaying?: boolean; action?: string }) => void;
  }>({ applyLaunch: () => {} });

  // OTA Live Updates State
  const [activeVersion, setActiveVersion] = useState<string>('1.0.0');
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);
  const [isCheckingUpdates, setIsCheckingUpdates] = useState(false);
  const [updateToast, setUpdateToast] = useState<string | null>(null);
  const [updateStatusType, setUpdateStatusType] = useState<'info' | 'success' | 'error'>('info');

  // Notify Capacitor that app is healthy and check for OTA updates
  useEffect(() => {
    notifyAppReady();

    getActiveBundleVersion().then((ver) => {
      setActiveVersion(ver);
      const justUpdated = localStorage.getItem('raag_just_updated_version');
      if (justUpdated) {
        setUpdateToast(`Updated to v${justUpdated}!`);
        setUpdateStatusType('success');
        localStorage.removeItem('raag_just_updated_version');
        setTimeout(() => setUpdateToast(null), 4000);
      }
    });

    const checkTimer = setTimeout(() => {
      checkRemoteUpdate()
        .then((res) => {
          if (res.updateAvailable && res.remoteVersion) {
            setAvailableUpdate(res);
          }
        })
        .catch((e) => console.warn('[OTA] Initial check error:', e));
    }, 2500);

    return () => clearTimeout(checkTimer);
  }, []);

  const handleManualCheckUpdates = async () => {
    setIsCheckingUpdates(true);
    setUpdateToast('Checking server...');
    setUpdateStatusType('info');
    try {
      const res = await checkRemoteUpdate(true);
      setIsCheckingUpdates(false);
      if (res.updateAvailable && res.remoteVersion) {
        setUpdateToast(`Update Available (v${res.remoteVersion})`);
        setUpdateStatusType('success');
        setAvailableUpdate(res);
      } else {
        const msg = 'OTA Connected • Up to date';
        setUpdateToast(msg);
        setUpdateStatusType('success');
        setTimeout(() => setUpdateToast(null), 5000);
      }
    } catch (err: unknown) {
      setIsCheckingUpdates(false);
      const msg = (err as Error)?.message || 'Failed to connect to update server';
      setUpdateToast(`OTA Error: ${msg}`);
      setUpdateStatusType('error');
      setTimeout(() => setUpdateToast(null), 7000);
    }
  };

  const handleSimulateUpdate = () => {
    const mock = getMockUpdate();
    setAvailableUpdate(mock);
  };

  // Hidden file inputs for adding files later
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  // 1. Capture PWA beforeinstallprompt event
  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  const handleInstallApp = async () => {
    if (deferredInstallPrompt) {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredInstallPrompt(null);
      }
    } else {
      alert("To install Raag Player:\nTap your browser's menu (⋮) and choose 'Install app' or 'Add to Home screen'.");
    }
  };

  // 2. Load initial settings and stored tracks from IndexedDB
  useEffect(() => {
    async function initApp() {
      try {
        const savedSettings = await dbGetSettings();
        const syncedStats = syncLegacyPlaytime(savedSettings?.playtimeSeconds ?? 0);
        setListeningStats(syncedStats);

        let storedLang: LanguageCode | null = null;
        let isAccentCustomized = false;
        try {
          const rawLang = localStorage.getItem('raag_language');
          if (rawLang && rawLang in TRANSLATIONS) {
            storedLang = rawLang as LanguageCode;
          }
          isAccentCustomized = localStorage.getItem('raag_accent_customized') === 'true';
        } catch {
          // ignore
        }

        if (savedSettings) {
          const density = savedSettings.listDensity || loadPersistedDensity();
          savePersistedDensity(density);
          const wallpaper =
            'wallpaperImage' in savedSettings
              ? savedSettings.wallpaperImage
              : loadPersistedWallpaper();
          if (wallpaper) {
            savePersistedWallpaper(wallpaper);
          }

          const normalizedEqGains = normalizeEqGains(savedSettings.equalizerGains);
          const migratedPreset =
            savedSettings.equalizerPreset === 'flat'
              ? 'normal'
              : savedSettings.equalizerPreset || 'normal';
          const migratedEqEnabled =
            typeof savedSettings.equalizerEnabled === 'boolean'
              ? savedSettings.equalizerEnabled
              : normalizedEqGains.some((g) => Math.abs(g) > 0.01);
          const savedVisEnabled = savedSettings.visualizerEnabled ?? false;
          const validSleepTarget =
            savedSettings.sleepTimerTarget && savedSettings.sleepTimerTarget > Date.now()
              ? savedSettings.sleepTimerTarget
              : null;

          const resolvedAccent =
            isAccentCustomized ||
            (savedSettings.accentColor && savedSettings.accentColor.toUpperCase() !== '#06B6D4')
              ? savedSettings.accentColor || DEFAULT_ACCENT_COLOR
              : DEFAULT_ACCENT_COLOR;

          setSettings((prev) => ({
            ...prev,
            ...savedSettings,
            language: storedLang || savedSettings.language || prev.language,
            theme: normalizeThemeMode(savedSettings.theme),
            accentColor: resolvedAccent,
            listDensity: density,
            wallpaperImage: wallpaper,
            wallpaperBlur: savedSettings.wallpaperBlur ?? 8,
            wallpaperDim: savedSettings.wallpaperDim ?? 60,
            sleepTimerTarget: validSleepTarget,
            sleepTimerMinutes: validSleepTarget ? savedSettings.sleepTimerMinutes ?? null : null,
            sleepTimerEndOfTrack: false,
            equalizerEnabled: migratedEqEnabled,
            equalizerGains: normalizedEqGains,
            equalizerPreset: migratedPreset,
            visualizerEnabled: savedVisEnabled,
            visualizerStyle: savedSettings.visualizerStyle || 'bars',
            autoOledBatterySaver: savedSettings.autoOledBatterySaver ?? true,
            autoPauseOnDisconnect: savedSettings.autoPauseOnDisconnect ?? true,
            autoResumeOnConnect: savedSettings.autoResumeOnConnect ?? false,
            bluetoothEqPreset: savedSettings.bluetoothEqPreset || 'keep',
            handsFreeVoice: savedSettings.handsFreeVoice ?? false,
            mediaNotificationEnabled: savedSettings.mediaNotificationEnabled ?? true,
            microphoneEnabled: savedSettings.microphoneEnabled ?? true,
            soundStudio: savedSettings.soundStudio || prev.soundStudio,
            playtimeSeconds: Math.max(savedSettings.playtimeSeconds ?? 0, syncedStats.totalSeconds),
          }));

          setNativeNotificationEnabled(savedSettings.mediaNotificationEnabled ?? true);
          audioEngine.setEqualizerGains(normalizedEqGains, migratedEqEnabled);
          audioEngine.setVisualizerEnabled(savedVisEnabled);
          if (savedSettings.soundStudio) {
            const ss = savedSettings.soundStudio;
            audioEngine.setPlaybackRate(ss.speed ?? 1.0, ss.preset !== 'slowed_reverb');
            audioEngine.setReverbEnabled(ss.reverbMix > 0.05, ss.reverbMix);
            audioEngine.setSpatial8dEnabled(ss.preset === 'spatial_8d', ss.spatialSpeed || 8);
            audioEngine.setLofiGrooveVolume(ss.lofiGrooveVolume ?? 0.65);
            audioEngine.setLofiBassEnabled(ss.preset === 'lofi_bass');
            if (ss.ambience) {
              ambienceEngine.sync(ss.ambience);
            }
          }
        } else {
          setSettings((prev) => ({
            ...prev,
            language: storedLang || prev.language,
            playtimeSeconds: syncedStats.totalSeconds > 0 ? syncedStats.totalSeconds : prev.playtimeSeconds,
          }));
        }

        const savedTracks = await dbGetAllTracks();
        if (savedTracks && savedTracks.length > 0) {
          setTracks(savedTracks);
        }

        const savedPlaylists = await dbGetPlaylists();
        if (savedPlaylists) {
          setPlaylists(savedPlaylists);
        }
      } catch (err) {
        console.warn("DB init error:", err);
      } finally {
        setIsLoaded(true);
      }
    }
    initApp();
  }, []);

  // 3. Setup Audio Engine Event Listeners
  useEffect(() => {
    const audio = audioEngine.getAudioElement();

    const onTimeUpdate = () => {
      setCurrentTime(audio.currentTime);
      audioEngine.updateMediaSessionPositionState();

      // Crossfade handling: smoothly ramp down current track and start next track
      if (
        settings.crossfade > 0 &&
        audio.duration > settings.crossfade + 2 &&
        audio.duration - audio.currentTime <= settings.crossfade &&
        !isCrossfadingRef.current
      ) {
        isCrossfadingRef.current = true;
        const fadeTime = Math.max(0.5, audio.duration - audio.currentTime);
        audioEngine.fadeOut(fadeTime);

        setTimeout(() => {
          handleNextTrack(true);
          isCrossfadingRef.current = false;
        }, Math.max(100, (fadeTime - 0.1) * 1000));
      }
    };

    const onDurationChange = () => {
      if (isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
        updateNativePlaybackState(
          !audio.paused,
          audio.currentTime || 0,
          audio.duration,
          audio.playbackRate || 1
        );
      }
    };

    const onPlay = () => {
      setIsPlaying(true);
      audioEngine.updateMediaSessionPlaybackState(true);
      audioEngine.updateMediaSessionPositionState();
      if (settingsRef.current.soundStudio?.autoPauseAmbienceWithMusic) {
        ambienceEngine.setPaused(false);
      }
      updateNativePlaybackState(
        true,
        audio.currentTime || 0,
        isFinite(audio.duration) ? audio.duration : 0,
        audio.playbackRate || 1
      );
    };
    const onPause = () => {
      setIsPlaying(false);
      audioEngine.updateMediaSessionPlaybackState(false);
      audioEngine.updateMediaSessionPositionState();
      if (settingsRef.current.soundStudio?.autoPauseAmbienceWithMusic) {
        ambienceEngine.setPaused(true);
      }
      updateNativePlaybackState(
        false,
        audio.currentTime || 0,
        isFinite(audio.duration) ? audio.duration : 0,
        audio.playbackRate || 1
      );
    };

    const onEnded = () => {
      if (repeatMode === 'one') {
        audio.currentTime = 0;
        audio
          .play()
          .then(() => {
            if (currentTrack && !settings.hiddenTrackIds.includes(currentTrack.id)) {
              currentTrack.playCount += 1;
              dbSaveTrack(currentTrack);
              setListeningStats(recordTrackPlayStart(currentTrack));
            }
          })
          .catch(console.warn);
        return;
      }
      if (!isCrossfadingRef.current) {
        handleNextTrack(false);
      }
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('durationchange', onDurationChange);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnded);

    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('durationchange', onDurationChange);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onEnded);
    };
  }, [currentTrack, queue, tracks, repeatMode, isShuffle]);

  // Keep currentTrackRef synchronized for accurate per-second listening telemetry
  useEffect(() => {
    currentTrackRef.current = currentTrack;
  }, [currentTrack]);

  // 4. Track listening duration & keep lockscreen/notification position synced every second
  useEffect(() => {
    let interval: number;
    if (isPlaying) {
      interval = window.setInterval(() => {
        const audio = audioEngine.getAudioElement();
        audioEngine.updateMediaSessionPositionState();
        updateNativePlaybackState(
          true,
          audio.currentTime || 0,
          isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : currentTrackRef.current?.duration || 0,
          audio.playbackRate || 1
        );

        const nextStats = recordListeningSecond(currentTrackRef.current);
        setListeningStats(nextStats);
        setSettings((prev) => {
          const newPlaytime = Math.max(prev.playtimeSeconds + 1, nextStats.totalSeconds);
          dbSaveSettings({ playtimeSeconds: newPlaytime });
          return { ...prev, playtimeSeconds: newPlaytime };
        });
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [isPlaying]);

  // 4B. Apply live CSS variables & sync Android/Web StatusBar cleanly across all states
  useEffect(() => {
    const applyOptions = {
      forceOled: isOledSaverActive,
      isNowPlayingOpen,
      isSplashOrOnboarding: showSplash || !hasDoneOnboarding,
    };
    applyAppearanceCssVariables(settings, applyOptions);
    if (normalizeThemeMode(settings.theme) === 'system' && typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(prefers-color-scheme: light)');
      const onSchemeChange = () => applyAppearanceCssVariables(settings, applyOptions);
      mq.addEventListener('change', onSchemeChange);
      return () => mq.removeEventListener('change', onSchemeChange);
    }
  }, [
    settings.theme,
    settings.accentColor,
    isOledSaverActive,
    isNowPlayingOpen,
    showSplash,
    hasDoneOnboarding,
  ]);

  // 4C. Smart Battery-Saver OLED Monitor (<20% unplugged triggers #000000 & static visualizer)
  useEffect(() => {
    const nav = typeof navigator !== 'undefined' ? (navigator as NavigatorWithBattery) : null;
    if (!nav || typeof nav.getBattery !== 'function') return;

    let mounted = true;
    let batteryObj: BatteryManagerLike | null = null;

    const syncBattery = () => {
      if (!mounted || !batteryObj) return;
      setBatteryState({
        supported: true,
        level: typeof batteryObj.level === 'number' ? batteryObj.level : 1,
        charging: Boolean(batteryObj.charging),
      });
    };

    nav
      .getBattery()
      .then((bat) => {
        if (!mounted || !bat) return;
        batteryObj = bat;
        syncBattery();
        bat.addEventListener('levelchange', syncBattery);
        bat.addEventListener('chargingchange', syncBattery);
      })
      .catch(() => {});

    return () => {
      mounted = false;
      if (batteryObj) {
        batteryObj.removeEventListener('levelchange', syncBattery);
        batteryObj.removeEventListener('chargingchange', syncBattery);
      }
    };
  }, []);

  // 5. Update dynamic background color when currentTrack changes
  useEffect(() => {
    if (currentTrack?.coverArt) {
      extractDominantColor(currentTrack.coverArt).then((palette) => {
        setDynamicGradient(palette.gradientBackground);
      });
    } else {
      setDynamicGradient('linear-gradient(180deg, #1e293b 0%, #0f172a 45%, #050505 100%)');
    }
  }, [currentTrack]);

  // Ref storing latest playback action handlers (avoids stale closures on lockscreen actions)
  const mediaHandlersRef = useRef({
    onPlay: () => {
      audioEngine.resumeContext();
      audioEngine.getAudioElement().play().catch(console.warn);
    },
    onPause: () => {
      audioEngine.getAudioElement().pause();
    },
    onNext: () => {},
    onPrev: () => {},
    onSeek: (_time: number) => {},
    onStop: () => {
      audioEngine.getAudioElement().pause();
      setIsPlaying(false);
    },
  });

  // 6. Update MediaSession API & Native Android Lockscreen Foreground Service
  useEffect(() => {
    if (currentTrack) {
      audioEngine.updateMediaSession(currentTrack, {
        onPlay: () => mediaHandlersRef.current.onPlay(),
        onPause: () => mediaHandlersRef.current.onPause(),
        onNext: () => mediaHandlersRef.current.onNext(),
        onPrev: () => mediaHandlersRef.current.onPrev(),
        onSeek: (time) => mediaHandlersRef.current.onSeek(time),
      });
      const audio = audioEngine.getAudioElement();
      const dur = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : currentTrack.duration;
      updateNativeMediaMetadata(currentTrack, dur);
    }
  }, [currentTrack]);

  // 6B. Subscribe to native Android MediaPlaybackService notification/lockscreen events
  useEffect(() => {
    let cleanup: (() => void) | null = null;
    subscribeNativeMediaActions((evt) => {
      if (evt.action === 'play') mediaHandlersRef.current.onPlay();
      else if (evt.action === 'pause') mediaHandlersRef.current.onPause();
      else if (evt.action === 'next') mediaHandlersRef.current.onNext();
      else if (evt.action === 'prev') mediaHandlersRef.current.onPrev();
      else if (evt.action === 'seek' && typeof evt.position === 'number') {
        mediaHandlersRef.current.onSeek(evt.position);
      } else if (evt.action === 'stop') {
        mediaHandlersRef.current.onStop();
      }
    }).then((unsub) => {
      cleanup = unsub;
    });
    return () => {
      if (cleanup) cleanup();
    };
  }, []);

  // 6C. Open Now Playing / execute widget action when launched or resumed via Android Home Screen Widget
  useEffect(() => {
    const onWidgetLaunch = (ev: Event) => {
      const detail = (ev as CustomEvent<{ openNowPlaying?: boolean; action?: string }>).detail || {};
      widgetHandlersRef.current.applyLaunch(detail);
    };
    window.addEventListener('raagWidgetLaunch', onWidgetLaunch);
    return () => window.removeEventListener('raagWidgetLaunch', onWidgetLaunch);
  }, []);

  useEffect(() => {
    if (!isLoaded || !hasDoneOnboarding || tracks.length === 0) return;
    consumePendingWidgetLaunch().then((payload) => {
      if (payload.openNowPlaying || payload.action) {
        widgetHandlersRef.current.applyLaunch(payload);
      }
    });
  }, [isLoaded, hasDoneOnboarding, tracks.length > 0]);

  // 6D. Headset & Bluetooth Auto-Actions (Native Android AudioDeviceCallback + Web mediaDevices.devicechange)
  useEffect(() => {
    syncNativeAudioBehaviorPrefs(settings.autoPauseOnDisconnect ?? true);
  }, [settings.autoPauseOnDisconnect]);

  const handleExternalAudioRouteChangeRef = useRef<(event: AudioRouteChangeEvent) => void>(() => {});
  handleExternalAudioRouteChangeRef.current = ({ connected, routeType, deviceName }) => {
    const latestSettings = settingsRef.current;
    const audio = audioEngine.getAudioElement();
    const deviceLabel = deviceName?.trim()
      ? deviceName.trim()
      : routeType === 'bluetooth'
      ? 'Bluetooth audio'
      : 'Wired headset';

    if (!connected) {
      if ((latestSettings.autoPauseOnDisconnect ?? true) && !audio.paused) {
        audio.pause();
        showToastRef.current(`${deviceLabel} disconnected — Paused`, 'info', 2800);
      }
      return;
    }

    const btPreset = latestSettings.bluetoothEqPreset;
    const appliedPreset =
      routeType === 'bluetooth' &&
      btPreset &&
      btPreset !== 'keep' &&
      btPreset in EQUALIZER_PRESETS;

    if (appliedPreset) {
      audioEngine.setEqualizerEnabled(true);
      const nextGains = audioEngine.applyPreset(btPreset);
      updateSettingsRef.current({
        equalizerEnabled: true,
        equalizerGains: nextGains,
        equalizerPreset: btPreset,
      });
      const presetName = EQUALIZER_PRESETS[btPreset].name;
      showToastRef.current(`${deviceLabel} connected • ${presetName} EQ`, 'success', 3200);
    }

    if (latestSettings.autoResumeOnConnect && currentTrackRef.current && audio.paused) {
      audioEngine.resumeContext();
      audio
        .play()
        .then(() => {
          if (!appliedPreset) {
            showToastRef.current(`${deviceLabel} connected — Resumed`, 'info', 2800);
          }
        })
        .catch(() => {
          // Ignore browser autoplay block when playback resumes asynchronously
        });
    }
  };

  useEffect(() => {
    let cleanupNative: (() => void) | null = null;
    subscribeNativeAudioRouteChanges((evt) => {
      handleExternalAudioRouteChangeRef.current(evt);
    }).then((unsub) => {
      cleanupNative = unsub;
    });
    return () => {
      if (cleanupNative) cleanupNative();
    };
  }, []);

  useEffect(() => {
    if (isNativeAndroid()) return;
    const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!mediaDevices?.enumerateDevices || !mediaDevices.addEventListener) return;

    const isLikelyBluetoothLabel = (label: string) =>
      /bluetooth|airpods|buds|wf-|wh-|jbl|bose|sony|beats|anker|bt\b|wireless|hands-free|headset/i.test(
        label
      );
    const isLikelyExternalOutput = (dev: MediaDeviceInfo) => {
      if (dev.kind !== 'audiooutput') return false;
      if (dev.deviceId === 'default' || dev.deviceId === 'communications') return false;
      const lbl = (dev.label || '').toLowerCase();
      if (/built-?in|speaker|internal/i.test(lbl) && !/bluetooth|usb|headphone|headset/i.test(lbl)) {
        return false;
      }
      return true;
    };

    let knownExternal = new Map<string, { label: string; routeType: 'bluetooth' | 'wired' }>();
    let initialized = false;
    let mounted = true;

    const snapshotExternal = async () => {
      const devices = await mediaDevices.enumerateDevices();
      const map = new Map<string, { label: string; routeType: 'bluetooth' | 'wired' }>();
      for (const dev of devices) {
        if (!isLikelyExternalOutput(dev)) continue;
        const label = dev.label || 'External audio';
        const routeType = isLikelyBluetoothLabel(label) ? 'bluetooth' : 'wired';
        map.set(dev.deviceId || label, { label, routeType });
      }
      return map;
    };

    snapshotExternal()
      .then((initialMap) => {
        if (!mounted) return;
        knownExternal = initialMap;
        initialized = true;
      })
      .catch(() => {});

    const onDeviceChange = async () => {
      if (!mounted || !initialized) return;
      try {
        const nextMap = await snapshotExternal();
        let added: { label: string; routeType: 'bluetooth' | 'wired' } | null = null;
        for (const [key, info] of nextMap.entries()) {
          if (!knownExternal.has(key)) {
            added = info;
            break;
          }
        }

        let removed: { label: string; routeType: 'bluetooth' | 'wired' } | null = null;
        for (const [key, info] of knownExternal.entries()) {
          if (!nextMap.has(key)) {
            removed = info;
            break;
          }
        }

        knownExternal = nextMap;

        if (added) {
          handleExternalAudioRouteChangeRef.current({
            connected: true,
            routeType: added.routeType,
            deviceName: added.label,
          });
        } else if (removed && nextMap.size === 0) {
          handleExternalAudioRouteChangeRef.current({
            connected: false,
            routeType: removed.routeType,
            deviceName: removed.label,
          });
        }
      } catch {
        // ignore enumerateDevices errors
      }
    };

    mediaDevices.addEventListener('devicechange', onDeviceChange);
    return () => {
      mounted = false;
      mediaDevices.removeEventListener('devicechange', onDeviceChange);
    };
  }, []);

  // 7. Capacitor Android Hardware Back Button Cascade (always declared unconditionally above early returns)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listenerPromise = CapApp.addListener('backButton', () => {
      const ev = new CustomEvent('raag:hardware-back', { cancelable: true });
      const notCancelled = window.dispatchEvent(ev);
      if (!notCancelled) return;

      if (ringtoneTrack) {
        setRingtoneTrack(null);
      } else if (editingTrack) {
        setEditingTrack(null);
      } else if (infoModalTrack) {
        setInfoModalTrack(null);
      } else if (availableUpdate) {
        setAvailableUpdate(null);
      } else if (isNowPlayingOpen) {
        setIsNowPlayingOpen(false);
      } else if (isSettingsOpen) {
        setIsSettingsOpen(false);
      } else if (selectedGroup) {
        setSelectedGroup(null);
      } else {
        CapApp.minimizeApp();
      }
    });
    return () => {
      listenerPromise.then((h) => h.remove()).catch(() => {});
    };
  }, [ringtoneTrack, editingTrack, infoModalTrack, availableUpdate, isNowPlayingOpen, isSettingsOpen, selectedGroup]);

  // 7A. Request Android 13+ notification permission ONLY after onboarding finishes & main dashboard opens
  useEffect(() => {
    if (!isLoaded || !hasDoneOnboarding || showSplash) return;
    try {
      if (
        localStorage.getItem('raag_onboarding_done') === 'true' &&
        localStorage.getItem('raag_notif_prompted') !== 'true'
      ) {
        const timer = window.setTimeout(() => {
          try {
            if (localStorage.getItem('raag_notif_prompted') === 'true') return;
            localStorage.setItem('raag_notif_prompted', 'true');
          } catch {
            // ignore
          }
          requestAndroidNotificationPermission().catch(() => {});
        }, 600);
        return () => window.clearTimeout(timer);
      }
    } catch {
      // ignore
    }
  }, [isLoaded, hasDoneOnboarding, showSplash]);

  // Keep sleepTimerEndOfTrack & playbackSpeed synced in refs
  useEffect(() => {
    sleepEndOfTrackRef.current = !!settings.sleepTimerEndOfTrack;
    playbackSpeedRef.current = settings.playbackSpeed;
  }, [settings.sleepTimerEndOfTrack, settings.playbackSpeed]);

  // 7B. Global Sleep Timer 1s Countdown + Smooth 20s Fade + Auto-Pause
  useEffect(() => {
    const target = settings.sleepTimerTarget;
    audioEngine.resetMasterGain();
    if (!target) {
      setSleepRemainingSeconds(null);
      return;
    }

    const tick = () => {
      const remMs = target - Date.now();
      if (remMs <= 20000 && remMs > 0) {
        const audio = audioEngine.getAudioElement();
        if (!audio.paused) {
          audioEngine.setVolume(Math.max(0.05, remMs / 20000));
        }
      }

      if (remMs <= 0) {
        const audio = audioEngine.getAudioElement();
        audio.pause();
        audioEngine.resetMasterGain();
        setIsPlaying(false);
        audioEngine.updateMediaSessionPlaybackState(false);
        updateNativePlaybackState(
          false,
          audio.currentTime || 0,
          isFinite(audio.duration) ? audio.duration : 0,
          playbackSpeedRef.current
        );
        setSleepRemainingSeconds(null);
        setSettings((prev) => {
          const cleared = {
            ...prev,
            sleepTimerMinutes: null,
            sleepTimerTarget: null,
            sleepTimerEndOfTrack: false,
          };
          dbSaveSettings(cleared);
          return cleared;
        });
        setUpdateStatusType('info');
        setUpdateToast('Sleep timer ended • Playback paused');
        window.setTimeout(
          () => setUpdateToast((prev) => (prev === 'Sleep timer ended • Playback paused' ? null : prev)),
          4000
        );
        return false;
      }

      setSleepRemainingSeconds(Math.ceil(remMs / 1000));
      return true;
    };

    if (!tick()) return;
    const timerId = window.setInterval(() => {
      if (!tick()) {
        window.clearInterval(timerId);
      }
    }, 1000);

    return () => window.clearInterval(timerId);
  }, [settings.sleepTimerTarget]);

  // Track ended handler
  const handleTrackEnded = () => {
    if (sleepEndOfTrackRef.current) {
      const audio = audioEngine.getAudioElement();
      audio.pause();
      audioEngine.resetMasterGain();
      setIsPlaying(false);
      audioEngine.updateMediaSessionPlaybackState(false);
      updateNativePlaybackState(
        false,
        0,
        isFinite(audio.duration) ? audio.duration : 0,
        playbackSpeedRef.current
      );
      setSettings((prev) => {
        const cleared = {
          ...prev,
          sleepTimerMinutes: null,
          sleepTimerTarget: null,
          sleepTimerEndOfTrack: false,
        };
        dbSaveSettings(cleared);
        return cleared;
      });
      showAppToast('Sleep timer ended • Playback paused', 'info', 4000);
      return;
    }

    if (repeatMode === 'one') {
      const audio = audioEngine.getAudioElement();
      audio.currentTime = 0;
      audio.play();
      return;
    }

    handleNextTrack();
  };

  // Play a specific track
  const playTrack = async (track: Track, isCrossfade = false) => {
    const audio = audioEngine.getAudioElement();

    let srcUrl = track.url;
    if (!srcUrl) {
      const blob = await dbGetAudioBlob(track.id);
      if (blob) {
        srcUrl = URL.createObjectURL(blob);
      }
    }

    if (!srcUrl) {
      console.warn("No audio source available for track:", track);
      return;
    }

    audio.src = srcUrl;
    audioEngine.setPlaybackRate(settings.playbackSpeed, settings.preservesPitch);
    audioEngine.setReverbEnabled(!settings.preservesPitch);
    audioEngine.setEqualizerGains(settings.equalizerGains, settings.equalizerEnabled);
    audioEngine.setVisualizerEnabled(settings.visualizerEnabled);

    if (isCrossfade && settings.crossfade > 0) {
      audioEngine.fadeIn(settings.crossfade);
    } else {
      audioEngine.resetMasterGain();
    }

    try {
      await audio.play();
      currentTrackRef.current = track;
      setCurrentTrack(track);
      try {
        localStorage.setItem('raag_last_track_id', track.id);
      } catch {
        // ignore
      }
      setIsPlaying(true);
      setDuration(track.duration || audio.duration || 0);

      // Only record play counts & public stats if track is not in hidden vault
      const isHiddenTrack = settings.hiddenTrackIds.includes(track.id);
      if (!isHiddenTrack) {
        track.playCount += 1;
        dbSaveTrack(track);
        setListeningStats(recordTrackPlayStart(track));
      }

      // Preload next track if gapless playback is enabled
      if (settings.gapless) {
        const list = queue.length > 0 ? queue : visibleTracks;
        const curIdx = list.findIndex((t) => t.id === track.id);
        if (curIdx !== -1 && list.length > 1) {
          const nextTrk = list[(curIdx + 1) % list.length];
          if (nextTrk && nextTrk.url) {
            audioEngine.preloadTrack(nextTrk.url);
          }
        }
      }

    } catch (err) {
      console.warn("Audio play prevented:", err);
    }
  };

  const handlePlayPause = () => {
    audioEngine.resumeContext();
    const audio = audioEngine.getAudioElement();

    if (!currentTrack && visibleTracks.length > 0) {
      playTrack(visibleTracks[0]);
      return;
    }

    if (isPlaying) {
      audio.pause();
    } else {
      audio.play().catch(console.warn);
    }
  };

  const handleSeek = (time: number) => {
    const audio = audioEngine.getAudioElement();
    const clamped = Math.max(0, Math.min(audio.duration || duration || time, time));
    audio.currentTime = clamped;
    setCurrentTime(clamped);
    audioEngine.updateMediaSessionPositionState();
    updateNativePlaybackState(
      !audio.paused,
      clamped,
      isFinite(audio.duration) ? audio.duration : duration,
      audio.playbackRate || 1
    );
  };

  const handleNextTrack = (isCrossfade = false) => {
    const list = queue.length > 0 ? queue : visibleTracks;
    if (list.length === 0) return;

    if (!currentTrack) {
      playTrack(list[0], isCrossfade);
      return;
    }

    const currentIndex = list.findIndex((t) => t.id === currentTrack.id);
    let nextIndex = 0;

    if (isShuffle) {
      nextIndex = Math.floor(Math.random() * list.length);
    } else {
      nextIndex = (currentIndex + 1) % list.length;
    }

    playTrack(list[nextIndex], isCrossfade);
  };

  const handlePrevTrack = () => {
    const audio = audioEngine.getAudioElement();
    if (audio.currentTime > 3) {
      audio.currentTime = 0;
      setCurrentTime(0);
      audioEngine.updateMediaSessionPositionState();
      updateNativePlaybackState(
        !audio.paused,
        0,
        isFinite(audio.duration) ? audio.duration : duration,
        audio.playbackRate || 1
      );
      return;
    }

    const list = queue.length > 0 ? queue : visibleTracks;
    if (list.length === 0) return;

    const currentIndex = list.findIndex((t) => t.id === currentTrack?.id);
    const prevIndex = currentIndex > 0 ? currentIndex - 1 : list.length - 1;
    playTrack(list[prevIndex]);
  };

  // ─── Voice command handler ────────────────────────────────────────────────────
  const handleVoiceCommand = (cmd: VoiceCommand) => {
    const audio = audioEngine.getAudioElement();
    switch (cmd.type) {
      case 'next':
        handleNextTrack(false);
        break;
      case 'prev':
        handlePrevTrack();
        break;
      case 'pause':
        audio.pause();
        break;
      case 'play':
        audioEngine.resumeContext();
        audio.play().catch(console.warn);
        break;
      case 'volumeUp':
        audioEngine.setVolume(Math.min(1, audio.volume + 0.15));
        break;
      case 'volumeDown':
        audioEngine.setVolume(Math.max(0, audio.volume - 0.15));
        break;
      case 'volumeFull':
        audioEngine.setVolume(1.0);
        break;
      case 'volumeMute':
        audioEngine.setVolume(0);
        break;
      case 'shuffle':
        setIsShuffle((prev) => !prev);
        break;
      case 'repeat':
        handleCycleRepeatMode();
        break;
      case 'like':
        if (currentTrack) {
          handleToggleFavorite(currentTrack.id);
        }
        break;
      case 'playTrack':
        if (cmd.track) playTrack(cmd.track);
        break;
    }
  };

  // Smart Music Ducking while voice listening is active (15% volume)
  useEffect(() => {
    const audio = audioEngine.getAudioElement();
    if (voiceEnabled) {
      preVoiceVolumeRef.current = audio.volume || 1.0;
      audioEngine.setVolume(0.15);
    } else {
      audioEngine.setVolume(preVoiceVolumeRef.current || 1.0);
    }
  }, [voiceEnabled]);

  // Keep lockscreen & notification action callbacks always pointing at latest state
  mediaHandlersRef.current = {
    onPlay: () => {
      audioEngine.resumeContext();
      if (!currentTrack && visibleTracks.length > 0) {
        let resumeTarget = visibleTracks[0];
        try {
          const lastId = localStorage.getItem('raag_last_track_id');
          const found = lastId ? visibleTracks.find((t) => t.id === lastId) : undefined;
          if (found) resumeTarget = found;
        } catch {
          // ignore
        }
        playTrack(resumeTarget);
      } else {
        audioEngine.getAudioElement().play().catch(console.warn);
      }
    },
    onPause: () => {
      audioEngine.getAudioElement().pause();
    },
    onNext: () => handleNextTrack(false),
    onPrev: () => handlePrevTrack(),
    onSeek: (time: number) => handleSeek(time),
    onStop: () => {
      audioEngine.getAudioElement().pause();
      setIsPlaying(false);
    },
  };

  widgetHandlersRef.current.applyLaunch = ({ openNowPlaying, action }) => {
    const list = queue.length > 0 ? queue : tracks.filter((t) => t && !settings.hiddenTrackIds.includes(t.id));
    if (list.length === 0) return;

    let targetTrack = currentTrack;
    if (!targetTrack) {
      try {
        const lastId = localStorage.getItem('raag_last_track_id');
        targetTrack = (lastId ? list.find((t) => t.id === lastId) : undefined) || list[0];
      } catch {
        targetTrack = list[0];
      }
    }

    if (openNowPlaying && targetTrack) {
      if (!currentTrack) {
        setCurrentTrack(targetTrack);
        currentTrackRef.current = targetTrack;
      }
      setIsNowPlayingOpen(true);
    }

    if (action === 'play') {
      if (!currentTrack && targetTrack) {
        playTrack(targetTrack);
      } else {
        handlePlayPause();
      }
    } else if (action === 'next') {
      handleNextTrack(false);
    } else if (action === 'prev') {
      handlePrevTrack();
    }
  };

  const handleToggleRepeat = () => {
    const modes: RepeatMode[] = ['off', 'all', 'one'];
    const next = modes[(modes.indexOf(repeatMode) + 1) % modes.length];
    setRepeatMode(next);
  };

  const handleToggleShuffle = () => {
    setIsShuffle(!isShuffle);
  };

  const handleToggleFavorite = async (trackId: string) => {
    const newStatus = await dbToggleFavorite(trackId);
    setTracks((prev) =>
      prev.map((t) => (t.id === trackId ? { ...t, isFavorite: newStatus } : t))
    );
    if (currentTrack?.id === trackId) {
      setCurrentTrack((prev) => (prev ? { ...prev, isFavorite: newStatus } : null));
    }
  };

  const handleAddToQueueNext = (track: Track) => {
    setQueue((prev) => [track, ...prev.filter((t) => t.id !== track.id)]);
  };

  const handleHideTrack = (trackId: string) => {
    const updatedHidden = [...settings.hiddenTrackIds, trackId];
    updateSettings({ hiddenTrackIds: updatedHidden });
  };

  const handleUnhideTrack = (trackId: string) => {
    const updatedHidden = settings.hiddenTrackIds.filter((id) => id !== trackId);
    updateSettings({ hiddenTrackIds: updatedHidden });
  };

  const handleDeleteTrack = async (track: Track) => {
    await dbDeleteTrack(track.id);
    const updatedDeleted = [
      ...settings.recentlyDeleted,
      { track, deletedAt: Date.now() },
    ];
    updateSettings({ recentlyDeleted: updatedDeleted });
    setTracks((prev) => prev.filter((t) => t.id !== track.id));
    setQueue((prev) => prev.filter((t) => t.id !== track.id));
    if (currentTrack?.id === track.id) {
      audioEngine.getAudioElement().pause();
      setCurrentTrack(null);
      setIsPlaying(false);
    }
  };

  const handleRestoreDeletedTrack = async (trackId: string) => {
    const item = settings.recentlyDeleted.find((d) => d.track.id === trackId);
    if (item) {
      await dbSaveTrack(item.track);
      setTracks((prev) => [item.track, ...prev]);
      const updated = settings.recentlyDeleted.filter((d) => d.track.id !== trackId);
      updateSettings({ recentlyDeleted: updated });
    }
  };

  const handlePermanentDelete = (trackId: string) => {
    const updated = settings.recentlyDeleted.filter((d) => d.track.id !== trackId);
    updateSettings({ recentlyDeleted: updated });
  };

  const showAppToast = (
    message: string,
    type: 'info' | 'success' | 'error' = 'success',
    durationMs = 2800
  ) => {
    setUpdateStatusType(type);
    setUpdateToast(message);
    window.setTimeout(() => setUpdateToast((prev) => (prev === message ? null : prev)), durationMs);
  };

  const handleSaveEditedTrack = async (
    trackId: string,
    updates: { title: string; artist: string; album: string; coverArt?: string }
  ) => {
    let editedTrackSnapshot: Track | null = null;
    const applyUpdate = (trk: Track): Track => {
      const preservedOriginal = trk.originalCoverArt ?? trk.coverArt;
      const next: Track = {
        ...trk,
        title: updates.title,
        artist: updates.artist,
        album: updates.album,
        coverArt: updates.coverArt,
        originalCoverArt: preservedOriginal,
      };
      if (trk.id === trackId) editedTrackSnapshot = next;
      return next;
    };

    setTracks((prev) =>
      prev.map((trk) => {
        if (trk.id !== trackId) return trk;
        const next = applyUpdate(trk);
        dbSaveTrack(next).catch(() => {});
        return next;
      })
    );
    setQueue((prev) => prev.map((trk) => (trk.id === trackId ? applyUpdate(trk) : trk)));
    setSelectedGroup((prev) =>
      prev
        ? {
            ...prev,
            tracks: prev.tracks.map((trk) => (trk.id === trackId ? applyUpdate(trk) : trk)),
          }
        : null
    );

    if (editedTrackSnapshot) {
      if (updates.coverArt) {
        try {
          const pal = await extractDominantColor(updates.coverArt);
          editedTrackSnapshot = { ...editedTrackSnapshot, dominantColor: pal.dominantRgb };
          await dbSaveTrack(editedTrackSnapshot);
          setTracks((prev) =>
            prev.map((t) => (t.id === trackId ? editedTrackSnapshot! : t))
          );
        } catch {
          // keep edited metadata even if color extraction skips
        }
      }

      if (currentTrackRef.current?.id === trackId) {
        currentTrackRef.current = editedTrackSnapshot;
        setCurrentTrack(editedTrackSnapshot);
        audioEngine.updateMediaSession(editedTrackSnapshot, {
          onPlay: () => mediaHandlersRef.current.onPlay(),
          onPause: () => mediaHandlersRef.current.onPause(),
          onNext: () => mediaHandlersRef.current.onNext(),
          onPrev: () => mediaHandlersRef.current.onPrev(),
          onSeek: (time) => mediaHandlersRef.current.onSeek(time),
        });
        const audio = audioEngine.getAudioElement();
        const dur =
          isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : editedTrackSnapshot.duration;
        updateNativeMediaMetadata(editedTrackSnapshot, dur);
      }
    }

    showAppToast('Song info & cover art saved');
  };

  const handleUpdateTrackLyrics = (trackId: string, lyrics: string) => {
    setTracks((prev) =>
      prev.map((trk) => {
        if (trk.id !== trackId) return trk;
        const updated = { ...trk, lyrics };
        dbSaveTrack(updated).catch(() => {});
        return updated;
      })
    );
    setQueue((prev) =>
      prev.map((trk) => (trk.id === trackId ? { ...trk, lyrics } : trk))
    );
    setCurrentTrack((prev) =>
      prev && prev.id === trackId ? { ...prev, lyrics } : prev
    );
    showAppToast(lyrics.trim() ? 'Lyrics saved to track' : 'Lyrics cleared');
  };

  const handleAddTrackToPlaylist = (playlistId: string, trackId: string) => {
    let addedName = '';
    setPlaylists((prev) => {
      const updated = prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        addedName = pl.name;
        if (pl.trackIds.includes(trackId)) return pl;
        return { ...pl, trackIds: [...pl.trackIds, trackId] };
      });
      dbSavePlaylists(updated);
      return updated;
    });
    if (addedName) showAppToast(`Added to ${addedName}`);
  };

  const handleCreatePlaylistWithTrack = (name: string, trackId: string) => {
    const newPl: Playlist = {
      id: `pl-${Date.now()}`,
      name: name.trim(),
      trackIds: [trackId],
      createdAt: Date.now(),
    };
    setPlaylists((prev) => {
      const updated = [...prev, newPl];
      dbSavePlaylists(updated);
      return updated;
    });
    showAppToast(`Created playlist "${newPl.name}"`);
  };

  const handleShareTrack = async (track: Track) => {
    const shareText = `${track.title} — ${track.artist} (Listening on Raag Player)`;
    try {
      if (navigator.share) {
        await navigator.share({ title: track.title, text: shareText });
        return;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText);
        showAppToast('Track info copied to clipboard');
        return;
      }
    } catch {
      // User dismissed native share sheet
      return;
    }
    showAppToast('Sharing unavailable on this browser', 'info');
  };

  const handleMakeRingtone = (track: Track) => {
    setRingtoneTrack(track);
  };

  const updateSettings = (newPartial: Partial<UserSettings>) => {
    if (newPartial.language) {
      try {
        localStorage.setItem('raag_language', newPartial.language);
      } catch {
        // ignore
      }
    }
    if (newPartial.listDensity) {
      savePersistedDensity(newPartial.listDensity);
    }
    if ('wallpaperImage' in newPartial) {
      savePersistedWallpaper(newPartial.wallpaperImage);
    }

    setSettings((prev) => {
      const updated = { ...prev, ...newPartial };
      dbSaveSettings(updated);

      if (newPartial.playbackSpeed !== undefined || newPartial.preservesPitch !== undefined) {
        audioEngine.setPlaybackRate(updated.playbackSpeed, updated.preservesPitch);
        audioEngine.setReverbEnabled(!updated.preservesPitch);
      }

      if (newPartial.equalizerEnabled !== undefined && newPartial.equalizerGains === undefined) {
        audioEngine.setEqualizerEnabled(updated.equalizerEnabled);
      }

      if (newPartial.visualizerEnabled !== undefined) {
        audioEngine.setVisualizerEnabled(updated.visualizerEnabled);
      }

      if (newPartial.mediaNotificationEnabled !== undefined) {
        const notifOn = updated.mediaNotificationEnabled ?? true;
        setNativeNotificationEnabled(notifOn);
        if (notifOn && currentTrack) {
          void updateNativeMediaMetadata(currentTrack, duration);
          void updateNativePlaybackState(
            isPlaying,
            currentTime,
            duration,
            playbackSpeedRef.current
          );
        }
      }

      if (newPartial.microphoneEnabled !== undefined) {
        if (!updated.microphoneEnabled) {
          setVoiceEnabled(false);
          voiceEngine.stop();
        }
      }

      if (newPartial.soundStudio !== undefined) {
        const ss = newPartial.soundStudio;
        if (ss.speed !== undefined || ss.preset !== undefined) {
          audioEngine.setPlaybackRate(ss.speed, ss.preset !== 'slowed_reverb');
        }
        if (ss.reverbMix !== undefined) {
          audioEngine.setReverbEnabled(ss.reverbMix > 0.05, ss.reverbMix);
        }
        if (ss.preset !== undefined || ss.spatialSpeed !== undefined) {
          audioEngine.setSpatial8dEnabled(ss.preset === 'spatial_8d', ss.spatialSpeed || 8);
        }
        if (ss.lofiGrooveVolume !== undefined) {
          audioEngine.setLofiGrooveVolume(ss.lofiGrooveVolume);
        }
        if (ss.preset !== undefined) {
          audioEngine.setLofiBassEnabled(ss.preset === 'lofi_bass');
        }
        if (ss.ambience !== undefined) {
          ambienceEngine.sync(ss.ambience);
        }
      }

      return updated;
    });
  };
  updateSettingsRef.current = updateSettings;
  showToastRef.current = showAppToast;

  // Process imported local audio files
  const processAudioFiles = async (files: FileList | File[]) => {
    const fileList = Array.from(files).filter((f) =>
      /\.(mp3|wav|flac|m4a|ogg|aac|opus)$/i.test(f.name)
    );

    if (fileList.length === 0) {
      return;
    }

    const newTracks: Track[] = [];
    const blobsMap = new Map<string, Blob>();

    for (const file of fileList) {
      const meta = await parseAudioFile(file);
      const trackId = `track-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      const relativePath = (file as unknown as { webkitRelativePath?: string }).webkitRelativePath || '';
      const folderName = relativePath.includes('/')
        ? relativePath.split('/')[0]
        : 'Local Music';

      const track: Track = {
        id: trackId,
        title: meta.title,
        artist: meta.artist,
        album: meta.album,
        duration: meta.duration,
        coverArt: meta.coverArt,
        originalCoverArt: meta.coverArt,
        folder: folderName,
        format: file.name.split('.').pop()?.toLowerCase(),
        size: file.size,
        dateAdded: Date.now(),
        isFavorite: false,
        playCount: 0,
        lyrics: meta.lyrics,
      };

      newTracks.push(track);
      blobsMap.set(trackId, file);
    }

    await dbSaveMultipleTracks(newTracks, blobsMap);
    setTracks((prev) => [...newTracks, ...prev]);

    try {
      localStorage.setItem('raag_onboarding_done', 'true');
    } catch {
      // ignore
    }
    updateSettings({
      hasGrantedPermission: true,
      hasCompletedOnboarding: true,
    });
    setHasDoneOnboarding(true);
  };

  // Load demo songs
  const handleUseDemo = async () => {
    const demos = getDemoTracks();
    await dbSaveMultipleTracks(demos);
    setTracks(demos);
    try {
      localStorage.setItem('raag_onboarding_done', 'true');
    } catch {
      // ignore
    }
    updateSettings({
      hasGrantedPermission: true,
      hasCompletedOnboarding: true,
    });
    setHasDoneOnboarding(true);
  };

  // Filter out hidden tracks for public library views (isolation)
  const publicTracks = useMemo(() => {
    return tracks.filter((t) => t && !settings.hiddenTrackIds.includes(t.id));
  }, [tracks, settings.hiddenTrackIds]);

  // Filter and sort tracks
  const visibleTracks = useMemo(() => {
    return publicTracks
      .filter((t) => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        const title = (t.title || '').toLowerCase();
        const artist = (t.artist || '').toLowerCase();
        const album = (t.album || '').toLowerCase();
        const folder = (t.folder || '').toLowerCase();
        return (
          title.includes(q) ||
          artist.includes(q) ||
          album.includes(q) ||
          folder.includes(q)
        );
      })
      .filter((t) => {
        if (activeTab === 'favorites') return !!t.isFavorite;
        return true;
      })
      .sort((a, b) => {
        const aTitle = a.title || '';
        const bTitle = b.title || '';
        const aArtist = a.artist || '';
        const bArtist = b.artist || '';
        const aDur = typeof a.duration === 'number' && !isNaN(a.duration) ? a.duration : 0;
        const bDur = typeof b.duration === 'number' && !isNaN(b.duration) ? b.duration : 0;
        const aDate = a.dateAdded || 0;
        const bDate = b.dateAdded || 0;

        if (sortKey === 'title') return aTitle.localeCompare(bTitle);
        if (sortKey === 'artist') return aArtist.localeCompare(bArtist);
        if (sortKey === 'duration') return bDur - aDur;
        return bDate - aDate;
      });
  }, [publicTracks, searchQuery, activeTab, sortKey]);

  // Playlist management
  const handleCreatePlaylist = () => {
    const name = prompt("Enter playlist name:", "My Raag Mix");
    if (name && name.trim()) {
      const newPl: Playlist = {
        id: `pl-${Date.now()}`,
        name: name.trim(),
        trackIds: [],
        createdAt: Date.now(),
      };
      const updated = [...playlists, newPl];
      setPlaylists(updated);
      dbSavePlaylists(updated);
    }
  };

  const handleRescanAudio = async () => {
    if (isNativeAndroid()) {
      try {
        const scanned = await getAllDeviceAudio();
        if (scanned.length > 0) {
          await dbSaveMultipleTracks(scanned);
          setTracks(scanned);
        }
      } catch (err) {
        console.warn("Error rescanning device audio:", err);
      }
    } else {
      folderInputRef.current?.click();
    }
  };

  // =========================================================================
  // SCREEN RESOLUTION (NON-BLOCKING SPLASH HANDOFF + ZERO HOOK DRIFT)
  // =========================================================================
  let activeScreen: React.ReactNode;

  if (!isLoaded) {
    activeScreen = <div className="min-h-screen w-full bg-[#F8F7FC]" />;
  } else if (!hasDoneOnboarding) {
    activeScreen = (
      <OnboardingScreen
        currentLanguage={settings.language}
        onSelectLanguage={(lang) => updateSettings({ language: lang })}
        onUseDemo={handleUseDemo}
        onFilesSelected={processAudioFiles}
        onCompleteNativeOnboarding={async (scannedTracks) => {
          try {
            if (scannedTracks && scannedTracks.length > 0) {
              await dbSaveMultipleTracks(scannedTracks);
              setTracks((prev) => {
                const map = new Map<string, Track>();
                scannedTracks.forEach((t) => {
                  if (t && t.id) map.set(t.id, t);
                });
                prev.forEach((t) => {
                  if (t && t.id && !map.has(t.id)) map.set(t.id, t);
                });
                return Array.from(map.values());
              });
            } else {
              // No audio found on device; fallback to demo tracks
              const demos = getDemoTracks();
              await dbSaveMultipleTracks(demos);
              setTracks(demos);
            }
          } catch (err) {
            console.warn('Error saving scanned tracks:', err);
          } finally {
            try {
              localStorage.setItem('raag_onboarding_done', 'true');
            } catch {
              // ignore
            }
            updateSettings({
              hasGrantedPermission: true,
              hasCompletedOnboarding: true,
            });
            setHasDoneOnboarding(true);
          }
        }}
      />
    );
  } else {
    const t = TRANSLATIONS[settings.language];
    const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;
    const favoritesCount = publicTracks.filter((t) => t.isFavorite).length;
    const appearanceTokens = computeAppearanceTokens(
      settings.theme,
      settings.accentColor,
      isOledSaverActive
    );
    const density = settings.listDensity || 'cozy';
    const trackContainerClass =
      density === 'grid'
        ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 px-4 pt-1'
        : density === 'compact'
        ? 'grid grid-cols-1 md:grid-cols-2 gap-1 px-2'
        : 'grid grid-cols-1 md:grid-cols-2 gap-1.5 px-2';

    activeScreen = (
    <div
      className="relative min-h-screen w-full flex flex-col justify-between overflow-x-hidden transition-colors duration-200"
      style={{
        backgroundColor: 'var(--bg-surface)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Custom Wallpaper Backdrop Layer */}
      {settings.wallpaperImage && (
        <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
          <img
            src={settings.wallpaperImage}
            alt=""
            className="w-full h-full object-cover scale-110"
            style={{ filter: `blur(${settings.wallpaperBlur ?? 8}px)` }}
          />
          <div
            className="absolute inset-0 transition-colors duration-200"
            style={{
              backgroundColor: isOledSaverActive
                ? `rgba(0, 0, 0, ${Math.max(0.75, (settings.wallpaperDim ?? 60) / 100)})`
                : appearanceTokens.isLight
                ? `rgba(248, 250, 252, ${(settings.wallpaperDim ?? 60) / 100})`
                : `rgba(5, 5, 5, ${(settings.wallpaperDim ?? 60) / 100})`,
            }}
          />
        </div>
      )}

      {/* Hidden file inputs for manual folder/file import on web */}
      {!isNativeAndroid() && (
        <>
          <input
            ref={folderInputRef}
            type="file"
            // @ts-expect-error webkitdirectory is standard
            webkitdirectory="true"
            directory="true"
            multiple
            accept="audio/*"
            onChange={(e) => e.target.files && processAudioFiles(e.target.files)}
            className="hidden"
          />
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="audio/*,.mp3,.wav,.flac,.m4a,.ogg"
            onChange={(e) => e.target.files && processAudioFiles(e.target.files)}
            className="hidden"
          />
        </>
      )}

      {/* Main Container */}
      <div className="relative z-10 flex-1 flex flex-col max-w-md md:max-w-4xl mx-auto w-full pb-[calc(env(safe-area-inset-bottom,0px)+7rem)]">
        {/* Top App Bar with PWA install button */}
        <TopAppBar
          language={settings.language}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onOpenAddFiles={isNativeAndroid() ? handleRescanAudio : () => fileInputRef.current?.click()}
          currentSort={sortKey}
          onSortChange={setSortKey}
          canInstall={!!deferredInstallPrompt}
          onInstallApp={handleInstallApp}
          voiceEnabled={voiceEnabled}
          onToggleVoice={() => {
            if (settings.microphoneEnabled === false) {
              showAppToast('Microphone is turned off in Settings', 'info');
              return;
            }
            setVoiceEnabled((v) => !v);
          }}
        />

        {/* Filter Pills */}
        <FilterPills
          language={settings.language}
          activeTab={activeTab}
          onTabChange={(tab) => {
            setActiveTab(tab);
            setSelectedGroup(null);
          }}
          favoritesCount={favoritesCount}
        />

        {/* Subtle Smart Battery-Saver OLED Pill (<20% unplugged) */}
        {isOledSaverActive && (
          <div className="px-4 pb-1 flex items-center justify-center">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-black border border-amber-400/35 px-3 py-1 text-[11px] font-medium text-amber-300 shadow-sm">
              <BatteryLow className="w-3.5 h-3.5 shrink-0" />
              <span>OLED Battery Saver Active (&lt;20%)</span>
            </div>
          </div>
        )}

        {/* Group Filter Breadcrumb if drilling into Folder/Artist/Album */}
        {selectedGroup && (
          <div
            className="px-4 py-2 flex items-center justify-between border-y"
            style={{
              backgroundColor: 'var(--card-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <button
              onClick={() => setSelectedGroup(null)}
              className="flex items-center gap-2 text-xs font-semibold hover:underline"
              style={{ color: 'var(--accent-color)' }}
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to all {activeTab}</span>
            </button>
            <span
              className="text-xs font-medium truncate max-w-[180px]"
              style={{ color: 'var(--text-secondary)' }}
            >
              {selectedGroup.name}
            </span>
          </div>
        )}

        {/* Tab Content Rendering */}
        <div className="flex-1 py-1">
          {selectedGroup ? (
            <div className={trackContainerClass}>
              {selectedGroup.tracks.map((track) => (
                <TrackItem
                  key={track.id}
                  track={track}
                  density={density}
                  isPlaying={isPlaying && currentTrack?.id === track.id}
                  isActive={currentTrack?.id === track.id}
                  onPlay={() => playTrack(track)}
                  onToggleFavorite={handleToggleFavorite}
                  onAddToQueueNext={handleAddToQueueNext}
                  onHideTrack={handleHideTrack}
                  onDeleteTrack={handleDeleteTrack}
                  onShowInfo={setInfoModalTrack}
                  onEditTrack={setEditingTrack}
                  onMakeRingtone={handleMakeRingtone}
                />
              ))}
            </div>
          ) : activeTab === 'songs' || activeTab === 'favorites' ? (
            visibleTracks.length > 0 ? (
              <div className={trackContainerClass}>
                {visibleTracks.map((track) => (
                  <TrackItem
                    key={track.id}
                    track={track}
                    density={density}
                    isPlaying={isPlaying && currentTrack?.id === track.id}
                    isActive={currentTrack?.id === track.id}
                    onPlay={() => playTrack(track)}
                    onToggleFavorite={handleToggleFavorite}
                    onAddToQueueNext={handleAddToQueueNext}
                    onHideTrack={handleHideTrack}
                    onDeleteTrack={handleDeleteTrack}
                    onShowInfo={setInfoModalTrack}
                    onEditTrack={setEditingTrack}
                    onMakeRingtone={handleMakeRingtone}
                  />
                ))}
              </div>
            ) : (
              <div
                className="flex flex-col items-center justify-center p-12 text-center gap-3"
                style={{ color: 'var(--text-secondary)' }}
              >
                <div
                  className="w-16 h-16 rounded-full border flex items-center justify-center"
                  style={{
                    backgroundColor: 'var(--card-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-muted)',
                  }}
                >
                  <Music className="w-8 h-8" />
                </div>
                <h4 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {activeTab === 'favorites' ? t.noFavoritesFound : t.noTracksFound}
                </h4>
                <p className="text-xs max-w-xs" style={{ color: 'var(--text-muted)' }}>
                  Tap below to select a music folder or add audio files.
                </p>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-2 px-5 py-2.5 rounded-full text-xs font-semibold shadow-md flex items-center gap-2"
                  style={{
                    backgroundColor: 'var(--accent-color)',
                    color: 'var(--accent-contrast)',
                  }}
                >
                  <Plus className="w-4 h-4" />
                  <span>{t.addFiles}</span>
                </button>
              </div>
            )
          ) : (
            <GroupedListView
              type={activeTab as 'folders' | 'artists' | 'albums' | 'playlists'}
              tracks={publicTracks}
              playlists={playlists}
              onSelectGroup={(name, groupTracks) => setSelectedGroup({ name, tracks: groupTracks })}
              onCreatePlaylist={handleCreatePlaylist}
            />
          )}
        </div>
      </div>

      {/* Floating Bottom Mini-Player */}
      <MiniPlayer
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        progressPercent={progressPercent}
        onTogglePlay={handlePlayPause}
        onNext={handleNextTrack}
        onExpand={() => setIsNowPlayingOpen(true)}
      />

      {/* Full-Screen Now Playing Sheet */}
      <NowPlayingSheet
        isOpen={isNowPlayingOpen}
        onClose={() => setIsNowPlayingOpen(false)}
        language={settings.language}
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        currentTime={currentTime}
        duration={duration}
        repeatMode={repeatMode}
        isShuffle={isShuffle}
        onTogglePlay={handlePlayPause}
        onNext={handleNextTrack}
        onPrev={handlePrevTrack}
        onSeek={handleSeek}
        onToggleRepeat={handleToggleRepeat}
        onToggleShuffle={handleToggleShuffle}
        onToggleFavorite={handleToggleFavorite}
        onDeleteTrack={handleDeleteTrack}
        onHideTrack={handleHideTrack}
        onShowInfo={setInfoModalTrack}
        queue={queue}
        onSelectQueueTrack={playTrack}
        onRemoveFromQueue={(id) => setQueue((prev) => prev.filter((t) => t.id !== id))}
        onClearQueue={() => setQueue([])}
        equalizerEnabled={settings.equalizerEnabled}
        onToggleEqualizerEnabled={(enabled) => {
          audioEngine.setEqualizerEnabled(enabled);
          updateSettings({ equalizerEnabled: enabled });
        }}
        equalizerGains={settings.equalizerGains}
        activePreset={settings.equalizerPreset}
        onGainChange={(idx, val) => {
          const updated = normalizeEqGains(settings.equalizerGains);
          updated[idx] = val;
          audioEngine.setEqualizerGains(updated, true);
          updateSettings({
            equalizerEnabled: true,
            equalizerGains: updated,
            equalizerPreset: 'custom',
          });
        }}
        onSelectPreset={(presetKey) => {
          audioEngine.setEqualizerEnabled(true);
          const gains = audioEngine.applyPreset(presetKey);
          updateSettings({
            equalizerEnabled: true,
            equalizerGains: gains,
            equalizerPreset: presetKey,
          });
        }}
        visualizerEnabled={settings.visualizerEnabled}
        visualizerStyle={settings.visualizerStyle}
        onToggleVisualizerEnabled={(enabled) => {
          audioEngine.setVisualizerEnabled(enabled);
          updateSettings({ visualizerEnabled: enabled });
        }}
        onSelectVisualizerStyle={(style) => {
          updateSettings({ visualizerStyle: style, visualizerEnabled: true });
        }}
        playlists={playlists}
        playbackSpeed={settings.playbackSpeed}
        preservesPitch={settings.preservesPitch}
        sleepTimerMinutes={settings.sleepTimerMinutes}
        sleepTimerTarget={settings.sleepTimerTarget}
        sleepTimerEndOfTrack={settings.sleepTimerEndOfTrack}
        sleepRemainingSeconds={sleepRemainingSeconds}
        onOpenEditTrack={setEditingTrack}
        onUpdateTrackLyrics={handleUpdateTrackLyrics}
        onAddTrackToPlaylist={handleAddTrackToPlaylist}
        onCreatePlaylistWithTrack={handleCreatePlaylistWithTrack}
        onShareTrack={handleShareTrack}
        onUpdateSpeed={(speed, preserves) =>
          updateSettings({
            playbackSpeed: speed,
            ...(preserves !== undefined ? { preservesPitch: preserves } : {}),
          })
        }
        onMakeRingtone={handleMakeRingtone}
        onSetSleepTimer={(mins, endOfTrack) => {
          audioEngine.resetMasterGain();
          if (endOfTrack) {
            updateSettings({
              sleepTimerMinutes: null,
              sleepTimerTarget: null,
              sleepTimerEndOfTrack: true,
            });
            showAppToast('Playback will pause after this track', 'info');
          } else if (mins) {
            updateSettings({
              sleepTimerMinutes: mins,
              sleepTimerTarget: Date.now() + mins * 60 * 1000,
              sleepTimerEndOfTrack: false,
            });
            showAppToast(`Sleep timer set for ${mins} min`, 'info');
          } else {
            updateSettings({
              sleepTimerMinutes: null,
              sleepTimerTarget: null,
              sleepTimerEndOfTrack: false,
            });
            showAppToast('Sleep timer turned off', 'info');
          }
        }}
        dynamicGradient={dynamicGradient}
        lowPowerMode={isOledSaverActive}
        voiceEnabled={voiceEnabled}
        onToggleVoice={() => {
          if (settings.microphoneEnabled === false) {
            showAppToast('Microphone is turned off in Settings', 'info');
            return;
          }
          setVoiceEnabled((v) => !v);
        }}
        soundStudioState={
          settings.soundStudio || {
            preset: 'normal',
            reverbMix: 0,
            speed: 1.0,
            spatialSpeed: 8,
            ambience: DEFAULT_AMBIENCE_MIXER_STATE,
            autoPauseAmbienceWithMusic: true,
          }
        }
        onChangeSoundStudioState={(newState) => {
          updateSettings({ soundStudio: newState });
        }}
        onExportedTrack={(exportedTrack) => {
          setTracks((prev) => [exportedTrack, ...prev]);
        }}
      />

      {/* Aurora Particle-Mesh Voice UI Overlay */}
      <VoiceListeningSheet
        isOpen={voiceEnabled}
        onClose={() => setVoiceEnabled(false)}
        tracks={tracks.length > 0 ? tracks : visibleTracks}
        onCommand={handleVoiceCommand}
        handsFreeMode={settings.handsFreeVoice ?? false}
        onShowToast={showAppToast}
      />

      {/* Directional Slide Settings Panel */}
      <SettingsScreen
        isOpen={isSettingsOpen}
        settings={settings}
        isOledSaverActive={isOledSaverActive}
        sleepRemainingSeconds={sleepRemainingSeconds}
        listeningStats={listeningStats}
        tracks={tracks}
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        onUpdateSettings={updateSettings}
        onBack={() => setIsSettingsOpen(false)}
        onRescanFolders={handleRescanAudio}
        onClearStorage={async () => {
          await dbClearStorage();
          setTracks([]);
          setCurrentTrack(null);
          setIsPlaying(false);
          setQueue([]);
        }}
        hiddenTracks={tracks.filter((t) => settings.hiddenTrackIds.includes(t.id))}
        onUnhideTrack={handleUnhideTrack}
        onPlayVaultTrack={(track) => {
          playTrack(track);
        }}
        onTogglePlay={handlePlayPause}
        onShowToast={(msg) => {
          console.log('[Vault Toast]', msg);
        }}
        recentlyDeleted={settings.recentlyDeleted}
        onRestoreDeletedTrack={handleRestoreDeletedTrack}
        onPermanentDelete={handlePermanentDelete}
        canInstall={!!deferredInstallPrompt}
        onInstallApp={handleInstallApp}
        activeVersion={activeVersion}
        onCheckForUpdates={handleManualCheckUpdates}
        onSimulateUpdate={handleSimulateUpdate}
        isCheckingUpdates={isCheckingUpdates}
        updateStatusMessage={updateToast}
        updateStatusType={updateStatusType}
      />

      {/* Track Info Modal */}
      <TrackInfoModal
        track={infoModalTrack}
        onClose={() => setInfoModalTrack(null)}
      />

      {/* Edit Song Info & Cover Art Sheet */}
      <EditTrackSheet
        isOpen={Boolean(editingTrack)}
        track={editingTrack}
        onClose={() => setEditingTrack(null)}
        onSave={handleSaveEditedTrack}
      />

      {/* Ringtone Studio Trimmer Sheet */}
      <RingtoneStudioSheet
        isOpen={Boolean(ringtoneTrack)}
        track={ringtoneTrack}
        onClose={() => setRingtoneTrack(null)}
        onNotify={showAppToast}
        onPauseMainPlayer={() => {
          const audio = audioEngine.getAudioElement();
          if (!audio.paused) audio.pause();
        }}
      />

      {/* OTA Update Available Popup Modal */}
      {availableUpdate && availableUpdate.remoteVersion && (
        <UpdateModal
          currentVersion={availableUpdate.currentVersion}
          remoteVersion={availableUpdate.remoteVersion}
          notes={availableUpdate.notes || 'Latest UI & playback improvements'}
          bundleUrl={availableUpdate.bundleUrl || OTA_BUNDLE_URL}
          checksum={availableUpdate.checksum}
          onClose={() => setAvailableUpdate(null)}
        />
      )}

      {/* Floating Update Notification Toast */}
      {updateToast && (
        <div
          className={`fixed top-[calc(env(safe-area-inset-top,0px)+14px)] left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full border text-xs font-medium shadow-2xl flex items-center gap-2 animate-in fade-in slide-in-from-top-4 duration-200 max-w-[90vw] ${
            updateStatusType === 'error'
              ? 'bg-[#18181C] border-rose-500/40 text-rose-300'
              : updateStatusType === 'success'
              ? 'bg-[#18181C] border-emerald-500/40 text-emerald-300'
              : 'bg-[#18181C] border-sky-500/40 text-white'
          }`}
        >
          <div
            className={`w-2 h-2 rounded-full ${
              updateStatusType === 'error'
                ? 'bg-rose-400'
                : updateStatusType === 'success'
                ? 'bg-emerald-400'
                : 'bg-sky-400 animate-pulse'
            }`}
          />
          <span className="truncate">{updateToast}</span>
        </div>
      )}
    </div>
    );
  }

  return (
    <>
      {!showSplash && hasDoneOnboarding && !isNowPlayingOpen && (
        <div
          aria-hidden="true"
          className="fixed top-0 left-0 right-0 z-[48] pointer-events-none transition-colors duration-200"
          style={{
            height: 'env(safe-area-inset-top, 0px)',
            backgroundColor: 'var(--status-bar-bg)',
            borderBottom: '1px solid var(--status-bar-border)',
          }}
        />
      )}
      {showSplash && (
        <SplashScreen
          isAppReady={isLoaded}
          onExited={() => setShowSplash(false)}
        />
      )}
      {activeScreen}
    </>
  );
};
