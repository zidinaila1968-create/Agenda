package tn.mesconges.app;

import android.accounts.Account;
import android.accounts.AccountManager;
import android.accounts.AccountManagerCallback;
import android.accounts.AccountManagerFuture;
import android.accounts.AuthenticatorException;
import android.accounts.OperationCanceledException;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;

/**
 * Google Drive backup through the phone's Google account (AccountManager, served by Google
 * Play services). Google identifies the app by its package name and signing certificate
 * (SHA-1) registered as an Android OAuth client. Only the drive.appdata scope is requested:
 * the app sees its own hidden folder, never the user's files. The access token stays in this
 * class; JavaScript only receives Drive responses for allow-listed requests.
 */
final class GoogleDrive {
    interface Reply { void send(String id, int status, String body, String error); }

    static final String ACCOUNT_TYPE = "com.google";
    static final String SCOPE = "oauth2:https://www.googleapis.com/auth/drive.appdata";
    private static final String FILES = "https://www.googleapis.com/drive/v3/files";
    private static final String UPLOAD = "https://www.googleapis.com/upload/drive/v3/files?";
    private static final String PREFS = "google_backup";
    private static final String KEY_ACCOUNT = "account";
    private static final int MAX_BYTES = 6000000;
    /** One request at a time, surviving Activity recreation. */
    private static final ExecutorService WORKER = Executors.newSingleThreadExecutor();
    private static volatile String token;

    private final Context context;

    GoogleDrive(Context context) { this.context = context.getApplicationContext(); }

    private SharedPreferences prefs() { return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    String account() { return prefs().getString(KEY_ACCOUNT, ""); }

    /** System account chooser limited to Google accounts; choosing grants this app visibility of it. */
    static Intent chooserIntent(String current) {
        Account selected = current == null || current.isEmpty() ? null : new Account(current, ACCOUNT_TYPE);
        return AccountManager.newChooseAccountIntent(selected, null, new String[]{ACCOUNT_TYPE}, null, null, null, null);
    }

    /** Interactive authorization: Android shows Google's consent screen itself when needed. */
    void authorize(final Activity activity, final String name, final String id, final Reply reply) {
        if (name == null || name.isEmpty()) { reply.send(id, 0, "", "cancelled"); return; }
        final Account account = new Account(name, ACCOUNT_TYPE);
        try {
            AccountManager.get(activity).getAuthToken(account, SCOPE, null, activity, new AccountManagerCallback<Bundle>() {
                public void run(AccountManagerFuture<Bundle> future) {
                    try {
                        String value = future.getResult().getString(AccountManager.KEY_AUTHTOKEN);
                        if (value == null) { reply.send(id, 0, "", "consent-required"); return; }
                        token = value;
                        prefs().edit().putString(KEY_ACCOUNT, name).apply();
                        reply.send(id, 200, name, null);
                    } catch (OperationCanceledException ex) {
                        reply.send(id, 0, "", "cancelled");
                    } catch (AuthenticatorException ex) {
                        reply.send(id, 0, "", "auth:" + clean(ex.getMessage()));
                    } catch (IOException ex) {
                        reply.send(id, 0, "", "network");
                    } catch (RuntimeException ex) {
                        reply.send(id, 0, "", "auth:" + clean(ex.getMessage()));
                    }
                }
            }, null);
        } catch (RuntimeException ex) {
            reply.send(id, 0, "", "auth:" + clean(ex.getMessage()));
        }
    }

    /** Forget the account and cached token on this phone. Drive backups are not deleted. */
    void disconnect() {
        String current = token;
        token = null;
        if (current != null) {
            try { AccountManager.get(context).invalidateAuthToken(ACCOUNT_TYPE, current); } catch (RuntimeException ignored) { /* Nothing cached. */ }
        }
        prefs().edit().remove(KEY_ACCOUNT).apply();
    }

    static boolean allowed(String method, String url) {
        if (url == null || method == null) return false;
        for (int i = 0; i < url.length(); i++) { char c = url.charAt(i); if (c <= ' ' || c == 0x7f) return false; }
        if ("POST".equals(method)) return url.startsWith(UPLOAD);
        if ("GET".equals(method)) return url.startsWith(FILES + "?") || url.startsWith(FILES + "/");
        if ("DELETE".equals(method)) return url.startsWith(FILES + "/") && url.indexOf('?') < 0;
        return false;
    }

    void request(final String id, final String method, final String url, final String contentType, final String body, final Reply reply) {
        WORKER.execute(new Runnable() { public void run() {
            try {
                if (!allowed(method, url)) { reply.send(id, 0, "", "auth:requête non autorisée"); return; }
                byte[] payload = body == null ? new byte[0] : body.getBytes(StandardCharsets.UTF_8);
                if (payload.length > MAX_BYTES) { reply.send(id, 0, "", "auth:sauvegarde trop volumineuse"); return; }
                String name = account();
                if (name.isEmpty()) { reply.send(id, 0, "", "not-connected"); return; }
                Account account = new Account(name, ACCOUNT_TYPE);
                for (int attempt = 0; attempt < 2; attempt++) {
                    String current = token;
                    if (current == null) {
                        // Never shows UI here: if Google needs a new consent, the user reconnects.
                        current = AccountManager.get(context).blockingGetAuthToken(account, SCOPE, false);
                        if (current == null) { reply.send(id, 0, "", "consent-required"); return; }
                        token = current;
                    }
                    Response res = send(method, url, contentType, payload, current);
                    if (res.status == 401 && attempt == 0) {
                        // Expired token: ask Play services for a fresh one once.
                        AccountManager.get(context).invalidateAuthToken(ACCOUNT_TYPE, current);
                        token = null;
                        continue;
                    }
                    reply.send(id, res.status, res.body, null);
                    return;
                }
            } catch (OperationCanceledException ex) {
                reply.send(id, 0, "", "consent-required");
            } catch (AuthenticatorException ex) {
                reply.send(id, 0, "", "auth:" + clean(ex.getMessage()));
            } catch (IOException ex) {
                reply.send(id, 0, "", "network");
            } catch (RuntimeException ex) {
                reply.send(id, 0, "", "auth:" + clean(ex.getMessage()));
            }
        }});
    }

    private static final class Response {
        final int status; final String body;
        Response(int status, String body) { this.status = status; this.body = body; }
    }

    private static Response send(String method, String url, String contentType, byte[] payload, String bearer) throws IOException {
        HttpsURLConnection conn = (HttpsURLConnection) new URL(url).openConnection();
        try {
            conn.setRequestMethod(method);
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(60000);
            conn.setUseCaches(false);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("Authorization", "Bearer " + bearer);
            conn.setRequestProperty("Accept", "application/json");
            if (payload.length > 0) {
                conn.setDoOutput(true);
                conn.setFixedLengthStreamingMode(payload.length);
                conn.setRequestProperty("Content-Type", contentType == null || contentType.isEmpty() ? "application/json; charset=UTF-8" : contentType);
                OutputStream out = conn.getOutputStream();
                try { out.write(payload); } finally { out.close(); }
            }
            int status = conn.getResponseCode();
            InputStream in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            return new Response(status, read(in));
        } finally {
            conn.disconnect();
        }
    }

    private static String read(InputStream in) throws IOException {
        if (in == null) return "";
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            int n;
            while ((n = in.read(buffer)) > 0) {
                if (out.size() + n > MAX_BYTES) throw new IOException("Réponse Drive trop volumineuse");
                out.write(buffer, 0, n);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            in.close();
        }
    }

    private static String clean(String message) {
        if (message == null) return "";
        String value = message.replace('\r', ' ').replace('\n', ' ');
        return value.length() > 200 ? value.substring(0, 200) : value;
    }
}
