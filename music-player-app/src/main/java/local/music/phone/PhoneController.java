package local.music.phone;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

@RestController
@RequestMapping("/api/phone")
final class PhoneController {
    private static final int LIMIT = 1024 * 1024;
    private final PhoneLink link;
    private final PhoneAccess access;
    private final ObjectMapper json;

    PhoneController(PhoneLink link, PhoneAccess access, ObjectMapper json) {
        this.link = link;
        this.access = access;
        this.json = json;
    }

    record Opening(String ip, boolean speaker, boolean sharing) {}
    record Pairing(String code) {}
    record PhoneStatus(boolean paired, boolean speaker, boolean sharing, String mediaTicket) {}

    @GetMapping("/status")
    Object status(HttpServletRequest request) {
        if (PhoneAccess.desktop(request)) return link.status();
        boolean paired = access.paired(request);
        return new PhoneStatus(paired, paired && link.speakerEnabled(), paired && link.sharingEnabled(),
                paired ? link.mediaTicket() : null);
    }

    @PostMapping("/open")
    PhoneLink.Status open(@RequestBody Opening options, HttpServletRequest request) {
        requireDesktop(request);
        return link.open(options.ip(), options.speaker(), options.sharing());
    }

    @PostMapping("/close")
    void close(HttpServletRequest request) {
        requireDesktop(request);
        link.close();
    }

    private static void requireDesktop(HttpServletRequest request) {
        if (!PhoneAccess.desktop(request)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    @PostMapping("/pair")
    PhoneStatus pair(@RequestBody Pairing body, HttpServletRequest request, HttpServletResponse response) {
        if (PhoneAccess.desktop(request)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        var cookie = ResponseCookie.from(PhoneAccess.COOKIE, link.pair(body.code()))
                .httpOnly(true).sameSite("Strict").path("/").maxAge(43200).build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
        return new PhoneStatus(true, link.speakerEnabled(), link.sharingEnabled(), link.mediaTicket());
    }

    @PostMapping(value = "/library", consumes = "application/json")
    void publish(HttpServletRequest request) throws IOException {
        byte[] bytes = request.getInputStream().readNBytes(LIMIT + 1);
        if (bytes.length > LIMIT) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "歌单备份超过 1 MB。");
        try {
            var data = json.readTree(bytes);
            if (data == null || !"music-player-playlists-v1".equals(data.path("format").asText())
                    || !data.path("playlists").isArray() || !data.path("videos").isArray()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
        } catch (JsonProcessingException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        link.publish(PhoneAccess.desktop(request), new String(bytes, StandardCharsets.UTF_8));
    }

    @GetMapping(value = "/library", produces = "application/json")
    String receive(HttpServletRequest request) {
        String archive = link.receive(PhoneAccess.desktop(request));
        if (archive == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "另一台设备还没有发送歌单。");
        return archive;
    }
}
