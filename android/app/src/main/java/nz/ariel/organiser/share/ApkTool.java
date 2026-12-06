package nz.ariel.organiser.share;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.util.HashSet;
import java.util.Set;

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
        check(ctx, file);
        Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", file);
        return new Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    // Only a newer build of this same app, signed with the same key, is handed to the installer. Android checks the
    // key itself only when the package name matches; a different package would install as a new app.
    @SuppressWarnings("deprecation")
    private static void check(Context ctx, File file) throws IOException {
        PackageManager pm = ctx.getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo got = pm.getPackageArchiveInfo(file.getPath(), flags);
        PackageInfo mine;
        try { mine = pm.getPackageInfo(ctx.getPackageName(), flags); }
        catch (PackageManager.NameNotFoundException e) { throw new IOException("This app isn't installed"); }
        if (got == null || !ctx.getPackageName().equals(got.packageName)) throw new IOException("That file isn't Organiser");
        if (version(got) <= version(mine)) throw new IOException("That file isn't a newer version");
        Set<String> a = signers(got), b = signers(mine);
        if (a.isEmpty() || !a.equals(b)) throw new IOException("That file isn't signed by the same maker");
    }

    @SuppressWarnings("deprecation")
    private static long version(PackageInfo p) {
        return Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode;
    }

    @SuppressWarnings("deprecation")
    private static Set<String> signers(PackageInfo p) {
        Signature[] sigs = Build.VERSION.SDK_INT >= 28
            ? (p.signingInfo == null ? null : p.signingInfo.getApkContentsSigners())
            : p.signatures;
        Set<String> out = new HashSet<>();
        if (sigs != null) for (Signature s : sigs) out.add(Base64.encodeToString(s.toByteArray(), Base64.NO_WRAP));
        return out;
    }
}
