package com.duwebs.raagplayer;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.graphics.RectF;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;

import java.io.File;
import java.io.FileOutputStream;

public class RaagMusicWidgetProvider extends AppWidgetProvider {

    public static final String PREFS_NAME = "raag_widget_prefs";
    public static final String KEY_TITLE = "title";
    public static final String KEY_ARTIST = "artist";
    public static final String KEY_IS_PLAYING = "isPlaying";
    public static final String KEY_HAS_CUSTOM_ART = "hasCustomArt";

    public static final String ACTION_WIDGET_PLAY_PAUSE = "com.duwebs.raagplayer.ACTION_WIDGET_PLAY_PAUSE";
    public static final String ACTION_WIDGET_NEXT = "com.duwebs.raagplayer.ACTION_WIDGET_NEXT";
    public static final String ACTION_WIDGET_PREV = "com.duwebs.raagplayer.ACTION_WIDGET_PREV";

    private static final String WIDGET_ART_FILENAME = "raag_widget_art.png";

    public static void saveStateAndUpdate(
        Context context,
        @Nullable String title,
        @Nullable String artist,
        boolean isPlaying,
        @Nullable Bitmap artworkBitmap,
        boolean updateArtwork
    ) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor editor = prefs.edit();

        if (title != null && !title.trim().isEmpty()) {
            editor.putString(KEY_TITLE, title);
        }
        if (artist != null && !artist.trim().isEmpty()) {
            editor.putString(KEY_ARTIST, artist);
        }
        editor.putBoolean(KEY_IS_PLAYING, isPlaying);

        if (updateArtwork) {
            File artFile = new File(context.getCacheDir(), WIDGET_ART_FILENAME);
            if (artworkBitmap != null && !artworkBitmap.isRecycled()) {
                Bitmap rounded = createRoundedSquareBitmap(artworkBitmap, 192, 28f);
                if (rounded != null) {
                    try (FileOutputStream fos = new FileOutputStream(artFile)) {
                        rounded.compress(Bitmap.CompressFormat.PNG, 95, fos);
                        editor.putBoolean(KEY_HAS_CUSTOM_ART, true);
                    } catch (Exception ignored) {
                        editor.putBoolean(KEY_HAS_CUSTOM_ART, false);
                    } finally {
                        if (rounded != artworkBitmap) {
                            rounded.recycle();
                        }
                    }
                } else {
                    editor.putBoolean(KEY_HAS_CUSTOM_ART, false);
                }
            } else {
                if (artFile.exists()) {
                    // Remove stale artwork so fallback Stag Play emblem renders
                    //noinspection ResultOfMethodCallIgnored
                    artFile.delete();
                }
                editor.putBoolean(KEY_HAS_CUSTOM_ART, false);
            }
        }

        editor.apply();
        updateAllWidgets(context);
    }

    public static void savePlayingFlagAndUpdate(Context context, boolean isPlaying) {
        if (context == null) return;
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_IS_PLAYING, isPlaying)
            .apply();
        updateAllWidgets(context);
    }

    public static void updateAllWidgets(Context context) {
        if (context == null) return;
        try {
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            ComponentName component = new ComponentName(context, RaagMusicWidgetProvider.class);
            int[] ids = manager.getAppWidgetIds(component);
            if (ids != null && ids.length > 0) {
                for (int id : ids) {
                    updateSingleWidget(context, manager, id);
                }
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateSingleWidget(context, appWidgetManager, appWidgetId);
        }
    }

    @Override
    public void onAppWidgetOptionsChanged(
        Context context,
        AppWidgetManager appWidgetManager,
        int appWidgetId,
        Bundle newOptions
    ) {
        updateSingleWidget(context, appWidgetManager, appWidgetId);
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();

        if (ACTION_WIDGET_PLAY_PAUSE.equals(action)) {
            dispatchControlAction(context, MediaPlaybackService.ACTION_PLAY_PAUSE, "play");
        } else if (ACTION_WIDGET_NEXT.equals(action)) {
            dispatchControlAction(context, MediaPlaybackService.ACTION_NEXT, "next");
        } else if (ACTION_WIDGET_PREV.equals(action)) {
            dispatchControlAction(context, MediaPlaybackService.ACTION_PREV, "prev");
        }
    }

    private void dispatchControlAction(Context context, String serviceAction, String jsAction) {
        boolean serviceRunning = MediaPlaybackService.activeServiceInstance != null;
        boolean webBridgeAlive = MediaControlsPlugin.isBridgeReady();

        if (serviceRunning) {
            try {
                Intent svcIntent = new Intent(context, MediaPlaybackService.class);
                svcIntent.setAction(serviceAction);
                ContextCompat.startForegroundService(context, svcIntent);
                return;
            } catch (Exception ignored) {
            }
        }

        if (webBridgeAlive) {
            if ("play".equals(jsAction)) {
                boolean currentPlaying = context
                    .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    .getBoolean(KEY_IS_PLAYING, false);
                String toggleAction = currentPlaying ? "pause" : "play";
                savePlayingFlagAndUpdate(context, !currentPlaying);
                MediaControlsPlugin.emitMediaAction(toggleAction, 0);
            } else {
                MediaControlsPlugin.emitMediaAction(jsAction, 0);
            }
            return;
        }

        // App process is closed: queue widget command and launch MainActivity directly into Now Playing
        MediaControlsPlugin.setPendingLaunchAction(jsAction, true);
        Intent launch = new Intent(context, MainActivity.class);
        launch.setAction("com.duwebs.raagplayer.WIDGET_LAUNCH_" + jsAction.toUpperCase());
        launch.putExtra("openNowPlaying", true);
        launch.putExtra("widgetAction", jsAction);
        launch.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        try {
            context.startActivity(launch);
        } catch (Exception ignored) {
        }
    }

    private static void updateSingleWidget(
        Context context,
        AppWidgetManager appWidgetManager,
        int appWidgetId
    ) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String title = prefs.getString(KEY_TITLE, "Raag Player");
        String artist = prefs.getString(KEY_ARTIST, "Tap to open & play");
        boolean isPlaying = prefs.getBoolean(KEY_IS_PLAYING, false);
        boolean hasCustomArt = prefs.getBoolean(KEY_HAS_CUSTOM_ART, false);

        Bundle options = appWidgetManager.getAppWidgetOptions(appWidgetId);
        int minHeight = options != null ? options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 64) : 64;
        boolean isExpandedCard = minHeight >= 108;

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_raag_player);
        views.setTextViewText(R.id.widget_title, title);
        views.setTextViewText(R.id.widget_artist, artist);

        views.setViewVisibility(R.id.widget_badge_expanded, isExpandedCard ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_expanded_footer, isExpandedCard ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_compact_controls, isExpandedCard ? View.GONE : View.VISIBLE);

        if (isExpandedCard) {
            views.setTextViewText(
                R.id.widget_badge_expanded,
                isPlaying ? "NOW PLAYING" : "RAAG PLAYER"
            );
        }

        int playPauseDrawable = isPlaying ? R.drawable.ic_media_pause : R.drawable.ic_media_play;
        views.setImageViewResource(R.id.widget_play_pause_compact, playPauseDrawable);
        views.setImageViewResource(R.id.widget_play_pause_expanded, playPauseDrawable);

        Bitmap artBmp = null;
        if (hasCustomArt) {
            File artFile = new File(context.getCacheDir(), WIDGET_ART_FILENAME);
            if (artFile.exists()) {
                try {
                    artBmp = BitmapFactory.decodeFile(artFile.getAbsolutePath());
                } catch (Exception ignored) {
                    artBmp = null;
                }
            }
        }
        if (artBmp != null) {
            views.setImageViewBitmap(R.id.widget_art, artBmp);
        } else {
            views.setImageViewResource(R.id.widget_art, R.mipmap.ic_launcher);
        }

        // Open directly to Now Playing on artwork/title tap
        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setAction("com.duwebs.raagplayer.OPEN_NOW_PLAYING");
        openIntent.putExtra("openNowPlaying", true);
        openIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        PendingIntent openPendingIntent = PendingIntent.getActivity(
            context,
            200,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_open_area, openPendingIntent);

        PendingIntent prevPi = createWidgetBroadcastIntent(context, ACTION_WIDGET_PREV, 201);
        PendingIntent playPausePi = createWidgetBroadcastIntent(context, ACTION_WIDGET_PLAY_PAUSE, 202);
        PendingIntent nextPi = createWidgetBroadcastIntent(context, ACTION_WIDGET_NEXT, 203);

        views.setOnClickPendingIntent(R.id.widget_prev_compact, prevPi);
        views.setOnClickPendingIntent(R.id.widget_play_pause_compact, playPausePi);
        views.setOnClickPendingIntent(R.id.widget_next_compact, nextPi);

        views.setOnClickPendingIntent(R.id.widget_prev_expanded, prevPi);
        views.setOnClickPendingIntent(R.id.widget_play_pause_expanded, playPausePi);
        views.setOnClickPendingIntent(R.id.widget_next_expanded, nextPi);

        appWidgetManager.updateAppWidget(appWidgetId, views);
    }

    private static PendingIntent createWidgetBroadcastIntent(
        Context context,
        String action,
        int requestCode
    ) {
        Intent intent = new Intent(context, RaagMusicWidgetProvider.class);
        intent.setAction(action);
        return PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    @Nullable
    private static Bitmap createRoundedSquareBitmap(Bitmap src, int sizePx, float radiusPx) {
        try {
            int w = src.getWidth();
            int h = src.getHeight();
            if (w <= 0 || h <= 0) return null;

            int minDim = Math.min(w, h);
            int cropX = (w - minDim) / 2;
            int cropY = (h - minDim) / 2;

            Bitmap output = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(output);
            Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            RectF destRect = new RectF(0, 0, sizePx, sizePx);

            canvas.drawARGB(0, 0, 0, 0);
            canvas.drawRoundRect(destRect, radiusPx, radiusPx, paint);

            paint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
            Rect srcRect = new Rect(cropX, cropY, cropX + minDim, cropY + minDim);
            canvas.drawBitmap(src, srcRect, destRect, paint);
            return output;
        } catch (Exception e) {
            return null;
        }
    }
}
