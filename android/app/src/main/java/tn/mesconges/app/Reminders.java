package tn.mesconges.app;

import android.app.Activity;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Phone notifications planned by the web interface (Sundays, public holidays, expiring balances).
 * The list is stored here so the alarms survive closing the app and rebooting; one alarm points at
 * the next reminder and is re-armed each time it fires.
 */
final class Reminders {
    static final String ACTION = "tn.mesconges.app.REMIND";
    static final String POST = "android.permission.POST_NOTIFICATIONS";
    static final String CHANNEL = "rappels";
    private static final String PREFS = "reminders";
    private static final String ITEMS = "items";
    private static final String SHOWN = "shown";
    private static final String ASKED = "asked";
    private static final int MAX = 100;
    /** A reminder missed while the phone was off is still shown within this delay. */
    private static final long GRACE = 6L * 60 * 60 * 1000;

    private Reminders() {}

    static final class Item { String key; String title; String text; long at; }

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    /** Validate and store the list sent by JavaScript; false (nothing changed) when malformed. */
    static boolean save(Context c, String json) {
        if (parse(json) == null) return false;
        prefs(c).edit().putString(ITEMS, json).apply();
        schedule(c);
        return true;
    }

    static List<Item> parse(String json) {
        if (json == null || json.length() > 200000) return null;
        try {
            JSONArray array = new JSONArray(json);
            if (array.length() > MAX) return null;
            List<Item> out = new ArrayList<Item>();
            for (int i = 0; i < array.length(); i++) {
                JSONObject o = array.getJSONObject(i);
                String key = o.getString("key"), date = o.getString("date"), title = o.getString("title"), text = o.getString("text");
                int hour = o.getInt("hour"), minute = o.optInt("minute", 0);
                if (key.length() == 0 || key.length() > 80 || title.length() > 120 || text.length() > 400) return null;
                if (!date.matches("\\d{4}-\\d{2}-\\d{2}") || hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
                Calendar cal = Calendar.getInstance();
                cal.clear();
                cal.set(Integer.parseInt(date.substring(0, 4)), Integer.parseInt(date.substring(5, 7)) - 1, Integer.parseInt(date.substring(8, 10)), hour, minute, 0);
                Item item = new Item();
                item.key = key; item.title = title; item.text = text; item.at = cal.getTimeInMillis();
                out.add(item);
            }
            return out;
        } catch (JSONException ex) {
            return null;
        } catch (NumberFormatException ex) {
            return null;
        }
    }

    private static List<Item> stored(Context c) {
        List<Item> items = parse(prefs(c).getString(ITEMS, "[]"));
        return items == null ? new ArrayList<Item>() : items;
    }

    private static PendingIntent alarm(Context c) {
        Intent intent = new Intent(c, ReminderReceiver.class).setAction(ACTION);
        return PendingIntent.getBroadcast(c, 1, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Arm one alarm for the next reminder not shown yet, or cancel it. */
    static void schedule(Context c) {
        Set<String> shown = prefs(c).getStringSet(SHOWN, new HashSet<String>());
        long now = System.currentTimeMillis(), next = Long.MAX_VALUE;
        for (Item item : stored(c)) if (item.at > now && item.at < next && !shown.contains(item.key)) next = item.at;
        AlarmManager manager = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (manager == null) return;
        PendingIntent intent = alarm(c);
        if (next == Long.MAX_VALUE) manager.cancel(intent);
        else manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, intent);
    }

    /** Show the reminders which are due (and not older than GRACE); returns how many were shown. */
    static int showDue(Context c) {
        SharedPreferences p = prefs(c);
        Set<String> shown = new HashSet<String>(p.getStringSet(SHOWN, new HashSet<String>()));
        Set<String> keys = new HashSet<String>();
        long now = System.currentTimeMillis();
        int count = 0;
        for (Item item : stored(c)) {
            keys.add(item.key);
            if (item.at <= now + 60000 && item.at >= now - GRACE && !shown.contains(item.key) && notify(c, item)) {
                shown.add(item.key);
                count++;
            }
        }
        shown.retainAll(keys);
        p.edit().putStringSet(SHOWN, shown).apply();
        return count;
    }

    /** Update the channel name shown in the Android settings after a language change (allowed by Android). */
    static void renameChannel(Context c) {
        NotificationManager manager = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null || manager.getNotificationChannel(CHANNEL) == null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL, Lang.t(c, "Rappels"), NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription(Lang.t(c, "Dimanches, jours fériés et congés qui expirent"));
        manager.createNotificationChannel(channel);
    }

    private static boolean notify(Context c, Item item) {
        NotificationManager manager = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null || !manager.areNotificationsEnabled()) return false;
        if (manager.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, Lang.t(c, "Rappels"), NotificationManager.IMPORTANCE_DEFAULT);
            channel.setDescription(Lang.t(c, "Dimanches, jours fériés et congés qui expirent"));
            manager.createNotificationChannel(channel);
        }
        Intent open = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        if (open == null) open = new Intent(c, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent tap = PendingIntent.getActivity(c, 2, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        int icon = c.getResources().getIdentifier("ic_notify", "drawable", c.getPackageName());
        if (icon == 0) icon = c.getApplicationInfo().icon;
        Notification notification = new Notification.Builder(c, CHANNEL)
            .setSmallIcon(icon)
            .setContentTitle(item.title)
            .setContentText(item.text)
            .setStyle(new Notification.BigTextStyle().bigText(item.text))
            .setColor(0xFF4F7656)
            .setContentIntent(tap)
            .setAutoCancel(true)
            .build();
        try {
            manager.notify(item.key.hashCode(), notification);
            return true;
        } catch (SecurityException ex) {
            return false;
        }
    }

    /** "granted", "ask" (the Android 13+ dialog can be shown) or "blocked" (system settings only). */
    static String status(Activity activity) {
        NotificationManager manager = (NotificationManager) activity.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null && manager.areNotificationsEnabled()) return "granted";
        if (Build.VERSION.SDK_INT >= 33 && activity.checkSelfPermission(POST) != PackageManager.PERMISSION_GRANTED) {
            boolean asked = prefs(activity).getBoolean(ASKED, false);
            if (!asked || activity.shouldShowRequestPermissionRationale(POST)) return "ask";
        }
        return "blocked";
    }

    static void markAsked(Context c) { prefs(c).edit().putBoolean(ASKED, true).apply(); }
}
