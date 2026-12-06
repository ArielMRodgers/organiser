package nz.ariel.organiser.share;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import nz.ariel.organiser.MainActivity;
import nz.ariel.organiser.R;

/** Keeps the app alive while a transfer finishes in the background, with an ongoing notification saying so. */
public class ShareService extends Service {
    private static final String CHANNEL = "share";
    private static final int ID = 4107;
    // Guarded by ShareService.class: the plugin thread and the main thread both touch these.
    private static boolean running = false, foreground = false, stopAfterStart = false;

    private static Notification build(Context ctx, String text) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Sharing", NotificationManager.IMPORTANCE_LOW));
        }
        Intent open = new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("Organiser")
            .setContentText(text)
            .setContentIntent(pi)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build();
    }

    /** Starts the service, or just updates its notification when it is already running; null stops it. */
    static synchronized void update(Context ctx, String text) {
        if (text == null) {
            if (!running) return;
            // Stopping before startForeground has run crashes the app, so a very short transfer waits for it.
            if (!foreground) { stopAfterStart = true; return; }
            ctx.stopService(new Intent(ctx, ShareService.class));
            running = false; foreground = false;
            return;
        }
        stopAfterStart = false;
        if (running) {
            // Restarting a foreground service from the background is refused on Android 12+, so later updates
            // only replace the notification.
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            nm.notify(ID, build(ctx, text));
            return;
        }
        try {
            ContextCompat.startForegroundService(ctx, new Intent(ctx, ShareService.class).putExtra("text", text));
            running = true;
        } catch (RuntimeException e) {
            // The app is already in the background (Android 12+ refuses): the transfer carries on without the
            // notification rather than crashing the app.
            running = false;
        }
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String text = intent != null && intent.getStringExtra("text") != null ? intent.getStringExtra("text") : "Organiser: sharing";
        int type = Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE : 0;
        synchronized (ShareService.class) {
            try {
                ServiceCompat.startForeground(this, ID, build(this, text), type);
                foreground = true;
            } catch (RuntimeException e) {
                // Not allowed to run in the foreground right now; the transfer still carries on while the app is open.
                running = false; foreground = false; stopAfterStart = false;
                stopSelf();
                return START_NOT_STICKY;
            }
            if (stopAfterStart) {
                stopAfterStart = false; running = false; foreground = false;
                stopSelf();
            }
        }
        return START_NOT_STICKY;
    }

    @Override public void onDestroy() {
        synchronized (ShareService.class) { running = false; foreground = false; }
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
