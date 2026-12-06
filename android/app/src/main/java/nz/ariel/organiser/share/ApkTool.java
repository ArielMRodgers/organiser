package nz.ariel.organiser.share;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.file.Files;

/** Hands this app's own APK to another phone, and passes a received one to the system installer. */
class ApkTool {
    static byte[] ownApk(Context ctx) throws IOException {
        return Files.readAllBytes(new File(ctx.getApplicationInfo().sourceDir).toPath());
    }

    static Intent installIntent(Context ctx, byte[] apk) throws IOException {
        File dir = new File(ctx.getCacheDir(), "update");
        if (!dir.exists() && !dir.mkdirs()) throw new IOException("Could not make the update folder");
        File file = new File(dir, "organiser-update.apk");
        try (FileOutputStream out = new FileOutputStream(file)) { out.write(apk); }
        Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", file);
        return new Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
    }
}
