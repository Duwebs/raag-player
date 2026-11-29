package com.duwebs.raagplayer;

import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "MediaControls")
public class MediaControlsPlugin extends Plugin {

    private static volatile MediaControlsPlugin activeInstance = null;
    private static volatile String pendingLaunchAction = "";
    private static volatile boolean pendingOpenNowPlaying = false;
    private static final ExecutorService widgetSyncExecutor = Executors.newSingleThreadExecutor();

    @Override
    public void load() {
        activeInstance = this;
        super.load();
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.handleOnDestroy();
    }

    public static boolean isBridgeReady() {
        MediaControlsPlugin instance = activeInstance;
        return instance != null && instance.getBridge() != null;
    }

    public static void setPendingLaunchAction(String action, boolean openNowPlaying) {
        pendingLaunchAction = action != null ? action : "";
        pendingOpenNowPlaying = openNowPlaying;
    }

    public static void emitMediaAction(String action, double positionSeconds) {
        MediaControlsPlugin instance = activeInstance;
        if (instance == null || instance.getBridge() == null) {
            return;
        }
        JSObject payload = new JSObject();
        payload.put("action", action);
        if ("seek".equals(action)) {
            payload.put("position", positionSeconds);
        }
        try {
            instance.notifyListeners("mediaAction", payload, true);
        } catch (Exception ignored) {
        }
    }

    @PluginMethod
    public void consumePendingLaunchAction(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("action", pendingLaunchAction);
        ret.put("openNowPlaying", pendingOpenNowPlaying);
        pendingLaunchAction = "";
        pendingOpenNowPlaying = false;
        call.resolve(ret);
    }

    @PluginMethod
    public void updateMetadata(PluginCall call) {
        final Context context = getContext();
        String title = call.getString("title", "Raag Player");
        String artist = call.getString("artist", "Unknown Artist");
        String album = call.getString("album", "Raag Player");
        double durationSec = call.getDouble("duration", 0.0);
        String artwork = call.getString("artwork", "");
        String filePath = call.getString("filePath", "");

        long durationMs = durationSec > 0 ? Math.round(durationSec * 1000.0) : 0L;
        MediaPlaybackService.pendingArtworkSource = artwork != null ? artwork : "";

        MediaPlaybackService running = MediaPlaybackService.activeServiceInstance;
        if (running != null) {
            running.applyMetadata(title, artist, album, durationMs, MediaPlaybackService.pendingArtworkSource, filePath);
            call.resolve();
            return;
        }

        // Sync Home Screen Widget cleanly even when paused before foreground service startup
        final String artCopy = MediaPlaybackService.pendingArtworkSource;
        widgetSyncExecutor.execute(() -> {
            Bitmap bmp = MediaPlaybackService.decodeArtworkBitmap(context, artCopy, filePath);
            boolean currentlyPlaying = context
                .getSharedPreferences(RaagMusicWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE)
                .getBoolean(RaagMusicWidgetProvider.KEY_IS_PLAYING, false);
            RaagMusicWidgetProvider.saveStateAndUpdate(context, title, artist, currentlyPlaying, bmp, true);
        });

        try {
            Intent intent = new Intent(context, MediaPlaybackService.class);
            intent.setAction(MediaPlaybackService.ACTION_UPDATE_METADATA);
            intent.putExtra(MediaPlaybackService.EXTRA_TITLE, title);
            intent.putExtra(MediaPlaybackService.EXTRA_ARTIST, artist);
            intent.putExtra(MediaPlaybackService.EXTRA_ALBUM, album);
            intent.putExtra(MediaPlaybackService.EXTRA_DURATION_MS, durationMs);
            intent.putExtra(MediaPlaybackService.EXTRA_FILE_PATH, filePath);
            ContextCompat.startForegroundService(context, intent);
        } catch (Exception ignored) {
            // Widget already synced above even if background foreground-service launch is deferred
        }
        call.resolve();
    }

    @PluginMethod
    public void updatePlaybackState(PluginCall call) {
        Context context = getContext();
        boolean isPlaying = call.getBoolean("isPlaying", false);
        double positionSec = call.getDouble("position", 0.0);
        double durationSec = call.getDouble("duration", 0.0);
        float playbackRate = call.getFloat("playbackRate", 1.0f);

        long positionMs = positionSec >= 0 ? Math.round(positionSec * 1000.0) : 0L;
        long durationMs = durationSec > 0 ? Math.round(durationSec * 1000.0) : 0L;

        MediaPlaybackService running = MediaPlaybackService.activeServiceInstance;
        if (running != null) {
            running.applyPlaybackState(isPlaying, positionMs, durationMs, playbackRate);
            call.resolve();
            return;
        }

        RaagMusicWidgetProvider.savePlayingFlagAndUpdate(context, isPlaying);

        if (!isPlaying) {
            call.resolve();
            return;
        }

        try {
            Intent intent = new Intent(context, MediaPlaybackService.class);
            intent.setAction(MediaPlaybackService.ACTION_UPDATE_STATE);
            intent.putExtra(MediaPlaybackService.EXTRA_IS_PLAYING, isPlaying);
            intent.putExtra(MediaPlaybackService.EXTRA_POSITION_MS, positionMs);
            intent.putExtra(MediaPlaybackService.EXTRA_DURATION_MS, durationMs);
            intent.putExtra(MediaPlaybackService.EXTRA_PLAYBACK_RATE, playbackRate);
            ContextCompat.startForegroundService(context, intent);
        } catch (Exception e) {
            call.reject("Failed to update playback state: " + e.getMessage());
            return;
        }
        call.resolve();
    }

    @PluginMethod
    public void stopService(PluginCall call) {
        RaagMusicWidgetProvider.savePlayingFlagAndUpdate(getContext(), false);
        try {
            Context context = getContext();
            Intent intent = new Intent(context, MediaPlaybackService.class);
            intent.setAction(MediaPlaybackService.ACTION_STOP);
            context.startService(intent);
        } catch (Exception ignored) {
        }
        call.resolve();
    }
}
