package local.music.catalog.domain;

import java.net.URI;

public record BilibiliSearchVideo(
        String bvid, String title, String author, int durationSeconds, URI coverUrl, long playCount, long publishedAt
) {
}
