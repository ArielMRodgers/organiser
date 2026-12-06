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
    private static boolean running = false;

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
    static void update(Context ctx, String text) {
        if (text == null) {
            if (running) ctx.stopService(new Intent(ctx, ShareService.class));
            running = false;
            return;
        }
        if (running) {
            // Restarting a foreground service from the background is refused on Android 12+, so later updates
            // only replace the notification.
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            nm.notify(ID, build(ctx, text));
            return;
        }
        Intent i = new Intent(ctx, ShareService.class).putExtra("text", text);
        ContextCompat.startForegroundService(ctx, i);
        running = true;
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String text = intent != null && intent.getStringExtra("text") != null ? intent.getStringExtra("text") : "Organiser: sharing";
        int type = Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE : 0;
        try {
            ServiceCompat.startForeground(this, ID, build(this, text), type);
        } catch (RuntimeException e) {
            // Not allowed to run in the foreground right now; the transfer still carries on while the app is open.
            running = false;
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    @Override public void onDestroy() { running = false; super.onDestroy(); }
    @Override public IBinder onBind(Intent intent) { return null; }
}
