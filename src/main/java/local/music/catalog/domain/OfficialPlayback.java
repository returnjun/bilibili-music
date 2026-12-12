package local.music.catalog.domain;

import java.net.URI;

public record OfficialPlayback(
        String externalId, int page, int startSeconds, URI sourceUrl, URI embedUrl
) {
}
