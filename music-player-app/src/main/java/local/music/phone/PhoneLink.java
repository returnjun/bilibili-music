package local.music.phone;

import jakarta.annotation.PreDestroy;
import org.apache.catalina.Service;
import org.apache.catalina.connector.Connector;
import org.springframework.boot.web.embedded.tomcat.TomcatWebServer;
import org.springframework.boot.web.servlet.context.ServletWebServerApplicationContext;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.SocketException;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/** One explicitly opened IPv4 interface and one paired browser. No change to the loopback connector. */
@Component
public final class PhoneLink {
    record Network(String ip, String name, int prefix) {
        boolean accepts(String peer) {
            if (!peer.matches("[0-9.]{7,15}")) return false;
            try {
                InetAddress source = InetAddress.getByName(peer);
                if (!(source instanceof Inet4Address) || !source.isSiteLocalAddress()) return false;
                byte[] local = InetAddress.getByName(ip).getAddress(), remote = source.getAddress();
                for (int bit = 0; bit < prefix; bit++) {
                    if (((local[bit / 8] ^ remote[bit / 8]) & (128 >> (bit % 8))) != 0) return false;
                }
                return true;
            } catch (java.net.UnknownHostException invalid) {
                return false;
            }
        }
    }

    record Status(List<Network> networks, String url, String code, boolean paired,
                  boolean speaker, boolean sharing, long expiresAt) {}

    private final ServletWebServerApplicationContext context;
    private final SecureRandom random = new SecureRandom();
    private final java.util.concurrent.ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor(task -> {
        Thread thread = new Thread(task, "phone-link-expiry");
        thread.setDaemon(true);
        return thread;
    });
    private Connector connector;
    private Network selected;
    private String code, session, mediaTicket, computerLibrary, phoneLibrary;
    private int attempts;
    private long expiresAt;
    private boolean speaker, sharing;

    PhoneLink(ServletWebServerApplicationContext context) {
        this.context = context;
    }

    private static List<Network> networks() {
        var list = new ArrayList<Network>();
        try {
            for (NetworkInterface nic : NetworkInterface.networkInterfaces().toList()) {
                if (!nic.isUp() || nic.isLoopback() || nic.isVirtual() || nic.isPointToPoint()) continue;
                String name = nic.getDisplayName();
                if (name.toLowerCase(Locale.ROOT).matches(".*(virtual|hyper-v|zerotier|wsl|wireguard|tailscale|vpn|docker|tap-windows|vmware|loopback).*")) continue;
                for (InterfaceAddress entry : nic.getInterfaceAddresses()) {
                    var address = entry.getAddress();
                    if (address instanceof Inet4Address && address.isSiteLocalAddress()
                            && entry.getNetworkPrefixLength() >= 8 && entry.getNetworkPrefixLength() <= 30) {
                        list.add(new Network(address.getHostAddress(), name, entry.getNetworkPrefixLength()));
                    }
                }
            }
        } catch (SocketException error) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "无法读取本机网卡。");
        }
        list.sort(Comparator.comparing(network -> !network.name.toLowerCase(Locale.ROOT).matches(".*(wi-fi|wireless|wlan|802\\.11).*")));
        return list;
    }

    synchronized Status status() {
        return new Status(networks(), selected == null ? null : "http://" + selected.ip + ":" + connector.getPort() + "/",
                code, session != null, speaker, sharing, expiresAt);
    }

    synchronized Status open(String ip, boolean allowSpeaker, boolean shareLibrary) {
        if (connector != null) throw new ResponseStatusException(HttpStatus.CONFLICT, "已有手机连接，请先关闭。");
        var network = networks().stream().filter(n -> n.ip.equals(ip)).findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "请重新选择局域网地址。"));
        var server = (TomcatWebServer) context.getWebServer();
        Service service = server.getTomcat().getService();
        Connector extra = new Connector("org.apache.coyote.http11.Http11NioProtocol");
        extra.setPort(server.getPort());
        extra.setThrowOnFailure(true);
        if (!extra.setProperty("address", ip)) throw new IllegalStateException("Cannot bind LAN address");
        extra.setProperty("maxThreads", "24");
        extra.setProperty("connectionTimeout", "15000");
        try {
            service.addConnector(extra);
            if (!extra.getState().isAvailable() || extra.getLocalPort() != server.getPort()) throw new IllegalStateException();
        } catch (RuntimeException unavailable) {
            service.removeConnector(extra);
            throw new ResponseStatusException(HttpStatus.CONFLICT, "无法在所选网卡使用播放器端口，请检查网卡或端口占用。");
        }
        connector = extra;
        selected = network;
        code = Integer.toString(10_000_000 + random.nextInt(90_000_000));
        attempts = 0;
        speaker = allowSpeaker;
        sharing = shareLibrary;
        expireAfter(Duration.ofMinutes(5));
        return status();
    }

    private void expireAfter(Duration lifetime) {
        long deadline = System.currentTimeMillis() + lifetime.toMillis();
        expiresAt = deadline;
        timer.schedule(() -> stop(deadline), lifetime.toMillis(), TimeUnit.MILLISECONDS);
    }

    synchronized boolean accepts(String local, String remote) {
        return selected != null && selected.ip.equals(local) && System.currentTimeMillis() < expiresAt && selected.accepts(remote);
    }

    synchronized String pair(String attempt) {
        if (code == null || System.currentTimeMillis() >= expiresAt) throw new ResponseStatusException(HttpStatus.GONE, "配对码已失效。");
        if (attempts >= 8) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "请在电脑重新开启手机连接。");
        if (!code.equals(attempt)) {
            attempts++;
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "配对码不正确。");
        }
        code = null;
        session = HexFormat.of().formatHex(random.generateSeed(32));
        mediaTicket = HexFormat.of().formatHex(random.generateSeed(24));
        expireAfter(Duration.ofHours(12));
        return session;
    }

    public synchronized boolean authorized(String value) {
        return session != null && session.equals(value) && System.currentTimeMillis() < expiresAt;
    }

    // Some system media players issue their own HTTP range requests without
    // browser cookies. This separate ticket grants only packaged audio access.
    synchronized String mediaTicket() {
        return System.currentTimeMillis() < expiresAt ? mediaTicket : null;
    }

    public synchronized boolean speakerEnabled() {
        return speaker && session != null && System.currentTimeMillis() < expiresAt;
    }

    synchronized boolean sharingEnabled() {
        return sharing;
    }

    // Exchange only the user-selected, portable playlist archive. No persistent server library.
    synchronized void publish(boolean fromDesktop, String archive) {
        if (!sharing || connector == null) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        if (fromDesktop) computerLibrary = archive;
        else phoneLibrary = archive;
    }

    synchronized String receive(boolean onDesktop) {
        if (!sharing || connector == null) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        return onDesktop ? phoneLibrary : computerLibrary;
    }

    void close() {
        stop(0);
    }

    public record Closed() {}

    private void stop(long deadline) {
        Connector old;
        synchronized (this) {
            if (connector == null || (deadline != 0 && expiresAt != deadline)) return;
            old = connector;
            connector = null;
            selected = null;
            session = code = mediaTicket = computerLibrary = phoneLibrary = null;
            sharing = speaker = false;
            expiresAt = 0;
        }
        context.publishEvent(new Closed());
        old.getService().removeConnector(old);
        try {
            old.destroy();
        } catch (org.apache.catalina.LifecycleException e) {
            throw new IllegalStateException("Cannot release phone connector", e);
        }
    }

    @PreDestroy
    void shutdown() {
        timer.shutdownNow();
        close();
    }
}
