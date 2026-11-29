package com.duwebs.raagplayer;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;

@CapacitorPlugin(name = "RingtonePlugin")
public class RingtonePlugin extends Plugin {

    @PluginMethod
    public void canWriteSettings(PluginCall call) {
        boolean granted = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            granted = Settings.System.canWrite(getContext());
        }
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    @PluginMethod
    public void openWriteSettings(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Intent intent = new Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open Write Settings: " + e.getMessage());
        }
    }

    @PluginMethod
    public void trimAndSetRingtone(PluginCall call) {
        final Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.System.canWrite(ctx)) {
            call.reject("Modify system settings permission is required.", "WRITE_SETTINGS_REQUIRED");
            return;
        }

        final String filePath = call.getString("filePath", "");
        final String contentUriStr = call.getString("contentUri", "");
        final String audioBase64 = call.getString("audioBase64", "");
        final String rawTitle = call.getString("title", "Custom Ringtone");
        final long startMs = Math.max(0L, Math.round(call.getDouble("startSec", 0.0) * 1000.0));
        final long endMs = Math.max(startMs + 1000L, Math.round(call.getDouble("endSec", 30.0) * 1000.0));

        bridge.execute(() -> {
            File tempTrimFile = null;
            try {
                String safeName = sanitizeTitle(rawTitle);
                String targetExt = null;
                String targetMime = null;
                byte[] wavFallbackBytes = null;

                // 1. Try native frame/container slicing via MediaExtractor when source file exists
                if ((filePath != null && !filePath.isEmpty()) || (contentUriStr != null && !contentUriStr.isEmpty())) {
                    NativeTrimResult trimmed = tryNativeExtractorTrim(ctx, filePath, contentUriStr, startMs, endMs);
                    if (trimmed != null && trimmed.file != null && trimmed.file.exists() && trimmed.file.length() > 256) {
                        tempTrimFile = trimmed.file;
                        targetExt = trimmed.ext;
                        targetMime = trimmed.mime;
                    }
                }

                // 2. Fallback to trimmed WAV bytes from Web Audio API slicer
                if (tempTrimFile == null && audioBase64 != null && !audioBase64.isEmpty()) {
                    wavFallbackBytes = Base64.decode(audioBase64, Base64.DEFAULT);
                    targetExt = ".wav";
                    targetMime = "audio/wav";
                }

                if (tempTrimFile == null && (wavFallbackBytes == null || wavFallbackBytes.length == 0)) {
                    call.reject("Unable to extract audio clip from selected track.", "AUDIO_TRIM_FAILED");
                    return;
                }

                String fileName = "Raag_" + safeName + targetExt;
                Uri insertedUri = saveRingtoneToMediaStore(
                    ctx,
                    fileName,
                    "Raag • " + rawTitle,
                    targetMime,
                    endMs - startMs,
                    tempTrimFile,
                    wavFallbackBytes
                );

                if (insertedUri == null) {
                    call.reject("Failed to register ringtone in MediaStore.", "MEDIASTORE_WRITE_FAILED");
                    return;
                }

                RingtoneManager.setActualDefaultRingtoneUri(ctx, RingtoneManager.TYPE_RINGTONE, insertedUri);

                JSObject res = new JSObject();
                res.put("success", true);
                res.put("fileName", fileName);
                res.put("uri", insertedUri.toString());
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Ringtone export failed: " + e.getMessage(), "EXPORT_ERROR");
            } finally {
                if (tempTrimFile != null && tempTrimFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tempTrimFile.delete();
                }
            }
        });
    }

    private static class NativeTrimResult {
        final File file;
        final String ext;
        final String mime;

        NativeTrimResult(File file, String ext, String mime) {
            this.file = file;
            this.ext = ext;
            this.mime = mime;
        }
    }

    private NativeTrimResult tryNativeExtractorTrim(
        Context ctx,
        String filePath,
        String contentUriStr,
        long startMs,
        long endMs
    ) {
        MediaExtractor extractor = new MediaExtractor();
        try {
            if (filePath != null && !filePath.isEmpty() && new File(filePath).exists()) {
                extractor.setDataSource(filePath);
            } else if (contentUriStr != null && contentUriStr.startsWith("content://")) {
                extractor.setDataSource(ctx, Uri.parse(contentUriStr), null);
            } else {
                return null;
            }

            int audioTrackIdx = -1;
            MediaFormat audioFormat = null;
            String mime = "";
            for (int i = 0; i < extractor.getTrackCount(); i++) {
                MediaFormat fmt = extractor.getTrackFormat(i);
                String m = fmt.getString(MediaFormat.KEY_MIME);
                if (m != null && m.startsWith("audio/")) {
                    audioTrackIdx = i;
                    audioFormat = fmt;
                    mime = m;
                    break;
                }
            }

            if (audioTrackIdx < 0 || audioFormat == null) {
                return null;
            }

            extractor.selectTrack(audioTrackIdx);
            long startUs = startMs * 1000L;
            long endUs = endMs * 1000L;
            extractor.seekTo(startUs, MediaExtractor.SEEK_TO_CLOSEST_SYNC);

            if ("audio/mpeg".equalsIgnoreCase(mime)) {
                File outFile = File.createTempFile("raag_trim_", ".mp3", ctx.getCacheDir());
                ByteBuffer buffer = ByteBuffer.allocate(512 * 1024);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    byte[] scratch = new byte[512 * 1024];
                    while (true) {
                        int sampleSize = extractor.readSampleData(buffer, 0);
                        if (sampleSize < 0) break;
                        long pts = extractor.getSampleTime();
                        if (pts > endUs) break;
                        if (pts >= startUs) {
                            buffer.rewind();
                            buffer.get(scratch, 0, sampleSize);
                            fos.write(scratch, 0, sampleSize);
                        }
                        extractor.advance();
                    }
                    fos.flush();
                }
                return outFile.length() > 512 ? new NativeTrimResult(outFile, ".mp3", "audio/mpeg") : null;
            }

            if ("audio/mp4a-latm".equalsIgnoreCase(mime) || "audio/mp4".equalsIgnoreCase(mime)) {
                File outFile = File.createTempFile("raag_trim_", ".m4a", ctx.getCacheDir());
                MediaMuxer muxer = new MediaMuxer(outFile.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
                try {
                    int muxTrackIdx = muxer.addTrack(audioFormat);
                    muxer.start();
                    ByteBuffer buffer = ByteBuffer.allocate(512 * 1024);
                    MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
                    long basePts = -1L;

                    while (true) {
                        int sampleSize = extractor.readSampleData(buffer, 0);
                        if (sampleSize < 0) break;
                        long pts = extractor.getSampleTime();
                        if (pts > endUs) break;
                        if (pts >= startUs) {
                            if (basePts < 0) basePts = pts;
                            info.offset = 0;
                            info.size = sampleSize;
                            info.presentationTimeUs = Math.max(0L, pts - basePts);
                            info.flags = extractor.getSampleFlags();
                            muxer.writeSampleData(muxTrackIdx, buffer, info);
                        }
                        extractor.advance();
                    }
                    muxer.stop();
                } finally {
                    muxer.release();
                }
                return outFile.length() > 512 ? new NativeTrimResult(outFile, ".m4a", "audio/mp4") : null;
            }
        } catch (Exception ignored) {
        } finally {
            try {
                extractor.release();
            } catch (Exception ignored) {
            }
        }
        return null;
    }

    private Uri saveRingtoneToMediaStore(
        Context ctx,
        String fileName,
        String mediaTitle,
        String mimeType,
        long durationMs,
        File sourceFile,
        byte[] rawBytes
    ) throws Exception {
        ContentResolver resolver = ctx.getContentResolver();
        Uri collection = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
            ? MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
            : MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            Uri inserted = tryInsertAndWriteQ(
                resolver,
                collection,
                fileName,
                mediaTitle,
                mimeType,
                durationMs,
                Environment.DIRECTORY_MUSIC + "/Ringtones",
                sourceFile,
                rawBytes
            );
            if (inserted != null) return inserted;

            // OEM fallback if Music/Ringtones rejects IS_RINGTONE flag under strict Scoped Storage OEM rules
            return tryInsertAndWriteQ(
                resolver,
                collection,
                fileName,
                mediaTitle,
                mimeType,
                durationMs,
                Environment.DIRECTORY_RINGTONES,
                sourceFile,
                rawBytes
            );
        }

        File musicDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC);
        File ringtonesDir = new File(musicDir, "Ringtones");
        if (!ringtonesDir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            ringtonesDir.mkdirs();
        }
        File destFile = new File(ringtonesDir, fileName);
        if (sourceFile != null) {
            copyFileToStream(sourceFile, new FileOutputStream(destFile));
        } else if (rawBytes != null) {
            try (FileOutputStream fos = new FileOutputStream(destFile)) {
                fos.write(rawBytes);
            }
        }

        // Remove stale MediaStore row at identical path if re-exporting same title
        resolver.delete(
            collection,
            MediaStore.MediaColumns.DATA + "=?",
            new String[] { destFile.getAbsolutePath() }
        );

        ContentValues legacyVals = new ContentValues();
        legacyVals.put(MediaStore.MediaColumns.DATA, destFile.getAbsolutePath());
        legacyVals.put(MediaStore.MediaColumns.TITLE, mediaTitle);
        legacyVals.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
        legacyVals.put(MediaStore.MediaColumns.SIZE, destFile.length());
        legacyVals.put(MediaStore.Audio.Media.DURATION, durationMs);
        legacyVals.put(MediaStore.Audio.Media.IS_RINGTONE, true);
        legacyVals.put(MediaStore.Audio.Media.IS_MUSIC, false);
        legacyVals.put(MediaStore.Audio.Media.IS_NOTIFICATION, false);
        legacyVals.put(MediaStore.Audio.Media.IS_ALARM, false);
        return resolver.insert(collection, legacyVals);
    }

    private Uri tryInsertAndWriteQ(
        ContentResolver resolver,
        Uri collection,
        String fileName,
        String mediaTitle,
        String mimeType,
        long durationMs,
        String relativePath,
        File sourceFile,
        byte[] rawBytes
    ) {
        Uri uri = null;
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
            values.put(MediaStore.MediaColumns.TITLE, mediaTitle);
            values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath);
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);
            values.put(MediaStore.Audio.Media.DURATION, durationMs);
            values.put(MediaStore.Audio.Media.IS_RINGTONE, 1);
            values.put(MediaStore.Audio.Media.IS_MUSIC, 0);
            values.put(MediaStore.Audio.Media.IS_NOTIFICATION, 0);
            values.put(MediaStore.Audio.Media.IS_ALARM, 0);

            uri = resolver.insert(collection, values);
            if (uri == null) return null;

            try (OutputStream os = resolver.openOutputStream(uri)) {
                if (os == null) {
                    resolver.delete(uri, null, null);
                    return null;
                }
                if (sourceFile != null) {
                    copyFileToStream(sourceFile, os);
                } else if (rawBytes != null) {
                    os.write(rawBytes);
                }
                os.flush();
            }

            ContentValues doneVals = new ContentValues();
            doneVals.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(uri, doneVals, null, null);
            return uri;
        } catch (Exception e) {
            if (uri != null) {
                try {
                    resolver.delete(uri, null, null);
                } catch (Exception ignored) {
                }
            }
            return null;
        }
    }

    private static void copyFileToStream(File src, OutputStream dst) throws Exception {
        byte[] buf = new byte[16 * 1024];
        try (FileInputStream fis = new FileInputStream(src)) {
            int read;
            while ((read = fis.read(buf)) != -1) {
                dst.write(buf, 0, read);
            }
        } finally {
            dst.close();
        }
    }

    private static String sanitizeTitle(String title) {
        String clean = (title == null ? "Track" : title).replaceAll("[^a-zA-Z0-9._-]+", "_");
        clean = clean.replaceAll("^_+|_+$", "");
        if (clean.isEmpty()) clean = "Track";
        if (clean.length() > 42) clean = clean.substring(0, 42);
        return clean;
    }
}
