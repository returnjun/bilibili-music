package local.music.catalog.api;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.net.URI;

public record ResolvedTrackResponse(String bvid, int page, int startSeconds, URI sourceUrl, URI embedUrl,
                                    MetadataStatus metadataStatus,
                                    @JsonInclude(JsonInclude.Include.NON_NULL) String title) {
    public enum MetadataStatus {
        AVAILABLE,
        UNAVAILABLE
    }
}
