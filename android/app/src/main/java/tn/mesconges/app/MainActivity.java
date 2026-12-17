package tn.mesconges.app;

import android.accounts.AccountManager;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.DialogInterface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Color;
import android.view.View;
import android.view.Window;
import android.print.PrintManager;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import android.view.ViewGroup;
import android.util.Base64;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** Application shell. Only bundled content may access the native bridge (exports and Google Drive backup). */
public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final int PICK_FILE = 91;
    private static final int CREATE_BACKUP = 92;
    private static final int CHOOSE_ACCOUNT = 93;
    private static final int NOTIFY_PERMISSION = 94;
    private static final int UNLOCK = 95;
    /** The lock comes back after one minute in the background. */
    private static final long LOCK_AFTER_MS = 60_000L;
    private boolean unlocked = false;
    private boolean challenging = false;
    private boolean internalLaunch = false;
    private long stoppedAt = 0L;
    private String pendingNotify;
    private GoogleDrive drive;
    private String pendingGoogle;
    private WebView view;
    private ValueCallback<Uri[]> fileCallback;
    private PendingExport.Handle pendingBackup;
    private static final String PENDING_NAME = "pending_export_name";
    private static final String PENDING_LENGTH = "pending_export_length";
    private static final String PENDING_HASH = "pending_export_hash";

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (state != null && state.containsKey(PENDING_NAME)) {
            pendingBackup = new PendingExport.Handle(state.getString(PENDING_NAME), state.getInt(PENDING_LENGTH, -1), state.getByteArray(PENDING_HASH));
        }
        PendingExport.removeExpired(getFilesDir(), pendingBackup, System.currentTimeMillis());
        drive = new GoogleDrive(this);
        view = new WebView(this);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true); // required for the Android document picker
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        view.addJavascriptInterface(new BackupBridge(), "MesCongesAndroid");
        applyBars((getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES);
        view.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView webView, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!"https".equals(uri.getScheme()) || !HOST.equals(uri.getHost())) return blocked();
                String path = uri.getPath();
                if (path == null || path.equals("/")) path = "/index.html";
                if (path.contains("..") || path.indexOf('\\') >= 0) return blocked();
                try {
                    InputStream in = getAssets().open("web" + path);
                    String mime = path.endsWith(".html") ? "text/html" : path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : path.endsWith(".svg") ? "image/svg+xml" : path.endsWith(".json") || path.endsWith(".webmanifest") ? "application/json" : "application/octet-stream";
                    return new WebResourceResponse(mime, "UTF-8", in);
                } catch (IOException ex) { return blocked(); }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView webView, WebResourceRequest request) {
                Uri uri = request.getUrl();
                return !"https".equals(uri.getScheme()) || !HOST.equals(uri.getHost());
            }
        });
        view.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onJsConfirm(WebView webView, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MainActivity.this).setMessage(message)
                    .setPositiveButton(Lang.t(MainActivity.this, "Confirmer"), new DialogInterface.OnClickListener() { public void onClick(DialogInterface dialog, int which) { result.confirm(); } })
                    .setNegativeButton(Lang.t(MainActivity.this, "Annuler"), new DialogInterface.OnClickListener() { public void onClick(DialogInterface dialog, int which) { result.cancel(); } })
                    .setOnCancelListener(new DialogInterface.OnCancelListener() { public void onCancel(DialogInterface dialog) { result.cancel(); } }).show();
                return true;
            }
            @Override public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    intent.setType("application/json");
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    startActivityForResult(intent, PICK_FILE);
                    return true;
                } catch (Exception ex) {
                    fileCallback = null;
                    callback.onReceiveValue(null);
                    Toast.makeText(MainActivity.this, Lang.t(MainActivity.this, "Impossible d’ouvrir le sélecteur de fichiers."), Toast.LENGTH_LONG).show();
                    return true;
                }
            }
        });
        setContentView(view);
        view.loadUrl("https://" + HOST + "/index.html");
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode != NOTIFY_PERMISSION || pendingNotify == null) return;
        String id = pendingNotify;
        pendingNotify = null;
        reply.send(id, 200, Reminders.status(this), null);
        Reminders.schedule(getApplicationContext());
    }

    /** Deliver a native result to the page; a result for a destroyed WebView is dropped. */
    private final GoogleDrive.Reply reply = new GoogleDrive.Reply() {
        public void send(final String id, final int status, final String body, final String error) {
            runOnUiThread(new Runnable() { public void run() {
                WebView target = view;
                if (target == null) return;
                target.evaluateJavascript("window.__mesCongesNative&&window.__mesCongesNative.resolve(" + js(id) + "," + status + "," + js(body) + "," + (error == null ? "null" : js(error)) + ")", null);
            }});
        }
    };

    private static String js(String value) {
        String quoted = JSONObject.quote(value == null ? "" : value);
        return quoted.replace(String.valueOf((char) 0x2028), "\\u2028").replace(String.valueOf((char) 0x2029), "\\u2029");
    }

    private WebResourceResponse blocked() {
        return new WebResourceResponse("text/plain", "UTF-8", null);
    }

    private final class BackupBridge {
        @JavascriptInterface public void saveBackup(final String json) {
            createDocument(json == null ? null : json.getBytes(StandardCharsets.UTF_8), "application/json", "mes-conges-sauvegarde.json");
        }
        @JavascriptInterface public void saveReport(final String csv) {
            createDocument(csv == null ? null : csv.getBytes(StandardCharsets.UTF_8), "text/csv", "mes-conges-rapport.csv");
        }
        @JavascriptInterface public void saveExcel(final String encoded) {
            if (encoded == null || encoded.length() > 5000000) {
                runOnUiThread(new Runnable() { public void run() { Toast.makeText(MainActivity.this, Lang.t(MainActivity.this, "Document trop volumineux."), Toast.LENGTH_LONG).show(); }});
                return;
            }
            try {
                createDocument(Base64.decode(encoded, Base64.NO_WRAP), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "mes-conges-rapport.xlsx");
            } catch (IllegalArgumentException ex) {
                runOnUiThread(new Runnable() { public void run() { Toast.makeText(MainActivity.this, Lang.t(MainActivity.this, "Document Excel invalide."), Toast.LENGTH_LONG).show(); }});
            }
        }
        @JavascriptInterface public String googleAccount() { return drive.account(); }
        @JavascriptInterface public boolean nightMode() {
            return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        }
        @JavascriptInterface public void setTheme(final boolean dark) {
            runOnUiThread(new Runnable() { public void run() { applyBars(dark); } });
        }
        @JavascriptInterface public void setWidget(String json) { BalanceWidget.save(getApplicationContext(), json); }
        @JavascriptInterface public String appLockStatus() { return AppLock.status(MainActivity.this); }
        @JavascriptInterface public boolean setAppLock(boolean enabled) { return AppLock.set(MainActivity.this, enabled); }
        @JavascriptInterface public void setLanguage(String lang) { Lang.set(getApplicationContext(), lang); Reminders.renameChannel(getApplicationContext()); }
        @JavascriptInterface public void connectGoogle(final String id) {
            runOnUiThread(new Runnable() { public void run() {
                if (pendingGoogle != null) reply.send(pendingGoogle, 0, "", "cancelled");
                pendingGoogle = id;
                try {
                    startActivityForResult(GoogleDrive.chooserIntent(drive.account()), CHOOSE_ACCOUNT);
                } catch (Exception ex) {
                    pendingGoogle = null;
                    reply.send(id, 0, "", "unavailable");
                }
            }});
        }
        @JavascriptInterface public void disconnectGoogle() { drive.disconnect(); }
        @JavascriptInterface public String appVersion() {
            try {
                android.content.pm.PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
                return info.versionCode + "|" + (info.versionName == null ? "" : info.versionName);
            } catch (Exception ex) {
                return "";
            }
        }
        @JavascriptInterface public void checkUpdate(String id) { Updates.check(id, reply); }
        @JavascriptInterface public void fetchHolidays(String id) { Updates.holidays(id, reply); }
        @JavascriptInterface public String notificationStatus() { return Reminders.status(MainActivity.this); }
        @JavascriptInterface public boolean setReminders(String json) { return Reminders.save(getApplicationContext(), json); }
        @JavascriptInterface public void requestNotifications(final String id) {
            runOnUiThread(new Runnable() { public void run() {
                if (Build.VERSION.SDK_INT >= 33 && "ask".equals(Reminders.status(MainActivity.this))) {
                    if (pendingNotify != null) reply.send(pendingNotify, 200, Reminders.status(MainActivity.this), null);
                    pendingNotify = id;
                    Reminders.markAsked(MainActivity.this);
                    requestPermissions(new String[] { Reminders.POST }, NOTIFY_PERMISSION);
                } else {
                    reply.send(id, 200, Reminders.status(MainActivity.this), null);
                }
            }});
        }
        @JavascriptInterface public void openNotificationSettings() {
            runOnUiThread(new Runnable() { public void run() {
                try {
                    startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
                } catch (Exception ex) {
                    try {
                        startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
                    } catch (Exception ignored) {
                        Toast.makeText(MainActivity.this, Lang.t(MainActivity.this, "Réglages indisponibles."), Toast.LENGTH_LONG).show();
                    }
                }
            }});
        }
        @JavascriptInterface public void openRelease(final String url) {
            if (!Updates.allowedPage(url)) return;
            runOnUiThread(new Runnable() { public void run() {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                } catch (Exception ex) {
                    Toast.makeText(MainActivity.this, Lang.t(MainActivity.this, "Aucun navigateur disponible."), Toast.LENGTH_LONG).show();
                }
            }});
        }
        @JavascriptInterface public void driveRequest(String id, String method, String url, String contentType, String body) {
            drive.request(id, method, url, contentType, body, reply);
        }
        @JavascriptInterface public void printReport() {
            runOnUiThread(new Runnable() { public void run() {
                try {
                    PrintManager manager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                    if (manager == null) throw new IllegalStateException("Service d’impression indisponible");
                    manager.print("Rapport Mes Congés", view.createPrintDocumentAdapter("Rapport Mes Congés"), null);
                } catch (Exception ex) { Toast.makeText(MainActivity.this, Lang.t(MainActivity.this, "Impression indisponible sur cet appareil."), Toast.LENGTH_LONG).show(); }
            }});
        }
        private void createDocument(final byte[] content, final String mime, final String filename) {
            runOnUiThread(new Runnable() { public void run() {
                if (content == null || content.length > 5000000) { Toast.makeText(MainActivity.this, Lang.t(MainActivity.this, "Document trop volumineux."), Toast.LENGTH_LONG).show(); return; }
                if (pendingBackup != null) { Toast.makeText(MainActivity.this, Lang.t(MainActivity.this, "Un enregistrement est déjà en cours."), Toast.LENGTH_LONG).show(); return; }
                try {
                    pendingBackup = PendingExport.stage(getFilesDir(), content);
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.setType(mime);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.putExtra(Intent.EXTRA_TITLE, filename);
                    startActivityForResult(intent, CREATE_BACKUP);
                } catch (Exception ex) {
                    PendingExport.remove(getFilesDir(), pendingBackup);
                    pendingBackup = null;
                    Toast.makeText(MainActivity.this, Lang.t(MainActivity.this, "Impossible de préparer l’enregistrement. Les données locales sont conservées."), Toast.LENGTH_LONG).show();
                }
            }});
        }
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (pendingBackup != null) {
            state.putString(PENDING_NAME, pendingBackup.name);
            state.putInt(PENDING_LENGTH, pendingBackup.length);
            state.putByteArray(PENDING_HASH, pendingBackup.sha256);
        }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        internalLaunch = false;
        if (requestCode == UNLOCK) {
            challenging = false;
            if (resultCode == RESULT_OK) { unlocked = true; view.setVisibility(View.VISIBLE); }
            else finish();
            return;
        }
        if (requestCode == CHOOSE_ACCOUNT) {
            String id = pendingGoogle == null ? "" : pendingGoogle;
            pendingGoogle = null;
            String name = resultCode == RESULT_OK && data != null ? data.getStringExtra(AccountManager.KEY_ACCOUNT_NAME) : null;
            if (name == null) reply.send(id, 0, "", "cancelled");
            else drive.authorize(this, name, id, reply);
            return;
        }
        if (requestCode == PICK_FILE) {
            if (fileCallback != null) {
                fileCallback.onReceiveValue(resultCode == RESULT_OK && data != null && data.getData() != null ? new Uri[]{data.getData()} : null);
                fileCallback = null;
            } else if (resultCode == RESULT_OK) {
                // A recreated WebView cannot receive the old input callback. Never import silently.
                Toast.makeText(this, Lang.t(this, "Sélection interrompue : choisissez à nouveau la sauvegarde."), Toast.LENGTH_LONG).show();
            }
        } else if (requestCode == CREATE_BACKUP) {
            PendingExport.Handle handle = pendingBackup;
            pendingBackup = null;
            try {
                if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                    byte[] backup = PendingExport.read(getFilesDir(), handle);
                    try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                        if (out == null) throw new IOException("Document indisponible");
                        out.write(backup);
                    }
                    Toast.makeText(this, Lang.t(this, "Document enregistré."), Toast.LENGTH_LONG).show();
                } else if (resultCode == RESULT_OK) {
                    throw new IOException("Destination indisponible");
                }
            } catch (Exception ex) {
                Toast.makeText(this, Lang.t(this, "Échec de l’enregistrement ; le fichier choisi peut être incomplet. Les données locales sont conservées."), Toast.LENGTH_LONG).show();
            } finally { PendingExport.remove(getFilesDir(), handle); }
        }
    }

    @Override protected void onDestroy() {
        // A recreated Activity owns a new WebView. Destroy the old one promptly so it
        // releases Web Locks and cannot leave the replacement stuck behind its lock.
        if (fileCallback != null) {
            fileCallback.onReceiveValue(null);
            fileCallback = null;
        }
        if (view != null) {
            view.stopLoading();
            view.removeJavascriptInterface("MesCongesAndroid");
            if (view.getParent() instanceof ViewGroup) ((ViewGroup) view.getParent()).removeView(view);
            view.destroy();
            view = null;
        }
        super.onDestroy();
    }

    /** Pickers and account choosers opened by the app itself do not re-lock it. */
    @Override public void startActivityForResult(Intent intent, int requestCode) {
        if (requestCode != UNLOCK) internalLaunch = true;
        super.startActivityForResult(intent, requestCode);
    }

    @Override protected void onStart() {
        super.onStart();
        if (challenging) return;
        boolean expired = stoppedAt > 0 && System.currentTimeMillis() - stoppedAt > LOCK_AFTER_MS;
        if (unlocked && !expired) return;
        Intent challenge = AppLock.challenge(this);
        if (challenge == null) { unlocked = true; view.setVisibility(View.VISIBLE); return; }
        unlocked = false;
        challenging = true;
        view.setVisibility(View.INVISIBLE);
        try { startActivityForResult(challenge, UNLOCK); }
        catch (RuntimeException e) { challenging = false; unlocked = true; view.setVisibility(View.VISIBLE); }
    }

    @Override protected void onStop() {
        super.onStop();
        stoppedAt = internalLaunch || challenging || isChangingConfigurations() ? 0L : System.currentTimeMillis();
    }

    /** Status and navigation bar colours that match the light or dark theme of the page. */
    private void applyBars(boolean dark) {
        Window window = getWindow();
        int color = dark ? Color.parseColor("#111814") : Color.parseColor("#F8F9F6");
        window.setStatusBarColor(color);
        window.setNavigationBarColor(color);
        View decor = window.getDecorView();
        int flags = decor.getSystemUiVisibility();
        if (dark) flags &= ~(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        else flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        decor.setSystemUiVisibility(flags);
        if (view != null) view.setBackgroundColor(color);
    }

    /** Back closes the open dialog or menu, then returns to the dashboard, then leaves the app. */
    @Override public void onBackPressed() {
        if (view == null) { super.onBackPressed(); return; }
        view.evaluateJavascript("(function(){try{return !!(window.__mesCongesBack&&window.__mesCongesBack());}catch(e){return false;}})()", new ValueCallback<String>() {
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) finish();
            }
        });
    }
}
