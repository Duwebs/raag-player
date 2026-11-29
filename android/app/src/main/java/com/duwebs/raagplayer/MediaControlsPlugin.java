package com.duwebs.raagplayer;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "MediaControls")
public class MediaControlsPlugin extends Plugin {

    private static final String KEY_AUTO_PAUSE_DISCONNECT = "auto_pause_on_disconnect";

    private static volatile MediaControlsPlugin activeInstance = null;
    private static volatile boolean autoPauseOnDisconnectEnabled = true;
    private static volatile String pendingLaunchAction = "";
    private static volatile boolean pendingOpenNowPlaying = false;
    private static final ExecutorService widgetSyncExecutor = Executors.newSingleThreadExecutor();

    private final Map<Integer, String> knownExternalOutputs = new LinkedHashMap<>();
    private AudioManager audioManager;
    private AudioDeviceCallback audioDeviceCallback;

    @Override
    public void load() {
        activeInstance = this;
        super.load();
        Context context = getContext();
        if (context != null) {
            SharedPreferences prefs = context.getSharedPreferences(RaagMusicWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE);
            autoPauseOnDisconnectEnabled = prefs.getBoolean(KEY_AUTO_PAUSE_DISCONNECT, true);
            registerExternalAudioRouteWatcher(context);
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (audioManager != null && audioDeviceCallback != null) {
            try {
                audioManager.unregisterAudioDeviceCallback(audioDeviceCallback);
            } catch (Exception ignored) {
            }
            audioDeviceCallback = null;
        }
        knownExternalOutputs.clear();
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.handleOnDestroy();
    }

    public static boolean shouldAutoPauseOnDisconnect(Context context) {
        if (context != null) {
            try {
                SharedPreferences prefs = context.getSharedPreferences(RaagMusicWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE);
                autoPauseOnDisconnectEnabled = prefs.getBoolean(KEY_AUTO_PAUSE_DISCONNECT, autoPauseOnDisconnectEnabled);
            } catch (Exception ignored) {
            }
        }
        return autoPauseOnDisconnectEnabled;
    }

    private static String classifyExternalRoute(AudioDeviceInfo device) {
        if (device == null || !device.isSink()) return null;
        int type = device.getType();
        if (type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP || type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO) {
            return "bluetooth";
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            && (type == AudioDeviceInfo.TYPE_BLE_HEADSET || type == AudioDeviceInfo.TYPE_BLE_SPEAKER)) {
            return "bluetooth";
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && type == AudioDeviceInfo.TYPE_HEARING_AID) {
            return "bluetooth";
        }
        if (type == AudioDeviceInfo.TYPE_WIRED_HEADSET
            || type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES
            || type == AudioDeviceInfo.TYPE_AUX_LINE
            || type == AudioDeviceInfo.TYPE_USB_DEVICE) {
            return "wired";
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && type == AudioDeviceInfo.TYPE_USB_HEADSET) {
            return "wired";
        }
        return null;
    }

    private void registerExternalAudioRouteWatcher(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
        audioManager = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        if (audioManager == null) return;

        knownExternalOutputs.clear();
        try {
            AudioDeviceInfo[] initialDevices = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS);
            for (AudioDeviceInfo dev : initialDevices) {
                String routeType = classifyExternalRoute(dev);
                if (routeType != null) {
                    knownExternalOutputs.put(dev.getId(), routeType);
                }
            }
        } catch (Exception ignored) {
        }

        audioDeviceCallback = new AudioDeviceCallback() {
            @Override
            public void onAudioDevicesAdded(AudioDeviceInfo[] addedDevices) {
                if (addedDevices == null || addedDevices.length == 0) return;
                boolean hadAnyBefore = !knownExternalOutputs.isEmpty();
                boolean hadBluetoothBefore = knownExternalOutputs.containsValue("bluetooth");
                String detectedRoute = null;
                String detectedName = "";

                for (AudioDeviceInfo dev : addedDevices) {
                    String routeType = classifyExternalRoute(dev);
                    if (routeType == null) continue;
                    int id = dev.getId();
                    if (knownExternalOutputs.containsKey(id)) continue;

                    knownExternalOutputs.put(id, routeType);
                    CharSequence product = dev.getProductName();
                    String nameStr = product != null ? product.toString().trim() : "";

                    if ("bluetooth".equals(routeType) && !hadBluetoothBefore) {
                        detectedRoute = "bluetooth";
                        detectedName = nameStr;
                        hadBluetoothBefore = true;
                        hadAnyBefore = true;
                    } else if (!hadAnyBefore && detectedRoute == null) {
                        detectedRoute = routeType;
                        detectedName = nameStr;
                        hadAnyBefore = true;
                    }
                }

                if (detectedRoute != null) {
                    emitAudioRouteChange(true, detectedRoute, detectedName);
                }
            }

            @Override
            public void onAudioDevicesRemoved(AudioDeviceInfo[] removedDevices) {
                if (removedDevices == null || removedDevices.length == 0) return;
                String removedRoute = null;
                String removedName = "";

                for (AudioDeviceInfo dev : removedDevices) {
                    String previousRoute = knownExternalOutputs.remove(dev.getId());
                    if (previousRoute != null) {
                        removedRoute = previousRoute;
                        CharSequence product = dev.getProductName();
                        removedName = product != null ? product.toString().trim() : "";
                    }
                }

                if (removedRoute != null && knownExternalOutputs.isEmpty()) {
                    emitAudioRouteChange(false, removedRoute, removedName);
                }
            }
        };

        try {
            audioManager.registerAudioDeviceCallback(audioDeviceCallback, new Handler(Looper.getMainLooper()));
        } catch (Exception ignored) {
        }
    }

    private void emitAudioRouteChange(boolean connected, String routeType, String deviceName) {
        if (getBridge() == null) return;
        JSObject payload = new JSObject();
        payload.put("connected", connected);
        payload.put("routeType", routeType);
        payload.put("deviceName", deviceName != null ? deviceName : "");
        try {
            notifyListeners("audioRouteChange", payload, true);
        } catch (Exception ignored) {
        }
    }

    @PluginMethod
    public void setAudioBehaviorPreferences(PluginCall call) {
        boolean autoPause = call.getBoolean("autoPauseOnDisconnect", true);
        autoPauseOnDisconnectEnabled = autoPause;
        Context context = getContext();
        if (context != null) {
            try {
                context
                    .getSharedPreferences(RaagMusicWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .putBoolean(KEY_AUTO_PAUSE_DISCONNECT, autoPause)
                    .apply();
            } catch (Exception ignored) {
            }
        }
        call.resolve();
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
