package tn.mesconges.app;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.UUID;

/** Private, short-lived export staging. State bundles contain only the handle, not document bytes. */
final class PendingExport {
    static final int MAX_BYTES = 5_000_000;
    static final long MAX_AGE_MS = 7L * 24 * 60 * 60 * 1000;
    private static final String NAME_PATTERN = "pending-export-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.tmp";

    static final class Handle {
        final String name;
        final int length;
        final byte[] sha256;
        Handle(String name, int length, byte[] sha256) {
            this.name = name; this.length = length; this.sha256 = sha256 == null ? null : sha256.clone();
        }
    }
    private static MessageDigest sha256() throws IOException {
        try { return MessageDigest.getInstance("SHA-256"); }
        catch (NoSuchAlgorithmException ex) { throw new IOException("SHA-256 indisponible", ex); }
    }
    private static boolean validName(String name) { return name != null && name.matches(NAME_PATTERN); }
    private static File file(File dir, String name) throws IOException {
        if (dir == null || !validName(name)) throw new IOException("Référence de document invalide");
        return new File(dir, name);
    }
    static Handle stage(File dir, byte[] bytes) throws IOException {
        if (bytes == null || bytes.length > MAX_BYTES) throw new IOException("Document trop volumineux");
        String name = "pending-export-" + UUID.randomUUID().toString() + ".tmp";
        File target = file(dir, name);
        if (!target.createNewFile()) throw new IOException("Document temporaire déjà présent");
        boolean complete = false;
        try {
            try (FileOutputStream out = new FileOutputStream(target)) {
                out.write(bytes);
                out.getFD().sync();
            }
            Handle handle = new Handle(name, bytes.length, sha256().digest(bytes));
            complete = true;
            return handle;
        } finally {
            if (!complete) target.delete();
        }
    }
    /** Validate the complete staged content before opening the destination document. */
    static byte[] read(File dir, Handle handle) throws IOException {
        if (handle == null || handle.length < 0 || handle.length > MAX_BYTES || handle.sha256 == null || handle.sha256.length != 32)
            throw new IOException("Référence de document invalide");
        File source = file(dir, handle.name);
        if (!source.isFile() || source.length() != handle.length) throw new IOException("Document temporaire absent ou incomplet");
        ByteArrayOutputStream result = new ByteArrayOutputStream(handle.length);
        try (FileInputStream input = new FileInputStream(source)) {
            byte[] buffer = new byte[8192]; int count; int total = 0;
            while ((count = input.read(buffer)) != -1) {
                total += count;
                if (total > handle.length) throw new IOException("Document temporaire modifié");
                result.write(buffer, 0, count);
            }
            if (total != handle.length) throw new IOException("Document temporaire incomplet");
        }
        byte[] bytes = result.toByteArray();
        if (!MessageDigest.isEqual(sha256().digest(bytes), handle.sha256)) throw new IOException("Document temporaire modifié");
        return bytes;
    }
    static void remove(File dir, Handle handle) {
        if (handle == null) return;
        try { file(dir, handle.name).delete(); } catch (IOException ignored) { /* Never delete another file. */ }
    }
    /** Delete abandoned staging files only, never the pending export being restored. */
    static void removeExpired(File dir, Handle active, long now) {
        if (dir == null) return;
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File candidate : files) {
            String name = candidate.getName();
            if (!validName(name) || (active != null && name.equals(active.name))) continue;
            long modified = candidate.lastModified();
            if (modified > 0 && modified <= now && now - modified > MAX_AGE_MS) candidate.delete();
        }
    }
}
