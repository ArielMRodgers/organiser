package nz.ariel.organiser.share;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattServer;
import android.bluetooth.BluetoothGattServerCallback;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.BluetoothStatusCodes;
import android.bluetooth.le.AdvertiseCallback;
import android.bluetooth.le.AdvertiseData;
import android.bluetooth.le.AdvertiseSettings;
import android.bluetooth.le.BluetoothLeAdvertiser;
import android.content.Context;
import android.os.Build;
import android.os.ParcelUuid;
import com.getcapacitor.JSObject;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

/**
 * The phone as a Bluetooth LE peripheral, for PCs (Web Bluetooth can only be the central).
 * Layout shared with www/js/share/desktop-transport.js: the PC writes RX, the phone notifies TX, INFO holds the advert.
 */
// SharePlugin checks the Bluetooth permissions before it starts this link.
@SuppressLint("MissingPermission")
class BleLink {
    static final UUID SERVICE = UUID.fromString("a7e3c1f0-5b2d-4e8a-9c61-0f2b7d4e9a10");
    static final UUID RX = UUID.fromString("a7e3c1f0-5b2d-4e8a-9c61-0f2b7d4e9a11");
    static final UUID TX = UUID.fromString("a7e3c1f0-5b2d-4e8a-9c61-0f2b7d4e9a12");
    static final UUID INFO = UUID.fromString("a7e3c1f0-5b2d-4e8a-9c61-0f2b7d4e9a13");
    private static final UUID CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");
    private static final String LINK = "ble";

    interface Done { void ok(String connId); void fail(String message); }

    private static final class Central {
        BluetoothDevice device;
        boolean announced = false;
        int mtu = 23;
        final ByteArrayOutputStream prepared = new ByteArrayOutputStream();
        final Semaphore sent = new Semaphore(0);
        final ExecutorService writer = Executors.newSingleThreadExecutor();
        // Reassembly of 4-byte length-prefixed messages from the PC's chunks.
        final byte[] head = new byte[4];
        int headLen = 0, filled = 0;
        byte[] msg = null;
    }

    private final Context ctx;
    private final BluetoothManager manager;
    private final Sink sink;
    private final Map<String, Central> centrals = new ConcurrentHashMap<>();
    private BluetoothGattServer server;
    private BluetoothGattCharacteristic tx;
    private byte[] info = new byte[0];
    private boolean advertising = false;

    BleLink(Context ctx, Sink sink) {
        this.ctx = ctx;
        this.manager = (BluetoothManager) ctx.getSystemService(Context.BLUETOOTH_SERVICE);
        this.sink = sink;
    }

    static String unavailable(Context ctx) {
        BluetoothManager m = (BluetoothManager) ctx.getSystemService(Context.BLUETOOTH_SERVICE);
        BluetoothAdapter a = m == null ? null : m.getAdapter();
        if (a == null) return "This phone has no Bluetooth";
        if (!a.isEnabled()) return "Bluetooth is off";
        if (!a.isMultipleAdvertisementSupported() || a.getBluetoothLeAdvertiser() == null) return "This phone can't be found by a PC over Bluetooth";
        return null;
    }

    boolean owns(String connId) { return connId.startsWith("ble-"); }
    private static String connId(BluetoothDevice d) { return "ble-" + d.getAddress(); }

    private void feed(String connId, Central c, byte[] bytes) {
        int i = 0;
        while (i < bytes.length) {
            if (c.msg == null) {
                int n = Math.min(4 - c.headLen, bytes.length - i);
                System.arraycopy(bytes, i, c.head, c.headLen, n);
                c.headLen += n; i += n;
                if (c.headLen < 4) return;
                int len = ByteBuffer.wrap(c.head).getInt();
                if (len < 0 || len > 64 * 1024 * 1024) { close(connId); return; }
                c.msg = new byte[len]; c.filled = 0; c.headLen = 0;
            }
            int n = Math.min(c.msg.length - c.filled, bytes.length - i);
            System.arraycopy(bytes, i, c.msg, c.filled, n);
            c.filled += n; i += n;
            if (c.filled == c.msg.length) { byte[] done = c.msg; c.msg = null; sink.data(connId, done); }
        }
    }

    private final BluetoothGattServerCallback callback = new BluetoothGattServerCallback() {
        @Override public void onConnectionStateChange(BluetoothDevice d, int status, int state) {
            String id = connId(d);
            if (state == BluetoothProfile.STATE_CONNECTED && !centrals.containsKey(id)) {
                // Not a share line yet: it becomes one when the PC subscribes to TX (see onDescriptorWriteRequest).
                // Until then the phone's hello would be lost, and a watch or headphones never subscribe at all.
                Central c = new Central();
                c.device = d;
                centrals.put(id, c);
            } else if (state == BluetoothProfile.STATE_DISCONNECTED) {
                Central c = centrals.remove(id);
                if (c != null) { c.writer.shutdownNow(); if (c.announced) sink.closed(id); }
            }
        }
        @Override public void onMtuChanged(BluetoothDevice d, int mtu) {
            Central c = centrals.get(connId(d));
            if (c != null) c.mtu = mtu;
        }
        @Override public void onCharacteristicReadRequest(BluetoothDevice d, int req, int offset, BluetoothGattCharacteristic ch) {
            if (!INFO.equals(ch.getUuid()) || offset > info.length) { server.sendResponse(d, req, BluetoothGatt.GATT_FAILURE, offset, null); return; }
            server.sendResponse(d, req, BluetoothGatt.GATT_SUCCESS, offset, Arrays.copyOfRange(info, offset, info.length));
        }
        @Override public void onCharacteristicWriteRequest(BluetoothDevice d, int req, BluetoothGattCharacteristic ch, boolean prepared, boolean needsResponse, int offset, byte[] value) {
            String id = connId(d);
            Central c = centrals.get(id);
            boolean ok = c != null && c.announced && RX.equals(ch.getUuid());
            if (ok) {
                // A chunk longer than the link's packet size arrives as a prepared (queued) write, committed in onExecuteWrite.
                if (prepared) c.prepared.write(value, 0, value.length); else feed(id, c, value);
            }
            if (needsResponse) server.sendResponse(d, req, ok ? BluetoothGatt.GATT_SUCCESS : BluetoothGatt.GATT_FAILURE, offset, value);
        }
        @Override public void onExecuteWrite(BluetoothDevice d, int req, boolean execute) {
            String id = connId(d);
            Central c = centrals.get(id);
            if (c != null) {
                if (execute) feed(id, c, c.prepared.toByteArray());
                c.prepared.reset();
            }
            server.sendResponse(d, req, BluetoothGatt.GATT_SUCCESS, 0, null);
        }
        @Override public void onDescriptorWriteRequest(BluetoothDevice d, int req, BluetoothGattDescriptor desc, boolean prepared, boolean needsResponse, int offset, byte[] value) {
            if (needsResponse) server.sendResponse(d, req, BluetoothGatt.GATT_SUCCESS, offset, value);
            String id = connId(d);
            Central c = centrals.get(id);
            boolean subscribe = CCCD.equals(desc.getUuid()) && TX.equals(desc.getCharacteristic().getUuid())
                && Arrays.equals(value, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
            if (c != null && subscribe && !c.announced) { c.announced = true; sink.incoming(id, LINK); }
        }
        @Override public void onDescriptorReadRequest(BluetoothDevice d, int req, int offset, BluetoothGattDescriptor desc) {
            server.sendResponse(d, req, BluetoothGatt.GATT_SUCCESS, 0, BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE);
        }
        @Override public void onNotificationSent(BluetoothDevice d, int status) {
            Central c = centrals.get(connId(d));
            if (c != null) c.sent.release();
        }
    };

    private final AdvertiseCallback advertiseCallback = new AdvertiseCallback() {
        @Override public void onStartFailure(int errorCode) { advertising = false; }
    };

    void start(JSObject advert) {
        info = advert.toString().getBytes(StandardCharsets.UTF_8);
        if (server == null) {
            server = manager.openGattServer(ctx, callback);
            BluetoothGattService s = new BluetoothGattService(SERVICE, BluetoothGattService.SERVICE_TYPE_PRIMARY);
            BluetoothGattCharacteristic rx = new BluetoothGattCharacteristic(RX,
                BluetoothGattCharacteristic.PROPERTY_WRITE, BluetoothGattCharacteristic.PERMISSION_WRITE);
            tx = new BluetoothGattCharacteristic(TX,
                BluetoothGattCharacteristic.PROPERTY_NOTIFY, BluetoothGattCharacteristic.PERMISSION_READ);
            tx.addDescriptor(new BluetoothGattDescriptor(CCCD, BluetoothGattDescriptor.PERMISSION_READ | BluetoothGattDescriptor.PERMISSION_WRITE));
            BluetoothGattCharacteristic inf = new BluetoothGattCharacteristic(INFO,
                BluetoothGattCharacteristic.PROPERTY_READ, BluetoothGattCharacteristic.PERMISSION_READ);
            s.addCharacteristic(rx); s.addCharacteristic(tx); s.addCharacteristic(inf);
            server.addService(s);
        }
        BluetoothLeAdvertiser adv = manager.getAdapter().getBluetoothLeAdvertiser();
        if (adv == null || advertising) return;
        String fp = advert.getString("fp", "");
        byte[] fpHead = new byte[4];
        for (int i = 0; i < 4 && i * 2 + 2 <= fp.length(); i++) fpHead[i] = (byte) Integer.parseInt(fp.substring(i * 2, i * 2 + 2), 16);
        AdvertiseSettings settings = new AdvertiseSettings.Builder()
            .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
            .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_MEDIUM)
            .setConnectable(true).build();
        // The 128-bit service id fills most of the main packet, so the fingerprint prefix goes in the scan response.
        AdvertiseData data = new AdvertiseData.Builder().addServiceUuid(new ParcelUuid(SERVICE)).setIncludeDeviceName(false).build();
        AdvertiseData scan = new AdvertiseData.Builder().addServiceData(new ParcelUuid(SERVICE), fpHead).setIncludeDeviceName(false).build();
        advertising = true;
        adv.startAdvertising(settings, data, scan, advertiseCallback);
    }

    void connect(String peerId, Done done) {
        done.fail("Over Bluetooth the PC has to connect to the phone");
    }

    @SuppressWarnings("deprecation")
    private boolean notify(Central c, byte[] chunk) {
        if (Build.VERSION.SDK_INT >= 33) {
            return server.notifyCharacteristicChanged(c.device, tx, false, chunk) == BluetoothStatusCodes.SUCCESS;
        }
        tx.setValue(chunk);
        return server.notifyCharacteristicChanged(c.device, tx, false);
    }

    void send(String connId, byte[] bytes, Done done) {
        Central c = centrals.get(connId);
        if (c == null || !c.announced || server == null) { done.fail("closed"); return; }
        c.writer.execute(() -> {
            ByteBuffer all = ByteBuffer.allocate(4 + bytes.length).putInt(bytes.length).put(bytes);
            byte[] frame = all.array();
            int size = Math.max(20, c.mtu - 3);
            try {
                for (int i = 0; i < frame.length; i += size) {
                    byte[] chunk = Arrays.copyOfRange(frame, i, Math.min(frame.length, i + size));
                    // One notification in flight at a time; the stack reports each in onNotificationSent.
                    if (!notify(c, chunk) || !c.sent.tryAcquire(5, TimeUnit.SECONDS)) throw new IllegalStateException("Bluetooth send stalled");
                }
                done.ok(connId);
            } catch (Exception e) {
                done.fail("Send failed");
            }
        });
    }

    void close(String connId) {
        Central c = centrals.get(connId);
        if (c != null && server != null) server.cancelConnection(c.device);
    }

    /** Stops being findable; a PC already connected stays connected. */
    void stop() {
        if (!advertising) return;
        advertising = false;
        BluetoothAdapter a = manager.getAdapter();
        if (a != null && a.getBluetoothLeAdvertiser() != null) a.getBluetoothLeAdvertiser().stopAdvertising(advertiseCallback);
    }

    void shutdown() {
        stop();
        for (Central c : centrals.values()) c.writer.shutdownNow();
        centrals.clear();
        if (server != null) { server.close(); server = null; }
    }
}
