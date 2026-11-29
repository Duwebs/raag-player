package com.duwebs.raagplayer;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AudioScannerPlugin.class);
        registerPlugin(MediaControlsPlugin.class);
        registerPlugin(RingtonePlugin.class);
        super.onCreate(savedInstanceState);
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
