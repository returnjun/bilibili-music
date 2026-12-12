package local.music.catalog.trigger;

import local.music.catalog.api.ResolveTrackRequest;
import local.music.catalog.api.ResolvedTrackResponse;
import local.music.catalog.application.ResolveTrack;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/tracks")
public class TrackController {
    private final ResolveTrack resolveTrack;

    public TrackController(ResolveTrack resolveTrack) {
        this.resolveTrack = resolveTrack;
    }

    @PostMapping("/resolve")
    ResolvedTrackResponse resolve(@RequestBody ResolveTrackRequest request) {
        return resolveTrack.execute(request.input(), Boolean.TRUE.equals(request.lookupTitle()));
    }
}
