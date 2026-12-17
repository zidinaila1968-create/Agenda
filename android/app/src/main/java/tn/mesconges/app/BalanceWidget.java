package tn.mesconges.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.res.Resources;
import android.widget.RemoteViews;
import java.util.Locale;
import org.json.JSONException;
import org.json.JSONObject;

/** Home-screen widget with the current balances; the page sends fresh numbers after every change. */
public class BalanceWidget extends AppWidgetProvider {
    private static final String PREFS = "widget";

    static void save(Context c, String json) {
        try { new JSONObject(json); } catch (JSONException e) { return; }
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("data", json).apply();
        AppWidgetManager manager = AppWidgetManager.getInstance(c);
        int[] ids = manager.getAppWidgetIds(new ComponentName(c, BalanceWidget.class));
        if (ids != null && ids.length > 0) update(c, manager, ids);
    }

    @Override public void onUpdate(Context c, AppWidgetManager manager, int[] ids) { update(c, manager, ids); }

    private static String days(double value) {
        if (Double.isNaN(value)) return "—";
        return value == Math.rint(value) ? String.valueOf((long) value) : String.format(Locale.US, "%.1f", value).replace('.', ',');
    }

    static void update(Context c, AppWidgetManager manager, int[] ids) {
        String pkg = c.getPackageName();
        Resources r = c.getResources();
        RemoteViews v = new RemoteViews(pkg, r.getIdentifier("widget_balance", "layout", pkg));
        JSONObject o;
        try { o = new JSONObject(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("data", "{}")); } catch (JSONException e) { o = new JSONObject(); }
        boolean empty = !o.has("comp");
        double comp = o.optDouble("comp", Double.NaN), annual = o.optDouble("annual", Double.NaN);
        v.setTextViewText(r.getIdentifier("w_title", "id", pkg), Lang.t(c, "Mes Congés"));
        v.setTextViewText(r.getIdentifier("w_comp", "id", pkg), days(comp));
        v.setTextViewText(r.getIdentifier("w_annual", "id", pkg), days(annual));
        v.setTextViewText(r.getIdentifier("w_total", "id", pkg), empty ? "—" : days(comp + annual));
        v.setTextViewText(r.getIdentifier("w_comp_label", "id", pkg), Lang.t(c, "Compensatoire"));
        v.setTextViewText(r.getIdentifier("w_annual_label", "id", pkg), Lang.t(c, "Annuel"));
        v.setTextViewText(r.getIdentifier("w_total_label", "id", pkg), Lang.t(c, "Total"));
        String next = o.optString("next", "");
        v.setTextViewText(r.getIdentifier("w_next", "id", pkg), empty ? Lang.t(c, "Ouvrez l’application") : next);
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tap = PendingIntent.getActivity(c, 7, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        v.setOnClickPendingIntent(r.getIdentifier("w_root", "id", pkg), tap);
        manager.updateAppWidget(ids, v);
    }
}
