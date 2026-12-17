package tn.mesconges.instrumentation;

import android.app.Activity;
import android.accessibilityservice.AccessibilityService;
import android.content.Context;
import android.print.PrintJob;
import android.print.PrintManager;
import android.app.Application;
import android.app.Instrumentation;
import android.app.Notification;
import android.app.NotificationManager;
import android.service.notification.StatusBarNotification;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.webkit.ValueCallback;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;

/** Android-only smoke test; deliberately synthetic picker result, no real Google access. */
public final class SmokeInstrumentation extends Instrumentation {
    @Override public void onCreate(Bundle args) { super.onCreate(args); start(); }
    @Override public void onStart() {
        Bundle result = new Bundle();
        try { test(); result.putString("stream", "\nPASS: Android WebView, recreated JSON export, CSV, Excel, print job, Drive bridge and reminders\n"); finish(Activity.RESULT_OK, result); }
        catch (Throwable failure) { result.putString("stream", "\nFAIL: " + android.util.Log.getStackTraceString(failure) + "\n"); finish(Activity.RESULT_CANCELED, result); }
    }
    private static void check(boolean value, String message) { if (!value) throw new AssertionError(message); }
    private static Object field(Object obj, String name) throws Exception { Field f=obj.getClass().getDeclaredField(name);f.setAccessible(true);return f.get(obj); }
    private Object fieldOnMain(final Object obj, final String name) throws Exception {
        final AtomicReference<Object> value=new AtomicReference<>();final AtomicReference<Throwable> failure=new AtomicReference<>();
        runOnMainSync(new Runnable(){public void run(){try{value.set(field(obj,name));}catch(Throwable ex){failure.set(ex);}}});
        if(failure.get()!=null)throw new AssertionError("Cannot read activity state",failure.get());
        return value.get();
    }
    private String js(final WebView web, final String code) throws Exception {
        final CountDownLatch done=new CountDownLatch(1);final AtomicReference<String> result=new AtomicReference<>();
        runOnMainSync(new Runnable(){public void run(){web.evaluateJavascript(code,new ValueCallback<String>(){public void onReceiveValue(String value){result.set(value);done.countDown();}});}});
        check(done.await(10,TimeUnit.SECONDS),"JavaScript callback timed out");return result.get();
    }
    private void waitForJs(WebView web, String expression, String message) throws Exception {
        long deadline=SystemClock.elapsedRealtime()+15000;
        while(SystemClock.elapsedRealtime()<deadline){if("true".equals(js(web,expression)))return;SystemClock.sleep(100);}
        throw new AssertionError(message);
    }
    private void waitForPending(Activity activity) throws Exception {
        long deadline=SystemClock.elapsedRealtime()+15000;
        while(fieldOnMain(activity,"pendingBackup")==null && SystemClock.elapsedRealtime()<deadline)SystemClock.sleep(100);
        check(fieldOnMain(activity,"pendingBackup")!=null,"Export was not staged");
    }
    /** Inject a picker result, then close the real picker that was opened by the bridge. */
    private byte[] finishExport(final Activity activity, String name, String mime) throws Exception {
        ContentResolver resolver=getTargetContext().getContentResolver();
        ContentValues values=new ContentValues();values.put(MediaStore.MediaColumns.DISPLAY_NAME,name);values.put(MediaStore.MediaColumns.MIME_TYPE,mime);
        Uri destination=resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,values);check(destination!=null,"Could not create test destination");
        try {
            final Intent selected=new Intent().setData(destination);final AtomicReference<Throwable> failure=new AtomicReference<>();
            runOnMainSync(new Runnable(){public void run(){try{Method method=activity.getClass().getDeclaredMethod("onActivityResult",int.class,int.class,Intent.class);method.setAccessible(true);method.invoke(activity,92,Activity.RESULT_OK,selected);}catch(Throwable ex){failure.set(ex);}}});
            if(failure.get()!=null)throw new AssertionError("Could not deliver picker result",failure.get());
            check(fieldOnMain(activity,"pendingBackup")==null,"Pending export not cleared");
            ByteArrayOutputStream output=new ByteArrayOutputStream();
            try(InputStream in=resolver.openInputStream(destination)){check(in!=null,"Could not read exported document");byte[] buffer=new byte[1024];int n;while((n=in.read(buffer))!=-1)output.write(buffer,0,n);}
            check(getUiAutomation().performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK),"Could not close the system picker");
            waitForIdleSync();
            return output.toByteArray();
        } finally {resolver.delete(destination,null,null);}
    }
    private void click(WebView web, String label) throws Exception {
        String quoted=JSONObject.quote(label);
        waitForJs(web,"Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==="+quoted+")","Button not found: "+label);
        js(web,"Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==="+quoted+").click(); true;");
    }
    private Map<String,String> unzip(byte[] bytes) throws Exception {
        Map<String,String> files=new HashMap<>();
        try(ZipInputStream zip=new ZipInputStream(new ByteArrayInputStream(bytes))){
            ZipEntry entry;while((entry=zip.getNextEntry())!=null){
                ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] buffer=new byte[1024];int n;
                while((n=zip.read(buffer))!=-1){out.write(buffer,0,n);check(out.size()<1000000,"Excel entry too large");}
                files.put(entry.getName(),new String(out.toByteArray(),StandardCharsets.UTF_8));
            }
        }
        return files;
    }
    private void test() throws Exception {
        Intent launch=new Intent(Intent.ACTION_MAIN).setClassName("tn.mesconges.app","tn.mesconges.app.MainActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        final Activity first=startActivitySync(launch);check(first!=null,"Main activity not launched");
        final WebView web=(WebView)field(first,"view");
        long deadline=SystemClock.elapsedRealtime()+40000;boolean ready=false;
        while(SystemClock.elapsedRealtime()<deadline){
            if("true".equals(js(web,"!!(document.body && document.body.innerText.includes('Bonjour'))"))){ready=true;break;}
            SystemClock.sleep(250);
        }
        check(ready,"Bundled interface did not load");
        // Exercise actual app navigation, editing, persistent storage and the JSON export button.
        js(web,"Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Paramètres').click(); true;");
        waitForJs(web,"Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='Modifier la date')","Settings did not open");
        js(web,"Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Modifier la date').click(); true;");
        waitForJs(web,"!!document.querySelector('.modal input[type=date]')","Date dialog did not open");
        js(web,"(()=>{let e=document.querySelector('.modal input[type=date]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'2025-01-01');e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true;})()");
        js(web,"Array.from(document.querySelectorAll('.modal button')).find(b=>b.textContent.trim()==='Enregistrer').click(); true;");
        waitForJs(web,"JSON.parse(localStorage.getItem('mes-conges-data-v1')||'{}').startDate==='2025-01-01'","Date was not persisted");
        js(web,"Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Exporter JSON').click(); true;");
        waitForPending(first);
        final AtomicReference<Activity> rebuilt=new AtomicReference<>();final CountDownLatch created=new CountDownLatch(1);
        final Application application=(Application)getTargetContext().getApplicationContext();
        Application.ActivityLifecycleCallbacks callback=new Application.ActivityLifecycleCallbacks(){
            public void onActivityCreated(Activity a,Bundle state){if(a!=first && a.getClass().getName().equals("tn.mesconges.app.MainActivity")){rebuilt.set(a);created.countDown();}}
            public void onActivityStarted(Activity a){} public void onActivityResumed(Activity a){} public void onActivityPaused(Activity a){}
            public void onActivityStopped(Activity a){} public void onActivitySaveInstanceState(Activity a,Bundle state){} public void onActivityDestroyed(Activity a){}
        };
        application.registerActivityLifecycleCallbacks(callback);
        try {
            runOnMainSync(new Runnable(){public void run(){first.recreate();}});
            check(created.await(20,TimeUnit.SECONDS),"Activity was not recreated");
            final Activity second=rebuilt.get();check(second!=null && fieldOnMain(second,"pendingBackup")!=null,"Pending export lost on recreation");
            JSONObject exported=new JSONObject(new String(finishExport(second,"mes-conges-emulator-test.json","application/json"),StandardCharsets.UTF_8));
            check("2025-01-01".equals(exported.optString("startDate")),"Exported data differs from the saved data");
            WebView current=(WebView)fieldOnMain(second,"view");
            waitForJs(current,"!!(document.body && document.body.innerText.includes('Bonjour'))","Recreated WebView did not load");
            check("true".equals(js(current,"JSON.parse(localStorage.getItem('mes-conges-data-v1')||'{}').startDate==='2025-01-01'")),"Saved data lost after recreation");
            click(current,"Rapports");
            click(current,"Exporter CSV");waitForPending(second);
            String csv=new String(finishExport(second,"mes-conges-emulator-test.csv","text/csv"),StandardCharsets.UTF_8);
            check(csv.startsWith("\ufeff") && csv.contains("Rapport Mes Congés") && csv.contains("Sources (situation actuelle)"),"Invalid CSV export");
            click(current,"Exporter Excel");waitForPending(second);
            Map<String,String> workbook=unzip(finishExport(second,"mes-conges-emulator-test.xlsx","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"));
            check(workbook.containsKey("[Content_Types].xml") && workbook.containsKey("xl/workbook.xml") && workbook.containsKey("xl/worksheets/sheet1.xml"),"Invalid Excel structure");
            check(workbook.get("xl/workbook.xml").contains("Congés") && workbook.get("xl/worksheets/sheet1.xml").contains("Rapport Mes Congés"),"Invalid Excel content");
            // Verify a print job is handed to Android's print framework, not that a PDF is saved.
            final PrintManager printer=(PrintManager)getTargetContext().getSystemService(Context.PRINT_SERVICE);
            check(printer!=null,"Print service unavailable");
            int jobsBefore=printer.getPrintJobs().size();
            click(current,"Imprimer / PDF");
            long printDeadline=SystemClock.elapsedRealtime()+15000;
            while(printer.getPrintJobs().size()<=jobsBefore && SystemClock.elapsedRealtime()<printDeadline)SystemClock.sleep(100);
            check(printer.getPrintJobs().size()>jobsBefore,"Print job not created");
            for(PrintJob job:printer.getPrintJobs()) if(!job.isCompleted() && !job.isCancelled())job.cancel();
            // Google Drive backup bridge, without network or Google account: results reach the page and unsafe URLs are refused.
            click(current,"Paramètres");
            waitForJs(current,"document.body.innerText.includes('Sauvegarde Google Drive')","Drive backup card missing");
            check("\"\"".equals(js(current,"MesCongesAndroid.googleAccount()")),"Unexpected Google account");
            js(current,"(function(){window.__bridgeSaved=window.__mesCongesNative;window.__bridgeResults={};window.__mesCongesNative={resolve:function(id,s,b,e){window.__bridgeResults[id]=[s,b,e];}};MesCongesAndroid.driveRequest('evil','GET','https://example.com/drive/v3/files?x','','');MesCongesAndroid.driveRequest('nc','GET','https://www.googleapis.com/drive/v3/files?spaces=appDataFolder','','');return true;})()");
            waitForJs(current,"!!(window.__bridgeResults.evil&&window.__bridgeResults.nc)","Drive bridge did not answer");
            check("true".equals(js(current,"window.__bridgeResults.evil[2].indexOf('auth:')===0&&window.__bridgeResults.nc[2]==='not-connected'")),"Drive bridge policy failed: "+js(current,"JSON.stringify(window.__bridgeResults)"));
            js(current,"window.__mesCongesNative=window.__bridgeSaved;true;");
            // Reminders: Android 11 needs no runtime permission; malformed lists are refused; a due reminder is shown by the alarm receiver.
            check("\"granted\"".equals(js(current,"MesCongesAndroid.notificationStatus()")),"Notifications not allowed: "+js(current,"MesCongesAndroid.notificationStatus()"));
            check("false".equals(js(current,"MesCongesAndroid.setReminders('[{\"key\":1}]')")),"Malformed reminders accepted");
            check("true".equals(js(current,"(function(){var d=new Date(Date.now()-120000);function p(n){return (n<10?'0':'')+n;}return MesCongesAndroid.setReminders(JSON.stringify([{key:'smoke',date:d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate()),hour:d.getHours(),minute:d.getMinutes(),title:'Rappel de test',text:'Avez-vous travaillé ?'}]));})()")),"Reminders refused");
            Context target=getTargetContext();
            target.sendBroadcast(new Intent("tn.mesconges.app.REMIND").setClassName(target,"tn.mesconges.app.ReminderReceiver"));
            NotificationManager notifications=(NotificationManager)target.getSystemService(Context.NOTIFICATION_SERVICE);
            boolean shown=false;long until=SystemClock.uptimeMillis()+15000;
            while(!shown&&SystemClock.uptimeMillis()<until){for(StatusBarNotification n:notifications.getActiveNotifications())if(n.getId()=="smoke".hashCode()&&"Rappel de test".equals(String.valueOf(n.getNotification().extras.getCharSequence(Notification.EXTRA_TITLE))))shown=true;if(!shown)SystemClock.sleep(300);}
            check(shown,"Reminder notification not shown");
            notifications.cancelAll();
            check("true".equals(js(current,"MesCongesAndroid.setReminders('[]')")),"Could not clear reminders");
            // Holiday list bridge answers (network failures are reported, never thrown).
            js(current,"(function(){window.__bridgeSaved=window.__mesCongesNative;window.__holiday=null;window.__mesCongesNative={resolve:function(id,s,b,e){if(id==='hol')window.__holiday=[s,e];}};MesCongesAndroid.fetchHolidays('hol');return true;})()");
            long holidayDeadline=SystemClock.elapsedRealtime()+45000;
            while(!"true".equals(js(current,"!!window.__holiday"))&&SystemClock.elapsedRealtime()<holidayDeadline)SystemClock.sleep(200);
            check("true".equals(js(current,"!!window.__holiday")),"Holiday bridge did not answer");
            js(current,"window.__mesCongesNative=window.__bridgeSaved;true;");
        } finally {application.unregisterActivityLifecycleCallbacks(callback);}
    }
}
