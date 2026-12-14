package local.music.phone;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Set;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
public final class PhoneAccess extends OncePerRequestFilter {
    public static final String COOKIE = "music_phone";
    public static final String SPEAKER = "/api/phone/speaker";
    private static final Set<String> LOCAL = Set.of("127.0.0.1", "0:0:0:0:0:0:0:1", "::1");
    private static final Set<String> HOSTS = Set.of("127.0.0.1", "localhost", "[::1]");
    private static final Set<String> PUBLIC = Set.of("/", "/index.html", "/mark.svg", "/api/phone/status", "/api/phone/pair");
    private static final Set<String> PAIRED = Set.of("/api/songs", "/api/bilibili/search", "/api/tracks/resolve",
            "/api/phone/library", SPEAKER);
    private final PhoneLink link;

    PhoneAccess(PhoneLink link) {
        this.link = link;
    }

    static boolean desktop(HttpServletRequest request) {
        return LOCAL.contains(request.getLocalAddr()) && LOCAL.contains(request.getRemoteAddr())
                && HOSTS.contains(request.getServerName());
    }

    boolean paired(HttpServletRequest request) {
        if (request.getCookies() != null) {
            for (var cookie : request.getCookies()) {
                if (COOKIE.equals(cookie.getName()) && link.authorized(cookie.getValue())) return true;
            }
        }
        return false;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String path = request.getRequestURI();
        boolean computer = desktop(request);
        boolean phoneApi = path.startsWith("/api/phone/");
        if (phoneApi) {
            response.setHeader("Cache-Control", "no-store");
            String origin = request.getHeader("Origin");
            String site = "http://" + request.getHeader("Host");
            boolean foreignOrigin = origin != null && !site.equals(origin);
            boolean missingHeader = !path.equals(SPEAKER) && !"1".equals(request.getHeader("X-Music-Player"));
            if (foreignOrigin || missingHeader) {
                response.setStatus(403);
                return;
            }
        }
        if (computer) {
            if (path.equals(SPEAKER) || path.equals("/api/phone/pair")) {
                response.setStatus(403);
                return;
            }
        } else {
            String ip = request.getLocalAddr();
            if (!link.accepts(ip, request.getRemoteAddr()) || !(ip + ":" + request.getLocalPort()).equals(request.getHeader("Host"))
                    || path.contains("%") || path.contains("..") || path.contains(";") || path.contains("//")) {
                response.setStatus(403);
                return;
            }
            response.setHeader("X-Frame-Options", "DENY");
            response.setHeader("Referrer-Policy", "no-referrer");
            boolean asset = path.startsWith("/assets/") || path.startsWith("/art/");
            if (!asset && !PUBLIC.contains(path)) {
                boolean audio = path.startsWith("/media/") && ("GET".equals(request.getMethod()) || "HEAD".equals(request.getMethod()));
                boolean allowed = PAIRED.contains(path) || audio;
                if (!allowed || (path.equals(SPEAKER) && !link.speakerEnabled())) {
                    response.setStatus(403);
                    return;
                }
                String ticket = audio ? link.mediaTicket() : null;
                if (!paired(request) && (ticket == null || !ticket.equals(request.getParameter("ticket")))) {
                    response.setStatus(401);
                    return;
                }
            }
        }
        chain.doFilter(request, response);
    }
}
