package tn.mesconges.app;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;

/** Public GitHub reads: the latest stable release ("new version available") and the holiday list. */
final class Updates {
    static final String LATEST = "https://api.github.com/repos/zidinaila1968-create/Agenda/releases/latest";
    static final String PAGE = "https://github.com/zidinaila1968-create/Agenda/releases/";
    /** Official Islamic holiday dates, editable on GitHub (docs/holidays.json on main). */
    static final String HOLIDAYS = "https://raw.githubusercontent.com/zidinaila1968-create/Agenda/main/docs/holidays.json";
    private static final int MAX_BYTES = 1000000;
    private static final ExecutorService WORKER = Executors.newSingleThreadExecutor();

    private Updates() {}

    /** Only the project's release pages may be opened from JavaScript. */
    static boolean allowedPage(String url) {
        if (url == null || !url.startsWith(PAGE) || url.length() > 300) return false;
        for (int i = 0; i < url.length(); i++) { char c = url.charAt(i); if (c <= ' ' || c == 0x7f || c == '\\') return false; }
        return true;
    }

    static void check(String id, GoogleDrive.Reply reply) { fetch(LATEST, id, reply); }
    static void holidays(String id, GoogleDrive.Reply reply) { fetch(HOLIDAYS, id, reply); }

    /** GET one of the two fixed public URLs above (no personal data is sent). */
    private static void fetch(final String url, final String id, final GoogleDrive.Reply reply) {
        WORKER.execute(new Runnable() { public void run() {
            HttpsURLConnection conn = null;
            try {
                conn = (HttpsURLConnection) new URL(url).openConnection();
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(20000);
                conn.setUseCaches(false);
                conn.setRequestProperty("Accept", "application/vnd.github+json, application/json");
                conn.setRequestProperty("User-Agent", "MesConges-Android");
                int status = conn.getResponseCode();
                InputStream in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                reply.send(id, status, read(in), null);
            } catch (IOException ex) {
                reply.send(id, 0, "", "network");
            } catch (RuntimeException ex) {
                reply.send(id, 0, "", "network");
            } finally {
                if (conn != null) conn.disconnect();
            }
        }});
    }

    private static String read(InputStream in) throws IOException {
        if (in == null) return "";
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int n;
            while ((n = in.read(buffer)) > 0) {
                if (out.size() + n > MAX_BYTES) throw new IOException("Réponse trop volumineuse");
                out.write(buffer, 0, n);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            in.close();
        }
    }
}
