package local.music.catalog.api;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.net.URI;

public record ResolvedTrackResponse(String bvid, int page, int startSeconds, URI sourceUrl, URI embedUrl,
                                    MetadataStatus metadataStatus,
                                    @JsonInclude(JsonInclude.Include.NON_NULL) String title,
                                    @JsonInclude(JsonInclude.Include.NON_NULL) Integer durationSeconds,
                                    @JsonInclude(JsonInclude.Include.NON_NULL) URI coverUrl) {
    public enum MetadataStatus {
        AVAILABLE,
        UNAVAILABLE
    }
}
