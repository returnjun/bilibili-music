package local.music.catalog.api;

import java.net.URI;
import java.util.List;

public record BilibiliSearchResponse(
        String query, int page, int total, boolean hasMore, List<Video> videos
) {
    public record Video(
            String bvid, int page, String title, String author, Integer durationSeconds, URI coverUrl,
            long playCount, long publishedAt, URI sourceUrl, URI embedUrl
    ) {
    }
}
