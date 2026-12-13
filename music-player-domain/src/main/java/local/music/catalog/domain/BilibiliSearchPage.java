package local.music.catalog.domain;

import java.util.List;

public record BilibiliSearchPage(List<BilibiliSearchVideo> videos, int page, int total, boolean hasMore) {
}
