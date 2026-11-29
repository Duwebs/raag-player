package com.duwebs.raagplayer;

import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Bundle;
import android.view.Window;
import android.webkit.PermissionRequest;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AudioScannerPlugin.class);
        registerPlugin(MediaControlsPlugin.class);
        registerPlugin(RingtonePlugin.class);
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        if (window != null) {
            WindowCompat.setDecorFitsSystemWindows(window, false);
            window.setStatusBarColor(Color.TRANSPARENT);
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
            if (controller != null) {
                controller.setAppearanceLightStatusBars(true);
            }
        }

        // Grant WebView audio capture so Web Speech Recognition works inside Capacitor APK
        if (this.bridge != null) {
            this.bridge.getWebView().setWebChromeClient(new BridgeWebChromeClient(this.bridge) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    if (request == null) return;
                    String[] resources = request.getResources();
                    for (String resource : resources) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) {
                            if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)
                                    == PackageManager.PERMISSION_GRANTED) {
                                request.grant(request.getResources());
                                return;
                            }
                        }
                    }
                    super.onPermissionRequest(request);
                }
            });
        }

        handleWidgetLaunchIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleWidgetLaunchIntent(intent);
    }

    private void handleWidgetLaunchIntent(Intent intent) {
        if (intent == null) return;
        boolean openNowPlaying = intent.getBooleanExtra("openNowPlaying", false);
        String widgetAction = intent.getStringExtra("widgetAction");
        if (!openNowPlaying && (widgetAction == null || widgetAction.isEmpty())) {
            return;
        }

        MediaControlsPlugin.setPendingLaunchAction(widgetAction, openNowPlaying);
        if (this.bridge != null) {
            String safeAction = widgetAction != null ? widgetAction : "";
            this.bridge.triggerWindowJSEvent(
                "raagWidgetLaunch",
                "{ \"openNowPlaying\": " + openNowPlaying + ", \"action\": \"" + safeAction + "\" }"
            );
        }
        intent.removeExtra("openNowPlaying");
        intent.removeExtra("widgetAction");
    }
}
