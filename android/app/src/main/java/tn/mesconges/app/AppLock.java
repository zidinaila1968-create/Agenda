package tn.mesconges.app;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;

/** Optional lock: the phone's own PIN, pattern, fingerprint or face unlock protects the app. */
final class AppLock {
    private static final String PREFS = "lock";
    private AppLock() {}

    static boolean enabled(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("on", false); }

    private static boolean secure(Context c) {
        KeyguardManager k = (KeyguardManager) c.getSystemService(Context.KEYGUARD_SERVICE);
        return k != null && k.isDeviceSecure();
    }

    static String status(Context c) { return !secure(c) ? "unavailable" : enabled(c) ? "on" : "off"; }

    static boolean set(Context c, boolean on) {
        if (on && !secure(c)) return false;
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("on", on).apply();
        return true;
    }

    /** The system unlock screen, or null when the lock is off or the phone has no screen lock. */
    @SuppressWarnings("deprecation")
    static Intent challenge(Activity a) {
        if (!enabled(a)) return null;
        KeyguardManager k = (KeyguardManager) a.getSystemService(Context.KEYGUARD_SERVICE);
        if (k == null || !k.isDeviceSecure()) return null;
        return k.createConfirmDeviceCredentialIntent(Lang.t(a, "Mes Congés"), Lang.t(a, "Déverrouillez pour ouvrir Mes Congés"));
    }
}
