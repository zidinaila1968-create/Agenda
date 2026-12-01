package tn.mesconges.app;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.util.Arrays;

/** Host-side tests for the Android shell's pure Java staging logic; not a device test. */
public final class PendingExportTest {
    private interface Checked { void run() throws Exception; }
    private static void check(boolean ok, String message) { if (!ok) throw new AssertionError(message); }
    private static void fails(Checked action) throws Exception {
        try { action.run(); throw new AssertionError("Expected failure"); } catch (IOException expected) { /* expected */ }
    }
    public static void main(String[] args) throws Exception {
        File directory = Files.createTempDirectory("mes-conges-staging-").toFile();
        try {
            byte[] bytes = new byte[]{0, 1, -1, 23, 0, 100};
            PendingExport.Handle handle = PendingExport.stage(directory, bytes);
            // A handle reconstructed from small instance-state fields restores exactly the binary content.
            PendingExport.Handle restored = new PendingExport.Handle(handle.name, handle.length, handle.sha256);
            check(Arrays.equals(PendingExport.read(directory, restored), bytes), "binary content");
            fails(new Checked(){public void run() throws Exception { PendingExport.read(directory, new PendingExport.Handle("../outside", bytes.length, handle.sha256)); }});
            fails(new Checked(){public void run() throws Exception { PendingExport.read(directory, new PendingExport.Handle(handle.name, -1, handle.sha256)); }});
            fails(new Checked(){public void run() throws Exception { PendingExport.read(directory, new PendingExport.Handle(handle.name, bytes.length, new byte[32])); }});
            fails(new Checked(){public void run() throws Exception { PendingExport.stage(directory, new byte[PendingExport.MAX_BYTES + 1]); }});
            fails(new Checked(){public void run() throws Exception { PendingExport.stage(directory, null); }});
            PendingExport.Handle empty=PendingExport.stage(directory, new byte[0]);
            check(PendingExport.read(directory,empty).length==0, "empty export");PendingExport.remove(directory,empty);
            byte[] max=new byte[PendingExport.MAX_BYTES];max[max.length-1]=42;
            PendingExport.Handle large=PendingExport.stage(directory,max);
            check(Arrays.equals(PendingExport.read(directory,large),max), "maximum size");PendingExport.remove(directory,large);
            File notDirectory=new File(directory,"not-a-directory");check(notDirectory.createNewFile(),"create file");
            fails(new Checked(){public void run() throws Exception { PendingExport.stage(notDirectory, bytes); }});
            // Same-length corruption is detected by the digest, not only by the length.
            try (FileOutputStream out = new FileOutputStream(new File(directory, handle.name))) { out.write(new byte[bytes.length]); }
            fails(new Checked(){public void run() throws Exception { PendingExport.read(directory, restored); }});
            PendingExport.remove(directory, restored);
            fails(new Checked(){public void run() throws Exception { PendingExport.read(directory, restored); }});
            PendingExport.Handle truncated=PendingExport.stage(directory,bytes);
            try (FileOutputStream out = new FileOutputStream(new File(directory, truncated.name))) { out.write(1); }
            fails(new Checked(){public void run() throws Exception { PendingExport.read(directory, truncated); }});
            PendingExport.remove(directory,truncated);
            // Interrupted exports expire, but active and unrelated files are retained.
            PendingExport.Handle expired = PendingExport.stage(directory, bytes);
            PendingExport.Handle active = PendingExport.stage(directory, bytes);
            File unrelated = new File(directory, "unrelated.txt");check(unrelated.createNewFile(), "create unrelated");
            long now=System.currentTimeMillis(), old=now-PendingExport.MAX_AGE_MS-10000;
            check(new File(directory, expired.name).setLastModified(old), "set age");
            check(new File(directory, active.name).setLastModified(old), "set active age");
            check(unrelated.setLastModified(old), "set unrelated age");
            PendingExport.removeExpired(directory, active, now);
            check(!new File(directory, expired.name).exists(), "expired deleted");
            check(new File(directory, active.name).exists(), "active retained");
            check(unrelated.exists(), "unrelated retained");
            PendingExport.remove(directory, active);
            System.out.println("PASS: staged Android export integrity, recovery and cleanup");
        } finally {
            File[] files=directory.listFiles();if(files!=null)for(File f:files)f.delete();directory.delete();
        }
    }
}
