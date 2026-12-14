package local.music.playback;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PreDestroy;
import local.music.catalog.domain.VideoReference;
import local.music.phone.PhoneAccess;
import local.music.phone.PhoneLink;
import local.music.playback.infrastructure.EdgePlayerWindow;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.event.EventListener;
import org.springframework.http.HttpHeaders;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import java.io.IOException;
import java.util.Set;
import java.util.regex.Pattern;

/** One PC speaker. The loopback endpoint and paired, opt-in phone endpoint share exclusive ownership. */
@Configuration(proxyBeanMethods = false)
@EnableWebSocket
public class PlaybackWindowConfiguration extends TextWebSocketHandler implements WebSocketConfigurer {
    private static final Set<String> HOSTS = Set.of("127.0.0.1", "localhost", "[::1]");
    private static final Pattern SESSION = Pattern.compile("[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}");
    private final ObjectMapper json;
    private final boolean enabled;
    private final PhoneLink phone;
    private WebSocketSession owner;
    private EdgePlayerWindow window;

    public PlaybackWindowConfiguration(ObjectMapper json, PhoneLink phone, @Value("${music.player.window.enabled:true}") boolean enabled) {
        this.json = json;
        this.phone = phone;
        this.enabled = enabled;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        // Spring also enforces same-origin on the handshake.
        registry.addHandler(this, "/api/playback/window", PhoneAccess.SPEAKER);
    }

    private boolean phoneSpeaker(WebSocketSession socket) {
        return socket.getUri() != null && PhoneAccess.SPEAKER.equals(socket.getUri().getPath());
    }

    private boolean paired(WebSocketSession socket) {
        if (!phone.speakerEnabled()) return false;
        String prefix = PhoneAccess.COOKIE + "=";
        for (String cookies : socket.getHandshakeHeaders().getOrEmpty(HttpHeaders.COOKIE)) {
            for (String value : cookies.split(";\\s*")) {
                if (value.startsWith(prefix) && phone.authorized(value.substring(prefix.length()))) return true;
            }
        }
        return false;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) throws IOException {
        var uri = session.getUri();
        var remote = session.getRemoteAddress();
        var local = session.getLocalAddress();
        if (!enabled || uri == null || uri.getHost() == null || remote == null || local == null
                || !("http://" + uri.getRawAuthority()).equals(session.getHandshakeHeaders().getOrigin())
                || (phoneSpeaker(session) ? !paired(session) || local.getAddress().isLoopbackAddress()
                : !HOSTS.contains(uri.getHost()) || !remote.getAddress().isLoopbackAddress() || !local.getAddress().isLoopbackAddress())) {
            session.close(CloseStatus.POLICY_VIOLATION);
            return;
        }
        session.setTextMessageSizeLimit(1024);
    }

    @Override
    protected synchronized void handleTextMessage(WebSocketSession session, TextMessage message) throws IOException {
        if (!enabled || !session.isOpen()) return;
        if (phoneSpeaker(session) && !paired(session)) {
            session.close(CloseStatus.POLICY_VIOLATION);
            return;
        }
        if (owner != null && owner != session) {
            session.close(CloseStatus.POLICY_VIOLATION.withReason("player busy"));
            return;
        }
        var command = json.readTree(message.getPayload());
        if (command == null || !command.isObject() || !SESSION.matcher(command.path("token").asText()).matches()) {
            session.close(CloseStatus.BAD_DATA);
            return;
        }
        if (window == null) {
            if (!"load".equals(command.path("action").asText()) || !VideoReference.isBvid(command.path("bvid").asText())
                    || !command.path("page").isInt() || command.path("page").intValue() <= 0
                    || !command.path("start").isInt() || command.path("start").intValue() < 0) {
                session.close(CloseStatus.BAD_DATA);
                return;
            }
            window = new EdgePlayerWindow(session.getLocalAddress().getPort(), line -> {
                try {
                    if (session.isOpen()) session.sendMessage(new TextMessage(line));
                } catch (IOException | IllegalStateException closed) {
                    disconnect(session);
                }
            }, () -> disconnect(session));
            owner = session;
        }
        // Re-encode one command per line even if the incoming JSON contained newlines.
        window.send(json.writeValueAsString(command));
    }

    private void disconnect(WebSocketSession session) {
        try {
            if (session.isOpen()) session.close();
        } catch (IOException ignored) {
            // Release the owned process even after a broken socket.
        } finally {
            afterConnectionClosed(session, CloseStatus.NORMAL);
        }
    }

    @Override
    public synchronized void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        if (owner == session) releaseWindow();
    }

    @PreDestroy
    synchronized void releaseWindow() {
        if (window != null) window.close();
        window = null;
        owner = null;
    }

    @EventListener
    public synchronized void phoneClosed(PhoneLink.Closed event) {
        if (owner != null && phoneSpeaker(owner)) disconnect(owner);
    }
}
