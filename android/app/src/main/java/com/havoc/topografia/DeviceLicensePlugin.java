package com.havoc.topografia;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.UUID;

@CapacitorPlugin(name = "HavocDeviceLicense")
public class DeviceLicensePlugin extends Plugin {
    private static final String PREFS_NAME = "havoc_device_license_prefs";
    private static final String KEY_FALLBACK_DEVICE_ID = "fallback_device_id";
    private static final String KEY_LICENSE_KEY = "license_key";
    private static final String INVALID_EMULATOR_ANDROID_ID = "9774d56d682e549c";

    private SharedPreferences getPrefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private String formatDeviceIdFromSeed(String seed) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(seed.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(16);
            for (int i = 0; i < 8; i++) {
                hex.append(String.format(Locale.US, "%02X", hash[i] & 0xFF));
            }
            return "HVC-" +
                hex.substring(0, 4) + "-" +
                hex.substring(4, 8) + "-" +
                hex.substring(8, 12) + "-" +
                hex.substring(12, 16);
        } catch (NoSuchAlgorithmException e) {
            String raw = UUID.randomUUID().toString().replace("-", "").toUpperCase(Locale.US);
            return "HVC-" +
                raw.substring(0, 4) + "-" +
                raw.substring(4, 8) + "-" +
                raw.substring(8, 12) + "-" +
                raw.substring(12, 16);
        }
    }

    @PluginMethod
    public void getDeviceIdentity(PluginCall call) {
        String androidId = "";
        try {
            String raw = Settings.Secure.getString(
                getContext().getContentResolver(),
                Settings.Secure.ANDROID_ID
            );
            if (raw != null) {
                androidId = raw.trim();
            }
        } catch (Exception ignored) {
            androidId = "";
        }

        String deviceId;
        String source;
        if (!androidId.isEmpty() && !INVALID_EMULATOR_ANDROID_ID.equalsIgnoreCase(androidId)) {
            String hardwareSeed = "HAVOC-ANDROID-HWID-V1:" +
                androidId + "|" +
                Build.BRAND + "|" +
                Build.MANUFACTURER + "|" +
                Build.MODEL + "|" +
                Build.DEVICE + "|" +
                Build.BOARD + "|" +
                Build.HARDWARE;
            deviceId = formatDeviceIdFromSeed(hardwareSeed);
            source = "android_hardware";
        } else {
            SharedPreferences prefs = getPrefs();
            String persisted = prefs.getString(KEY_FALLBACK_DEVICE_ID, "");
            if (persisted == null || persisted.trim().isEmpty()) {
                String fallbackSeed = "HAVOC-ANDROID-FALLBACK-V1:" +
                    UUID.randomUUID().toString() + "|" +
                    Build.FINGERPRINT;
                persisted = formatDeviceIdFromSeed(fallbackSeed);
                prefs.edit().putString(KEY_FALLBACK_DEVICE_ID, persisted).apply();
            }
            deviceId = persisted;
            source = "android_prefs";
        }

        String manufacturer = Build.MANUFACTURER != null ? Build.MANUFACTURER.trim() : "";
        String model = Build.MODEL != null ? Build.MODEL.trim() : "";
        String fullModel = (manufacturer + " " + model).trim();

        JSObject ret = new JSObject();
        ret.put("deviceId", deviceId);
        ret.put("source", source);
        ret.put("model", fullModel);
        call.resolve(ret);
    }

    @PluginMethod
    public void saveLicenseKey(PluginCall call) {
        String key = call.getString("key", "");
        getPrefs().edit().putString(KEY_LICENSE_KEY, key != null ? key : "").apply();
        JSObject ret = new JSObject();
        ret.put("saved", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void loadLicenseKey(PluginCall call) {
        String key = getPrefs().getString(KEY_LICENSE_KEY, "");
        JSObject ret = new JSObject();
        ret.put("key", key != null ? key : "");
        call.resolve(ret);
    }

    @PluginMethod
    public void clearLicenseKey(PluginCall call) {
        getPrefs().edit().remove(KEY_LICENSE_KEY).apply();
        JSObject ret = new JSObject();
        ret.put("cleared", true);
        call.resolve(ret);
    }
}
