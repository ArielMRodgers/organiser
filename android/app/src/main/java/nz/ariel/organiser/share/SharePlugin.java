package nz.ariel.organiser.share;

import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.content.Context;
import android.content.Intent;
import android.location.LocationManager;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.provider.Settings;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import java.util.ArrayList;
import java.util.List;

/**
 * Local sharing for the web side (www/js/share/native-transport.js). Methods mirror the Transport interface;
 * found, lost, incoming, data and closed come back as listener events. Payloads cross the bridge as base64.
 */
@CapacitorPlugin(
    name = "LocalShare",
    permissions = {
        @Permission(alias = "bluetooth", strings = {Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_ADVERTISE, Manifest.permission.BLUETOOTH_CONNECT}),
        @Permission(alias = "location", strings = {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}),
        @Permission(alias = "nearbyWifi", strings = {Manifest.permission.NEARBY_WIFI_DEVICES}),
        @Permission(alias = "localNetwork", strings = {"android.permission.ACCESS_LOCAL_NETWORK"}),
        @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})
    }
)
public class SharePlugin extends Plugin {
    private NearbyLink nearby;
    private LanLink lan;
    private BleLink ble;

    private final Sink sink = new Sink() {
        @Override public void found(String peerId, String link, JSObject advert, boolean wifi) {
            JSObject o = new JSObject();
            o.put("peerId", peerId); o.put("link", link); o.put("advert", advert); o.put("wifi", wifi);
            notifyListeners("found", o);
        }
        @Override public void lost(String peerId, String link) {
            JSObject o = new JSObject(); o.put("peerId", peerId); o.put("link", link);
            notifyListeners("lost", o);
        }
        @Override public void incoming(String connId, String link) {
            JSObject o = new JSObject(); o.put("connId", connId); o.put("link", link);
            notifyListeners("incoming", o);
        }
        @Override public void data(String connId, byte[] bytes) {
            JSObject o = new JSObject(); o.put("connId", connId); o.put("data", Base64.encodeToString(bytes, Base64.NO_WRAP));
            notifyListeners("data", o);
        }
        @Override public void closed(String connId) {
            JSObject o = new JSObject(); o.put("connId", connId);
            notifyListeners("closed", o);
        }
        @Override public void linksChanged() { notifyListeners("links", new JSObject()); }
    };

    @Override public void load() {
        Context ctx = getContext();
        lan = new LanLink(ctx, sink);
        ble = new BleLink(ctx, sink);
        if (playServices()) nearby = new NearbyLink(ctx, sink);
    }

    private boolean playServices() {
        return GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(getContext()) == ConnectionResult.SUCCESS;
    }

    // Which permission groups this Android version asks for at run time.
    private List<String> aliases() {
        List<String> a = new ArrayList<>();
        int sdk = Build.VERSION.SDK_INT;
        if (sdk >= 31) a.add("bluetooth");
        a.add("location");
        if (sdk >= 33) { a.add("nearbyWifi"); a.add("notifications"); }
        if (sdk >= 37) a.add("localNetwork");
        return a;
    }

    private boolean granted(String alias) {
        return !aliases().contains(alias) || getPermissionState(alias) == PermissionState.GRANTED;
    }

    private boolean has(String permission) {
        return getContext().checkSelfPermission(permission) == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    private BluetoothAdapter adapter() {
        BluetoothManager m = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return m == null ? null : m.getAdapter();
    }

    private boolean wifiOn() {
        WifiManager w = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        return w != null && w.isWifiEnabled();
    }

    private boolean locationOn() {
        if (Build.VERSION.SDK_INT >= 31) return true;
        LocationManager lm = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
        return lm != null && (Build.VERSION.SDK_INT < 28 || lm.isLocationEnabled());
    }

    private static JSObject state(String reason) {
        JSObject o = new JSObject();
        o.put("ok", reason == null);
        if (reason != null) o.put("reason", reason);
        return o;
    }

    private String nearbyReason() {
        if (nearby == null) return "Google Play services not available";
        if (!granted("bluetooth")) return "Nearby permission refused";
        if (!has(Manifest.permission.ACCESS_FINE_LOCATION)) return has(Manifest.permission.ACCESS_COARSE_LOCATION)
                ? "Nearby needs precise location: Settings → Apps → Organiser → Location → Use precise location"
                : "Location permission refused (Nearby needs it to search)";
        if (nearby.startError != null) return nearby.startError;
        if (!locationOn()) return "Turn on Location for Nearby";
        BluetoothAdapter a = adapter();
        if ((a == null || !a.isEnabled()) && !wifiOn()) return "Bluetooth and Wi-Fi are off";
        return null;
    }

    private String lanReason() {
        if (!granted("localNetwork")) return "Local network permission refused";
        if (!wifiOn()) return "Wi-Fi is off";
        return null;
    }

    private String bleReason() {
        if (!granted("bluetooth")) return "Bluetooth permission refused";
        if (!granted("location")) return "Location permission refused";
        if (!locationOn()) return "Turn on Location for Bluetooth";
        return BleLink.unavailable(getContext());
    }

    @PluginMethod public void links(PluginCall call) {
        JSObject o = new JSObject();
        o.put("nearby", state(nearbyReason()));
        o.put("lan", state(lanReason()));
        o.put("ble", state(bleReason()));
        call.resolve(o);
    }

    @PluginMethod public void prepare(PluginCall call) {
        List<String> missing = new ArrayList<>();
        for (String a : aliases()) if (getPermissionState(a) != PermissionState.GRANTED) missing.add(a);
        if (missing.isEmpty()) { askBluetooth(call); return; }
        requestPermissionForAliases(missing.toArray(new String[0]), call, "permissionsDone");
    }

    @PermissionCallback private void permissionsDone(PluginCall call) { askBluetooth(call); }

    // Nearby no longer switches radios on by itself (late 2026), so the user is asked to.
    private void askBluetooth(PluginCall call) {
        BluetoothAdapter a = adapter();
        if (a != null && !a.isEnabled() && granted("bluetooth")) {
            startActivityForResult(call, new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), "bluetoothDone");
            return;
        }
        askWifi(call);
    }

    @ActivityCallback private void bluetoothDone(PluginCall call, ActivityResult result) { askWifi(call); }

    private void askWifi(PluginCall call) {
        if (!wifiOn() && Build.VERSION.SDK_INT >= 29) {
            startActivityForResult(call, new Intent(Settings.Panel.ACTION_WIFI), "wifiDone");
            return;
        }
        call.resolve();
    }

    @ActivityCallback private void wifiDone(PluginCall call, ActivityResult result) { call.resolve(); }

    @PluginMethod public void start(PluginCall call) {
        JSObject advert = call.getObject("advert");
        if (advert == null) { call.reject("No advert"); return; }
        if (nearbyReason() == null) { try { nearby.start(advert); } catch (RuntimeException ignored) {} }
        if (lanReason() == null) { try { lan.start(advert); } catch (Exception ignored) {} }
        // Over Bluetooth the PC finds the phone only through its advert, so a hidden phone has nothing to offer there.
        if (bleReason() == null && !advert.optBoolean("hidden", false)) { try { ble.start(advert); } catch (RuntimeException ignored) {} }
        call.resolve();
    }

    @PluginMethod public void stop(PluginCall call) {
        if (nearby != null) nearby.stop();
        lan.stop();
        try { ble.stop(); } catch (RuntimeException ignored) {}
        call.resolve();
    }

    private JSObject conn(String connId) { JSObject o = new JSObject(); o.put("connId", connId); return o; }

    @PluginMethod public void connect(PluginCall call) {
        String peerId = call.getString("peerId", ""), link = call.getString("link", "");
        NearbyLink.Done n = new NearbyLink.Done() {
            @Override public void ok(String id) { call.resolve(conn(id)); }
            @Override public void fail(String m) { call.reject(m); }
        };
        if ("nearby".equals(link) && nearby != null) nearby.connect(peerId, n);
        else if ("lan".equals(link)) lan.connect(peerId, new LanLink.Done() {
            @Override public void ok(String id) { n.ok(id); }
            @Override public void fail(String m) { n.fail(m); }
        });
        else if ("ble".equals(link)) ble.connect(peerId, new BleLink.Done() {
            @Override public void ok(String id) { n.ok(id); }
            @Override public void fail(String m) { n.fail(m); }
        });
        else call.reject("That link is not available");
    }

    @PluginMethod public void send(PluginCall call) {
        String connId = call.getString("connId", "");
        byte[] bytes = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
        NearbyLink.Done n = new NearbyLink.Done() {
            @Override public void ok(String id) { call.resolve(); }
            @Override public void fail(String m) { call.reject(m); }
        };
        if (nearby != null && nearby.owns(connId)) nearby.send(connId, bytes, n);
        else if (lan.owns(connId)) lan.send(connId, bytes, new LanLink.Done() {
            @Override public void ok(String id) { n.ok(id); }
            @Override public void fail(String m) { n.fail(m); }
        });
        else if (ble.owns(connId)) ble.send(connId, bytes, new BleLink.Done() {
            @Override public void ok(String id) { n.ok(id); }
            @Override public void fail(String m) { n.fail(m); }
        });
        else call.reject("closed");
    }

    @PluginMethod public void close(PluginCall call) {
        String connId = call.getString("connId", "");
        if (nearby != null && nearby.owns(connId)) nearby.close(connId);
        else if (lan.owns(connId)) lan.close(connId);
        else if (ble.owns(connId)) ble.close(connId);
        call.resolve();
    }

    @PluginMethod public void background(PluginCall call) {
        ShareService.update(getContext(), call.getString("text"));
        call.resolve();
    }

    @PluginMethod public void ownApk(PluginCall call) {
        try {
            JSObject o = new JSObject();
            o.put("data", Base64.encodeToString(ApkTool.ownApk(getContext()), Base64.NO_WRAP));
            call.resolve(o);
        } catch (Exception e) {
            call.reject("Could not read this app's installer");
        }
    }

    @PluginMethod public void installApk(PluginCall call) {
        if (!getContext().getPackageManager().canRequestPackageInstalls()) {
            Intent ask = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            startActivityForResult(call, ask, "installAllowed");
            return;
        }
        install(call);
    }

    @ActivityCallback private void installAllowed(PluginCall call, ActivityResult result) {
        if (!getContext().getPackageManager().canRequestPackageInstalls()) {
            call.reject("Installing updates from Organiser was not allowed");
            return;
        }
        install(call);
    }

    private void install(PluginCall call) {
        try {
            byte[] apk = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
            getContext().startActivity(ApkTool.installIntent(getContext(), apk));
            call.resolve();
        } catch (java.io.IOException e) {
            call.reject(e.getMessage());
        } catch (Exception e) {
            call.reject("Could not open the installer");
        }
    }

    @Override protected void handleOnDestroy() {
        if (nearby != null) nearby.shutdown();
        lan.shutdown();
        try { ble.shutdown(); } catch (RuntimeException ignored) {}
        ShareService.update(getContext(), null);
    }
}
