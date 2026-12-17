package tn.mesconges.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Fires the planned reminders and re-arms the alarm after a reboot, an update or a clock change. */
public final class ReminderReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        if (Reminders.ACTION.equals(action) || Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
            || Intent.ACTION_TIME_CHANGED.equals(action) || Intent.ACTION_TIMEZONE_CHANGED.equals(action)) {
            Reminders.showDue(context);
            Reminders.schedule(context);
        }
    }
}
