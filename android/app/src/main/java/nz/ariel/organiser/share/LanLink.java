package nz.ariel.organiser.share;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;
import com.getcapacitor.JSObject;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Same Wi-Fi network: DNS-SD through the system's NsdManager, then length-framed TCP, matching desktop/lan.js. */
class LanLink {
    static final String TYPE = "_organiser._tcp";
    private static final String LINK = "lan";
    private static final int MAX_FRAME = 64 * 1024 * 1024;

    interface Done { void ok(String connId); void fail(String message); }

    private static final class Peer { InetAddress host; int port; JSObject advert; String service; }
    private static final class Conn { Socket sock; DataOutputStream out; ExecutorService writer; volatile boolean closed; }

    private final NsdManager nsd;
    private final Sink sink;
    private final Map<String, Peer> peers = new ConcurrentHashMap<>();
    private final Map<String, Conn> conns = new ConcurrentHashMap<>();
    private final ArrayDeque<NsdServiceInfo> toResolve = new ArrayDeque<>();
    private final ExecutorService io = Executors.newCachedThreadPool();
    private boolean resolving = false;
    private String ownFp = "";
    private ServerSocket server;
    private NsdManager.RegistrationListener registration;
    private NsdManager.DiscoveryListener discovery;

    LanLink(Context ctx, Sink sink) {
        this.nsd = (NsdManager) ctx.getSystemService(Context.NSD_SERVICE);
        this.sink = sink;
    }

    boolean owns(String connId) { return connId.startsWith("tcp-"); }

    void start(JSObject advert) throws IOException {
        if (server != null) return;
        ownFp = advert.getString("fp", "");
        server = new ServerSocket(0);
        ServerSocket s = server;
        io.execute(() -> {
            while (!s.isClosed()) {
                try { Socket sock = s.accept(); sink.incoming(wire(sock), LINK); }
                catch (IOException e) { break; }
            }
        });

        NsdServiceInfo info = new NsdServiceInfo();
        info.setServiceName(advert.getString("code", "") + "-" + ownFp.substring(0, Math.min(12, ownFp.length())));
        info.setServiceType(TYPE);
        info.setPort(server.getLocalPort());
        for (String k : new String[]{"fp", "name", "code", "proto", "app", "platform"}) info.setAttribute(k, String.valueOf(advert.opt(k)));
        registration = new NsdManager.RegistrationListener() {
            @Override public void onServiceRegistered(NsdServiceInfo i) {}
            @Override public void onRegistrationFailed(NsdServiceInfo i, int code) {}
            @Override public void onServiceUnregistered(NsdServiceInfo i) {}
            @Override public void onUnregistrationFailed(NsdServiceInfo i, int code) {}
        };
        // Hidden: not announced, so nobody finds this socket; discovering others still runs below.
        if (!advert.optBoolean("hidden", false)) nsd.registerService(info, NsdManager.PROTOCOL_DNS_SD, registration);

        discovery = new NsdManager.DiscoveryListener() {
            @Override public void onDiscoveryStarted(String t) {}
            @Override public void onDiscoveryStopped(String t) {}
            @Override public void onStartDiscoveryFailed(String t, int code) {}
            @Override public void onStopDiscoveryFailed(String t, int code) {}
            @Override public void onServiceFound(NsdServiceInfo i) { resolve(i); }
            @Override public void onServiceLost(NsdServiceInfo i) {
                for (Map.Entry<String, Peer> e : peers.entrySet()) {
                    if (e.getValue().service.equals(i.getServiceName())) { peers.remove(e.getKey()); sink.lost(e.getKey(), LINK); }
                }
            }
        };
        nsd.discoverServices(TYPE, NsdManager.PROTOCOL_DNS_SD, discovery);
    }

    private void resolve(NsdServiceInfo i) {
        if (Build.VERSION.SDK_INT >= 34) { resolveNew(i); return; }
        // Before Android 14 the system resolves one service at a time and fails the rest, so queue them.
        synchronized (toResolve) {
            toResolve.add(i);
            if (resolving) return;
            resolving = true;
        }
        resolveNext();
    }

    @SuppressWarnings("deprecation")
    private void resolveNext() {
        NsdServiceInfo next;
        synchronized (toResolve) {
            next = toResolve.poll();
            if (next == null) { resolving = false; return; }
        }
        nsd.resolveService(next, new NsdManager.ResolveListener() {
            @Override public void onResolveFailed(NsdServiceInfo i, int code) { resolveNext(); }
            @Override public void onServiceResolved(NsdServiceInfo i) { resolved(i, i.getHost()); resolveNext(); }
        });
    }

    @RequiresApi(34)
    private void resolveNew(NsdServiceInfo i) {
        nsd.registerServiceInfoCallback(i, io, new NsdManager.ServiceInfoCallback() {
            @Override public void onServiceInfoCallbackRegistrationFailed(int code) {}
            @Override public void onServiceUpdated(@NonNull NsdServiceInfo s) {
                // Prefer IPv4: the PC side listens on IPv4 only.
                InetAddress pick = null;
                for (InetAddress a : s.getHostAddresses()) if (pick == null || (a instanceof java.net.Inet4Address && !(pick instanceof java.net.Inet4Address))) pick = a;
                if (pick != null) resolved(s, pick);
                try { nsd.unregisterServiceInfoCallback(this); } catch (IllegalArgumentException ignored) {}
            }
            @Override public void onServiceLost() {}
            @Override public void onServiceInfoCallbackUnregistered() {}
        });
    }

    private static String attr(NsdServiceInfo i, String k) {
        byte[] v = i.getAttributes().get(k);
        return v == null ? "" : new String(v, StandardCharsets.UTF_8);
    }

    private void resolved(NsdServiceInfo i, InetAddress host) {
        String fp = attr(i, "fp");
        if (fp.isEmpty() || fp.equals(ownFp) || host == null) return;
        JSObject a = new JSObject();
        a.put("fp", fp); a.put("name", attr(i, "name")); a.put("code", attr(i, "code"));
        int proto = 0;
        try { proto = Integer.parseInt(attr(i, "proto")); } catch (NumberFormatException ignored) {}
        a.put("proto", proto); a.put("app", attr(i, "app")); a.put("platform", attr(i, "platform"));
        Peer p = new Peer();
        p.host = host; p.port = i.getPort(); p.advert = a; p.service = i.getServiceName();
        peers.put("lan:" + fp, p);
        sink.found("lan:" + fp, LINK, a, false);
    }

    private String wire(Socket sock) throws IOException {
        String connId = "tcp-" + UUID.randomUUID().toString().substring(0, 12);
        Conn c = new Conn();
        c.sock = sock;
        sock.setTcpNoDelay(true);
        c.out = new DataOutputStream(new BufferedOutputStream(sock.getOutputStream(), 65536));
        c.writer = Executors.newSingleThreadExecutor();
        conns.put(connId, c);
        DataInputStream in = new DataInputStream(new BufferedInputStream(sock.getInputStream(), 65536));
        io.execute(() -> {
            try {
                for (;;) {
                    int len = in.readInt();
                    if (len < 0 || len > MAX_FRAME) break;
                    byte[] msg = new byte[len];
                    in.readFully(msg);
                    sink.data(connId, msg);
                }
            } catch (IOException ignored) {
            } finally {
                drop(connId);
            }
        });
        return connId;
    }

    private void drop(String connId) {
        Conn c = conns.remove(connId);
        if (c == null) return;
        c.closed = true;
        try { c.sock.close(); } catch (IOException ignored) {}
        c.writer.shutdown();
        sink.closed(connId);
    }

    void connect(String peerId, Done done) {
        Peer p = peers.get(peerId);
        if (p == null) { done.fail("That person is no longer on Wi-Fi"); return; }
        io.execute(() -> {
            Socket sock = new Socket();
            try {
                sock.connect(new InetSocketAddress(p.host, p.port), 8000);
                done.ok(wire(sock));
            } catch (IOException e) {
                try { sock.close(); } catch (IOException ignored) {}
                done.fail("Could not reach them over Wi-Fi");
            }
        });
    }

    void send(String connId, byte[] bytes, Done done) {
        Conn c = conns.get(connId);
        if (c == null) { done.fail("closed"); return; }
        c.writer.execute(() -> {
            try {
                c.out.writeInt(bytes.length);
                c.out.write(bytes);
                c.out.flush();
                done.ok(connId);
            } catch (IOException e) {
                done.fail("Send failed");
                drop(connId);
            }
        });
    }

    void close(String connId) { io.execute(() -> drop(connId)); }

    /** Stops being findable and taking new connections; open connections carry on. */
    void stop() {
        if (server == null) return;
        try { nsd.unregisterService(registration); } catch (IllegalArgumentException ignored) {}
        try { nsd.stopServiceDiscovery(discovery); } catch (IllegalArgumentException ignored) {}
        try { server.close(); } catch (IOException ignored) {}
        server = null;
        for (String peerId : peers.keySet()) sink.lost(peerId, LINK);
        peers.clear();
    }

    void shutdown() {
        stop();
        for (String id : conns.keySet()) drop(id);
        io.shutdownNow();
    }
}
