package com.oymas.mobile;

import android.app.Activity;
import android.content.Intent;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "OymSync")
public class OymSyncPlugin extends Plugin {

    @PluginMethod
    public void openLoginAndSync(PluginCall call) {
        Intent intent = new Intent(getActivity(), OymLoginActivity.class);
        startActivityForResult(call, intent, "handleLoginResult");
    }

    @ActivityCallback
    private void handleLoginResult(PluginCall call, ActivityResult result) {
        if (call == null) return;

        if (result.getResultCode() != Activity.RESULT_OK) {
            call.reject("CANCELLED");
            return;
        }

        String rawJson = OymSyncHandoff.consumePayload();
        if (rawJson == null || rawJson.isEmpty()) {
            call.reject("NO_PAYLOAD");
            return;
        }

        try {
            JSObject payload = new JSObject(rawJson);
            call.resolve(payload);
        } catch (Exception e) {
            call.reject("INVALID_JSON", e);
        }
    }
}
