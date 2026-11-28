<div align="center">

<img src="public/icon-512.png" alt="Raag Player Logo" width="120" height="120" />

# Raag Player

**Pure Sound, Every Note — Offline-First Native Android & Web Music Experience**

[![Version](https://img.shields.io/badge/Version-v1.0.28-6D28D9?style=for-the-badge)](ota/version.json)
[![Android APK Build](https://img.shields.io/github/actions/workflow/status/Duwebs/raag-player/build-apk.yml?branch=main&label=Android%20APK%20Build&style=for-the-badge&logo=android&logoColor=white)](.github/workflows/build-apk.yml)
[![Live OTA Status](https://img.shields.io/badge/Live%20OTA-v1.0.28%20Active-7C3AED?style=for-the-badge&logo=capacitor&logoColor=white)](ota/version.json)

[![React](https://img.shields.io/badge/React-18.3-20232A?style=flat-square&logo=react&logoColor=61DAFB)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white)](src/types.ts)
[![Capacitor](https://img.shields.io/badge/Capacitor-8.6_Android-119EFF?style=flat-square&logo=capacitor&logoColor=white)](capacitor.config.json)
[![Web Audio API](https://img.shields.io/badge/Web_Audio_API-10--Band_EQ-6D28D9?style=flat-square)](src/utils/audioEngine.ts)

</div>

---

**Raag Player** (`com.duwebs.raagplayer`) is a native-feeling, offline-first music player built for Android (Capacitor + custom Java foreground media services) and modern Progressive Web Apps. Crafted around a high-contrast dark/light adaptive surface system and **Royal Purple (`#6D28D9`)** brand identity, it delivers studio-grade Web Audio signal processing, responsive landscape vinyl playback with synced lyrics, listening analytics, and zero-downtime Over-The-Air bundle updates.

---

## Visual Showcase Gallery

| Home Library | Now Playing & Visualizer | 10-Band Equalizer |
| :---: | :---: | :---: |
| <img src="docs/screenshots/home-library.png" alt="Home Library View" width="230" /> | <img src="docs/screenshots/now-playing-visualizer.png" alt="Now Playing and Live Visualizer" width="230" /> | <img src="docs/screenshots/now-playing-equalizer.png" alt="10-Band Web Audio Equalizer" width="230" /> |
| **Main library tabs (`Songs`, `Playlists`, `Folders`, `Artists`, `Albums`, `Favorites`), floating mini-player, and track controls** | **Adaptive album-art backdrop, interactive scrub bar, `FX` visualizer picker, and 60fps live audio bars** | **Real-time `31Hz–16kHz` filter sliders, hardware output detection, and 16 one-tap acoustic presets** |

| Onboarding & Languages | Appearance Studio | Playtime Analytics |
| :---: | :---: | :---: |
| <img src="docs/screenshots/splash-onboarding.png" alt="Language Selection Onboarding" width="230" /> | <img src="docs/screenshots/appearance-studio.png" alt="Raag Appearance Studio" width="230" /> | <img src="docs/screenshots/playtime-stats.png" alt="Playtime & Listening Stats" width="230" /> |
| **3-step Royal Purple onboarding flow with regional Indian & English language cards** | **Zero-scroll live preview studio for surface modes, list densities, swatches, and wallpaper** | **Today, All Time, and By Date breakdown with play counts and top-track rankings** |

### Landscape Vinyl Mode & Synced Lyrics

<div align="center">
  <img src="docs/screenshots/landscape-vinyl.png" alt="Landscape Vinyl Turntable with Synced Lyrics" width="760" />
  <br />
  <sub><b>Responsive Landscape Split View (`useIsLandscape`)</b> — Micro-grooved spinning vinyl platter, animated chrome tonearm needle, and tap-to-seek <code>.lrc</code> lyrics</sub>
</div>

<details>
<summary>Preview Welcome Onboarding Step</summary>
<br />
<div align="center">
  <img src="docs/screenshots/onboarding-welcome.png" alt="Welcome to Raag Onboarding" width="240" />
</div>
</details>

---

## Core Features

### 10-Band Web Audio Equalizer & Real-Time Visualizers
- **Lazy-Connected Hardware-Friendly Signal Graph (`src/utils/audioEngine.ts`):** Uses a native HTML5 `<audio>` pipeline for zero-glitch default playback and seamlessly connects a Web Audio `MediaElementAudioSourceNode` graph on demand when EQ gains, visualizers, crossfade, or reverb are active.
- **10-Band `BiquadFilterNode` Equalizer (`31Hz–16kHz`):** Configurable `-12 dB` to `+12 dB` sliders spanning `31Hz` (`lowshelf`), `63Hz`, `125Hz`, `250Hz`, `500Hz`, `1K`, `2K`, `4K`, `8K` (`peaking`, `Q = 1.4`), and `16K` (`highshelf`) with smooth `setTargetAtTime` ramping and live device output detection (*Phone Speaker* / Bluetooth).
- **16 Genre Presets:** `Custom`, `Bass booster`, `Vocal booster`, `Treble booster`, `Normal`, `Pop`, `HipHop`, `Rock`, `Electronic`, `Heavy metal`, `R&B`, `Folk`, `Dance`, `Jazz`, `Classic`, and `Latin` (`src/components/EqualizerDrawer.tsx`).
- **4 Live `AnalyserNode` Visualizers (`fftSize = 128`, 60fps Canvas):** Switch dynamically between **Harmony** (layered silk wave curves), **Bounce** (rounded rhythmic pillars), **Pulse** (concentric bass arcs), and **Classic Bars** (peak-hold level meters) via `src/components/MusicVisualizer.tsx`.

### Landscape Vinyl Turntable & Synced Lyrics
- **Vinyl Turntable Stage (`src/components/NowPlayingSheet.tsx`):** Automatically enters a two-column split turntable stage on landscape viewports (`width >= 560px && width > height`), pairing centered cover-art platters and micro-grooves with a pivoting tonearm (`-4°` engaged when playing, `-28°` parked when paused).
- **Synced Karaoke `.lrc` Engine & Built-In Editor (`src/components/LyricsDrawer.tsx`):** Parses `[mm:ss.xx]` timestamps and ID3 `USLT` lyrics frames (`src/utils/id3Parser.ts`), auto-scrolls the active verse, supports **tap-to-seek** per lyric line, and includes both an inline editor and `.lrc`/`.txt` file importer.

### Raag Appearance Studio
- **Zero-Scroll Interactive Live Preview (`src/components/AppearanceStudioScreen.tsx`):** Changes render instantaneously inside an embedded mini app mockup before returning to your library:
  - **Surface Modes:** **Dark** (AMOLED `#050505`), **Light** (`#F8FAFC`), and **System** (`prefers-color-scheme`).
  - **List Densities:** **Small** (`compact`), **Medium** (`cozy`), and **Grid** (responsive multi-column artwork cards).
  - **Accent Swatches & Custom Picker:** **Royal Purple (`#6D28D9`)**, Electric Cyan (`#06B6D4`), Saffron Gold (`#F59E0B`), Emerald Raag (`#10B981`), Crimson Rose (`#F43F5E`), plus any custom hex via the native color input (`src/utils/appearanceTheme.ts`).
  - **Gallery Wallpaper Backdrop:** Pick and compress a local image with real-time **Blur (`0–24px`)** and **Dim (`30–85%`)** controls.

### Playtime Analytics & Listening History
- **Per-Song & Per-Date Tracking (`src/utils/playtimeStats.ts`, `src/components/PlaytimeStatsScreen.tsx`):** Records live active listening seconds and play counts in `localStorage` keyed by both `trackId` and local calendar date (`YYYY-MM-DD`), while preserving legacy totals via `syncLegacyPlaytime`.
- **Interactive Playtime Stats View:** Tap the **Playtime** row in Settings to browse **Today**, **All Time**, and **By Date** (calendar input + quick recent active date pills), summary metrics (total time, play count, song count, top track badge), and rankings sorted by **Most Time** or **Most Played**.

### Native Android Background Playback & Library Utilities
- **Foreground Media Service & Lockscreen Controls (`MediaPlaybackService.java`, `MediaControlsPlugin.java`):** Runs a dedicated Android `FOREGROUND_SERVICE_MEDIA_PLAYBACK` service backed by `MediaSessionCompat`, `MediaStyle` notifications (`VISIBILITY_PUBLIC`), embedded artwork extraction (`MediaMetadataRetriever`), `PARTIAL_WAKE_LOCK`, and `ACTION_AUDIO_BECOMING_NOISY` headset disconnect auto-pause.
- **Browser `MediaSession` Sync:** Updates metadata and live seekbar position state (`setPositionState`) across mobile browsers and WebViews.
- **Audio Shaping & Timers:** Variable speed (`0.5x–2.0x`), **Slowed + Reverb** mode (`preservesPitch = false` + lowpass feedback `DelayNode`), gapless preloading, crossfade (`0s–12s`), and a Sleep Timer (`End of track` or `5–90 minutes`) featuring a smooth 20-second volume fade-out.
- **Vaults & Track Actions (`src/components/TrackActionSheet.tsx`):** Queue management (`QueueDrawer`), playlist builder, metadata editor, share action, Android Sound Settings ringtone helper, **Hidden Files**, and **Recently Deleted** recovery trash.

### Multi-Language & Smart First-Launch Onboarding
- **Animated Splash & 3-Step Onboarding (`SplashScreen.tsx`, `OnboardingScreen.tsx`):** Smooth matte lavender-white (`#F8F7FC`) splash screen with concentric ripple rings (`Pure Sound, Every Note`) transitioning cleanly after IndexedDB hydration into **Welcome** → **Language Selection** → **Access Your Music**.
- **7 Supported Languages (`src/utils/translations.ts`):** Onboarding presents 6 primary cards (`English`, `हिन्दी`, `ਪੰਜਾਬੀ`, `বাংলা`, `मराठी`, `தமிழ்`), and Settings unlocks **`ગુજરાતી (Gujarati)`** alongside all six.
- **Split Android Permission Flow (`AudioScannerPlugin.java`):** Step 3 triggers **only** native storage/audio access (`READ_MEDIA_AUDIO` on Android 13+, `READ_EXTERNAL_STORAGE` on Android 12 and below) to auto-scan `MediaStore` tracks; `POST_NOTIFICATIONS` is deferred until `600ms` after reaching the main Dashboard.

### Zero-Downtime GitHub OTA Live Updates
- **Multi-Mirror Updater (`src/utils/otaUpdater.ts`, `src/components/UpdateModal.tsx`):** Checks `ota/version.json` and downloads `ota/bundle.zip` via `@capgo/capacitor-updater` with SHA-256 integrity verification, native `CapacitorHttp` CORS bypass, and automatic fallback across `raw.githubusercontent.com`, `cdn.jsdelivr.net`, and `fastly.jsdelivr.net`.
- **Automated CI/CD (`.github/workflows/build-apk.yml`):** Every push to `main` builds the Vite bundle, generates `ota/bundle.zip` + `ota/version.json` (`scripts/generate-ota.js`), pushes `[skip ci]` OTA assets, purges jsDelivr CDN caches, syncs Capacitor, and uploads `Raag-Player-APK` (`app-debug.apk`).

---

## Tech Stack & Architecture

```text
raag-player/
├── .github/workflows/
│   └── build-apk.yml                  # CI/CD: Vite + OTA pack + CDN purge + Android Debug APK
├── android/app/src/main/
│   ├── AndroidManifest.xml            # Media audio, storage, notification & foreground service perms
│   ├── res/                           # Adaptive icons (#F8F7FC background), mipmaps & splash assets
│   └── java/com/duwebs/raagplayer/
│       ├── MainActivity.java          # Registers AudioScanner & MediaControls Capacitor plugins
│       ├── AudioScannerPlugin.java    # Split permission prompts & MediaStore audio/album-art query
│       ├── MediaControlsPlugin.java   # Capacitor bridge for notification actions & state sync
│       └── MediaPlaybackService.java  # Foreground MediaSessionCompat service & lockscreen controls
├── docs/screenshots/                  # Captured mobile (390x844) & landscape (844x390) showcases
├── ota/
│   ├── version.json                   # Active OTA release manifest + SHA-256 checksum
│   └── bundle.zip                     # Packaged dist/ root archive for @capgo/capacitor-updater
├── public/
│   ├── icon-512.png / icon.svg        # Royal Purple Stag emblem & maskable PWA icons
│   ├── manifest.json                  # Standalone PWA configuration (#F8F7FC / #6D28D9)
│   └── sw.js                          # Offline Service Worker shell cache (excludes audio & OTA JSON/zip)
├── scripts/
│   ├── generate-icons.js              # Generates SVG, PWA PNGs, Android adaptive icons & splash PNGs
│   └── generate-ota.js                # Zips dist/ into ota/bundle.zip and computes SHA-256 metadata
└── src/
    ├── App.tsx                        # Playback coordinator, DB hydration, split permission gate, routing
    ├── components/                    # NowPlayingSheet, EqualizerDrawer, LyricsDrawer, AppearanceStudio, etc.
    ├── data/demoTracks.ts             # Procedural Web Audio WAV melody & canvas album-art generator
    └── utils/                         # audioEngine, id3Parser, playtimeStats, otaUpdater, db, translations
```

| Architectural Layer | Key Modules & Technologies |
| :--- | :--- |
| **UI & Motion System** | React 18, TypeScript, Tailwind CSS 3, Lucide Icons, GPU-accelerated `320ms` slide/sheet transitions (`MotionPrimitives.tsx`), `RaagLogo.tsx` |
| **Audio Signal Engine** | HTML5 `<audio>`, Web Audio `BiquadFilterNode` (10 bands), `AnalyserNode` (`fftSize = 128`), `DelayNode` stereo hall reverb |
| **Offline Persistence** | IndexedDB `raag_player_offline_db` (`tracks`, `audio_blobs`, `playlists`, `settings`) + `localStorage` analytics & preferences |
| **Native Android Layer** | Capacitor `8.6`, `@capacitor/app`, `@capacitor/filesystem`, custom `AudioScannerPlugin` & `MediaPlaybackService` (`androidx.media:media:1.7.0`) |
| **OTA & Delivery** | `@capgo/capacitor-updater`, `CapacitorHttp`, `archiver` zip packaging, GitHub Actions, GitHub Raw + jsDelivr / Fastly CDN mirrors |

---

## Local Development & Android APK Build

> **Prerequisites:** Node.js `22+`, [`pnpm`](https://pnpm.io/) (default package manager used by lockfile & CI), and Android Studio / Android SDK (only needed for local APK compilation).

### 1. Clone & Run Locally (Web / PWA)

```bash
# Clone the repository
git clone https://github.com/Duwebs/raag-player.git
cd raag-player

# Install dependencies and start the Vite dev server (0.0.0.0:5173)
pnpm install
pnpm dev
```

*(If using npm instead of pnpm: `npm install && npm run dev`.)*

### 2. Build Production Bundle, Icons & OTA Package

```bash
# Generates brand icons/splash assets, compiles dist/, and packs ota/bundle.zip + ota/version.json
pnpm run build
```

### 3. Sync Capacitor & Build Android APK

```bash
# Sync built web assets and Capacitor plugins into android/
pnpm exec cap sync android
# (or: npx cap sync android)

# Option A: Open in Android Studio
pnpm exec cap open android

# Option B: Compile Debug APK directly via Gradle
cd android
./gradlew assembleDebug
```

The compiled APK outputs to `android/app/build/outputs/apk/debug/app-debug.apk`.

### 4. Download Pre-Built APK from GitHub Actions

1. Open the [**Actions**](https://github.com/Duwebs/raag-player/actions/workflows/build-apk.yml) tab in `Duwebs/raag-player`.
2. Select the latest successful **Build Raag Player Android APK** workflow run.
3. Download the **`Raag-Player-APK`** artifact (`app-debug.apk`).
