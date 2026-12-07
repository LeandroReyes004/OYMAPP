package com.oymas.mobile;

/**
 * In-memory handoff for large synced HTML payloads between OymLoginActivity and OymSyncPlugin,
 * avoiding Android Binder TransactionTooLargeException limits on Intent extras.
 */
public final class OymSyncHandoff {
    private static volatile String pendingJson = null;

    private OymSyncHandoff() {}

    public static void setPayload(String json) {
        pendingJson = json;
    }

    public static String consumePayload() {
        String value = pendingJson;
        pendingJson = null;
        return value;
    }
}
