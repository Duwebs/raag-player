import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';

export interface StatusBarSyncOptions {
  isLightSurface: boolean;
  forceOled?: boolean;
  isNowPlayingOpen?: boolean;
  isSplashOrOnboarding?: boolean;
}

interface ResolvedBarSpec {
  key: string;
  metaColor: string;
  nativeBgColor: string | null;
  style: Style;
}

let lastAppliedKey = '';
let pendingPromise: Promise<void> = Promise.resolve();

function resolveStatusBarSpec(options: StatusBarSyncOptions): ResolvedBarSpec {
  const { isLightSurface, forceOled, isNowPlayingOpen, isSplashOrOnboarding } = options;

  if (isSplashOrOnboarding) {
    return {
      key: 'splash',
      metaColor: '#F8F7FC',
      nativeBgColor: '#F8F7FC',
      style: Style.Light,
    };
  }

  if (isNowPlayingOpen) {
    return {
      key: 'now-playing',
      metaColor: forceOled ? '#000000' : '#050505',
      nativeBgColor: null,
      style: Style.Dark,
    };
  }

  if (forceOled) {
    return {
      key: 'oled',
      metaColor: '#000000',
      nativeBgColor: '#000000',
      style: Style.Dark,
    };
  }

  if (isLightSurface) {
    return {
      key: 'light',
      metaColor: '#EDE9FE',
      nativeBgColor: '#EDE9FE',
      style: Style.Light,
    };
  }

  return {
    key: 'dark',
    metaColor: '#050505',
    nativeBgColor: '#050505',
    style: Style.Dark,
  };
}

/**
 * Synchronizes both Web meta[name="theme-color"] and Capacitor Android StatusBar appearance
 * cleanly across Light (#EDE9FE + dark icons), Dark (#050505), OLED (#000000), Splash (#F8F7FC),
 * and full-bleed edge-to-edge Now Playing (white icons with transparent overlay).
 */
export function syncStatusBarAppearance(options: StatusBarSyncOptions): void {
  if (typeof document === 'undefined') return;

  const spec = resolveStatusBarSpec(options);

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta && themeMeta.getAttribute('content') !== spec.metaColor) {
    themeMeta.setAttribute('content', spec.metaColor);
  }

  if (spec.key === lastAppliedKey) return;
  lastAppliedKey = spec.key;

  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('StatusBar')) {
    return;
  }

  pendingPromise = pendingPromise.then(async () => {
    try {
      await StatusBar.setOverlaysWebView({ overlay: true });
      if (spec.nativeBgColor) {
        await StatusBar.setBackgroundColor({ color: spec.nativeBgColor });
      }
      await StatusBar.setStyle({ style: spec.style });
    } catch {
      // Ignore quietly on unsupported WebView / legacy OTA hosts without StatusBar native plugin
    }
  });
}

export function resetStatusBarSyncCache(): void {
  lastAppliedKey = '';
}
