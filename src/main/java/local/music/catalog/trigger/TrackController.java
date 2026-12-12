package local.music.catalog.trigger;

import local.music.catalog.application.ResolveTrack;
import local.music.catalog.domain.InvalidTrackReference;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.net.URI;

@RestController
@RequestMapping("/api/tracks")
public class TrackController {
    private final ResolveTrack resolveTrack;

    public TrackController(ResolveTrack resolveTrack) {
        this.resolveTrack = resolveTrack;
    }

    @PostMapping("/resolve")
    ResolveResponse resolve(@RequestBody ResolveRequest request) {
        var playback = resolveTrack.execute(request.input());
        return new ResolveResponse(playback.externalId(), playback.page(), playback.startSeconds(),
                playback.sourceUrl(), playback.embedUrl(), MetadataStatus.UNAVAILABLE);
    }

    @ExceptionHandler(InvalidTrackReference.class)
    ProblemDetail invalidReference(InvalidTrackReference exception) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, exception.getMessage());
    }

    record ResolveRequest(String input) {
    }

    record ResolveResponse(String bvid, int page, int startSeconds, URI sourceUrl, URI embedUrl,
                           MetadataStatus metadataStatus) {
    }

    enum MetadataStatus {
        UNAVAILABLE
    }
}
