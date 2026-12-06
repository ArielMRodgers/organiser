package nz.ariel.organiser.share;

import android.content.Context;
import androidx.annotation.NonNull;
import com.getcapacitor.JSObject;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.nearby.Nearby;
import com.google.android.gms.nearby.connection.AdvertisingOptions;
import com.google.android.gms.nearby.connection.BandwidthInfo;
import com.google.android.gms.nearby.connection.ConnectionInfo;
import com.google.android.gms.nearby.connection.ConnectionLifecycleCallback;
import com.google.android.gms.nearby.connection.ConnectionResolution;
import com.google.android.gms.nearby.connection.ConnectionsClient;
import com.google.android.gms.nearby.connection.ConnectionsStatusCodes;
import com.google.android.gms.nearby.connection.DiscoveredEndpointInfo;
import com.google.android.gms.nearby.connection.DiscoveryOptions;
import com.google.android.gms.nearby.connection.EndpointDiscoveryCallback;
import com.google.android.gms.nearby.connection.Payload;
import com.google.android.gms.nearby.connection.PayloadCallback;
import com.google.android.gms.nearby.connection.PayloadTransferUpdate;
import com.google.android.gms.nearby.connection.Strategy;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Phone to phone through Google Nearby Connections: Bluetooth first, upgrading to Wi-Fi Direct when it can. */
class NearbyLink {
    static final String SERVICE_ID = "nz.ariel.organiser.share";
    private static final String LINK = "nearby";
    // The largest real message is the app itself; matches the cap on the other links.
    private static final int MAX_MESSAGE = 64 * 1024 * 1024;

    interface Done { void ok(String connId); void fail(String message); }

    private final ConnectionsClient client;
    private final Sink sink;
    private final Map<String, JSObject> adverts = new ConcurrentHashMap<>();
    private final Map<String, Boolean> wifi = new ConcurrentHashMap<>();
    private final Map<String, Done> pending = new ConcurrentHashMap<>();
    private final Map<String, Boolean> connected = new ConcurrentHashMap<>();
    private final ExecutorService streams = Executors.newCachedThreadPool();
    private byte[] localInfo = new byte[0];
    private boolean running = false;
    /** Why Nearby last refused to start, shown in the share panel; null when it started. */
    volatile String startError = null;

    NearbyLink(Context ctx, Sink sink) {
        this.client = Nearby.getConnectionsClient(ctx);
        this.sink = sink;
    }

    // The endpoint info has little room, so the advert is packed: 32 fingerprint bytes, then short fields.
    static byte[] pack(JSObject a) {
        byte[] fp = hex(a.getString("fp", ""));
        byte[] code = a.getString("code", "").getBytes(StandardCharsets.UTF_8);
        byte[] app = a.getString("app", "").getBytes(StandardCharsets.UTF_8);
        byte[] platform = a.getString("platform", "").getBytes(StandardCharsets.UTF_8);
        byte[] name = truncate(a.getString("name", "").getBytes(StandardCharsets.UTF_8), 48);
        ByteBuffer b = ByteBuffer.allocate(1 + fp.length + 4 + code.length + app.length + platform.length + name.length);
        b.put((byte) fp.length).put(fp).put((byte) a.getInteger("proto", 0).intValue());
        b.put((byte) code.length).put(code).put((byte) app.length).put(app).put((byte) platform.length).put(platform);
        b.put(name);
        return b.array();
    }

    static JSObject unpack(byte[] info) {
        ByteBuffer b = ByteBuffer.wrap(info);
        byte[] fp = new byte[b.get() & 0xff]; b.get(fp);
        int proto = b.get() & 0xff;
        String code = str(b, b.get() & 0xff), app = str(b, b.get() & 0xff), platform = str(b, b.get() & 0xff);
        String name = str(b, b.remaining()).replace("\0", "");
        JSObject a = new JSObject();
        a.put("fp", toHex(fp)); a.put("name", name); a.put("code", code); a.put("proto", proto); a.put("app", app); a.put("platform", platform);
        return a;
    }

    private static String str(ByteBuffer b, int n) { byte[] s = new byte[n]; b.get(s); return new String(s, StandardCharsets.UTF_8); }
    private static byte[] truncate(byte[] s, int max) {
        if (s.length <= max) return s;
        int n = max;
        while (n > 0 && (s[n] & 0xc0) == 0x80) n--; // never cut a character in half
        byte[] out = new byte[n]; System.arraycopy(s, 0, out, 0, n); return out;
    }
    private static byte[] hex(String h) {
        byte[] out = new byte[h.length() / 2];
        for (int i = 0; i < out.length; i++) out[i] = (byte) Integer.parseInt(h.substring(i * 2, i * 2 + 2), 16);
        return out;
    }
    private static String toHex(byte[] b) {
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format("%02x", x));
        return s.toString();
    }

    private static String connId(String endpointId) { return "nb-" + endpointId; }
    private static String endpoint(String connId) { return connId.substring(3); }

    private final PayloadCallback payloads = new PayloadCallback() {
        @Override public void onPayloadReceived(@NonNull String endpointId, @NonNull Payload p) {
            if (p.getType() == Payload.Type.BYTES && p.asBytes() != null) {
                sink.data(connId(endpointId), p.asBytes());
            } else if (p.getType() == Payload.Type.STREAM && p.asStream() != null) {
                // One stream payload is one whole message; read it off the callback thread.
                InputStream in = p.asStream().asInputStream();
                streams.execute(() -> {
                    try (InputStream s = in) {
                        ByteArrayOutputStream out = new ByteArrayOutputStream();
                        byte[] buf = new byte[65536];
                        for (int n; (n = s.read(buf)) != -1; ) {
                            out.write(buf, 0, n);
                            if (out.size() > MAX_MESSAGE) throw new java.io.IOException("message too big");
                        }
                        sink.data(connId(endpointId), out.toByteArray());
                    } catch (Exception e) {
                        close(connId(endpointId));
                    }
                });
            }
        }
        @Override public void onPayloadTransferUpdate(@NonNull String endpointId, @NonNull PayloadTransferUpdate u) {}
    };

    private final ConnectionLifecycleCallback lifecycle = new ConnectionLifecycleCallback() {
        @Override public void onConnectionInitiated(@NonNull String endpointId, @NonNull ConnectionInfo info) {
            // Both ends always accept: who someone is gets checked by the app's own key exchange, not here.
            client.acceptConnection(endpointId, payloads);
            if (info.isIncomingConnection()) {
                try { adverts.put(endpointId, unpack(info.getEndpointInfo())); } catch (Exception ignored) {}
            }
        }
        @Override public void onConnectionResult(@NonNull String endpointId, @NonNull ConnectionResolution r) {
            Done d = pending.remove(endpointId);
            if (r.getStatus().getStatusCode() == ConnectionsStatusCodes.STATUS_OK) {
                connected.put(endpointId, true);
                if (d != null) d.ok(connId(endpointId)); else sink.incoming(connId(endpointId), LINK);
            } else if (d != null) {
                d.fail("Could not connect over Nearby");
            }
        }
        @Override public void onDisconnected(@NonNull String endpointId) {
            if (connected.remove(endpointId) != null) sink.closed(connId(endpointId));
        }
        @Override public void onBandwidthChanged(@NonNull String endpointId, @NonNull BandwidthInfo b) {
            boolean high = b.getQuality() == BandwidthInfo.Quality.HIGH;
            JSObject a = adverts.get(endpointId);
            if (a != null && high && !Boolean.TRUE.equals(wifi.put(endpointId, true))) sink.found("nearby:" + endpointId, LINK, a, true);
        }
    };

    private final EndpointDiscoveryCallback discovery = new EndpointDiscoveryCallback() {
        @Override public void onEndpointFound(@NonNull String endpointId, @NonNull DiscoveredEndpointInfo info) {
            if (!SERVICE_ID.equals(info.getServiceId())) return;
            JSObject a;
            try { a = unpack(info.getEndpointInfo()); } catch (Exception e) { return; }
            adverts.put(endpointId, a);
            sink.found("nearby:" + endpointId, LINK, a, Boolean.TRUE.equals(wifi.get(endpointId)));
        }
        @Override public void onEndpointLost(@NonNull String endpointId) {
            sink.lost("nearby:" + endpointId, LINK);
        }
    };

    void start(JSObject advert) {
        localInfo = pack(advert);
        running = true;
        startError = null;
        sink.linksChanged();
        // Hidden: discovering others still works, and a discoverer can request a connection without advertising.
        // Failures used to be dropped, so a refused search looked like nobody being nearby.
        if (!advert.optBoolean("hidden", false))
            client.startAdvertising(localInfo, SERVICE_ID, lifecycle, new AdvertisingOptions.Builder().setStrategy(Strategy.P2P_CLUSTER).build())
                .addOnFailureListener(e -> failed("couldn't announce", e));
        client.startDiscovery(SERVICE_ID, discovery, new DiscoveryOptions.Builder().setStrategy(Strategy.P2P_CLUSTER).build())
            .addOnFailureListener(e -> failed("couldn't search", e));
    }

    private void failed(String what, Exception e) {
        String why = e instanceof ApiException ? ConnectionsStatusCodes.getStatusCodeString(((ApiException) e).getStatusCode()) : String.valueOf(e.getMessage());
        startError = "Nearby " + what + " (" + why + ")";
        sink.linksChanged();
    }

    void stop() {
        if (!running) return;
        running = false;
        client.stopAdvertising();
        client.stopDiscovery();
        for (String id : adverts.keySet()) if (!connected.containsKey(id)) sink.lost("nearby:" + id, LINK);
    }

    void connect(String peerId, Done done) {
        String endpointId = peerId.substring("nearby:".length());
        if (connected.containsKey(endpointId)) { done.ok(connId(endpointId)); return; }
        pending.put(endpointId, done);
        client.requestConnection(localInfo, endpointId, lifecycle).addOnFailureListener(e -> {
            Done d = pending.remove(endpointId);
            if (d != null) d.fail("Could not connect over Nearby: " + e.getMessage());
        });
    }

    boolean owns(String connId) { return connId.startsWith("nb-"); }

    void send(String connId, byte[] bytes, Done done) {
        Payload p = bytes.length <= ConnectionsClient.MAX_BYTES_DATA_SIZE
            ? Payload.fromBytes(bytes)
            : Payload.fromStream(new ByteArrayInputStream(bytes));
        client.sendPayload(endpoint(connId), p)
            .addOnSuccessListener(v -> done.ok(connId))
            .addOnFailureListener(e -> done.fail("Send failed: " + e.getMessage()));
    }

    void close(String connId) {
        String endpointId = endpoint(connId);
        client.disconnectFromEndpoint(endpointId);
        if (connected.remove(endpointId) != null) sink.closed(connId);
    }

    void shutdown() {
        stop();
        client.stopAllEndpoints();
        streams.shutdownNow();
    }
}
