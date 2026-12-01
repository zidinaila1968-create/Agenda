package tn.mesconges.instrumentation;

import android.app.Activity;
import android.app.Application;
import android.app.Instrumentation;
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
import java.io.InputStream;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/** Android-only smoke test; deliberately synthetic picker result, no real Google access. */
public final class SmokeInstrumentation extends Instrumentation {
    @Override public void onCreate(Bundle args) { super.onCreate(args); start(); }
    @Override public void onStart() {
        Bundle result = new Bundle();
        try { test(); result.putString("stream", "\nPASS: Android WebView and recreated export\n"); finish(Activity.RESULT_OK, result); }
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
        // Exercise the actual JavaScript bridge; the picker opens as it does in the app.
        final String content="{\"test\":\"export through Android\"}";
        js(web,"window.MesCongesAndroid.saveBackup('{\\\"test\\\":\\\"export through Android\\\"}'); true;");
        deadline=SystemClock.elapsedRealtime()+15000;
        while(fieldOnMain(first,"pendingBackup")==null && SystemClock.elapsedRealtime()<deadline)SystemClock.sleep(100);
        check(fieldOnMain(first,"pendingBackup")!=null,"Export was not staged");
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
            ContentResolver resolver=getTargetContext().getContentResolver();
            ContentValues values=new ContentValues();values.put(MediaStore.MediaColumns.DISPLAY_NAME,"mes-conges-emulator-test.json");values.put(MediaStore.MediaColumns.MIME_TYPE,"application/json");
            Uri destination=resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,values);check(destination!=null,"Could not create test destination");
            try {
                final Intent selected=new Intent().setData(destination);
                final AtomicReference<Throwable> failure=new AtomicReference<>();
                runOnMainSync(new Runnable(){public void run(){try{Method method=second.getClass().getDeclaredMethod("onActivityResult",int.class,int.class,Intent.class);method.setAccessible(true);method.invoke(second,92,Activity.RESULT_OK,selected);}catch(Throwable ex){failure.set(ex);}}});
                if(failure.get()!=null)throw new AssertionError("Could not deliver picker result",failure.get());
                check(fieldOnMain(second,"pendingBackup")==null,"Pending export not cleared");
                ByteArrayOutputStream output=new ByteArrayOutputStream();
                try(InputStream in=resolver.openInputStream(destination)){check(in!=null,"Could not read exported document");byte[] buffer=new byte[1024];int n;while((n=in.read(buffer))!=-1)output.write(buffer,0,n);}
                check(content.equals(new String(output.toByteArray(),StandardCharsets.UTF_8)),"Exported content differs");
            } finally {resolver.delete(destination,null,null);}
        } finally {application.unregisterActivityLifecycleCallbacks(callback);}
    }
}
