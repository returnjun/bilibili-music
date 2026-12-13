package local.music.catalog.application;

import local.music.catalog.api.BilibiliSearchResponse;
import local.music.catalog.domain.BilibiliSearchProvider;
import local.music.catalog.domain.BilibiliSearchVideo;
import local.music.catalog.domain.MusicProvider;
import local.music.catalog.types.InvalidCatalogRequest;

public final class SearchBilibili {
    private static final int MAX_PAGE = 50;

    private final BilibiliSearchProvider media;
    private final MusicProvider playback;

    public SearchBilibili(BilibiliSearchProvider media, MusicProvider playback) {
        this.playback = playback;
        this.media = media;
    }

    public BilibiliSearchResponse execute(String keyword, int page) {
        String query = keyword == null ? "" : keyword.strip();
        if (query.isEmpty()) {
            throw new InvalidCatalogRequest("请输入要在 B 站搜索的歌名或歌手。");
        }
        if (query.length() > 100) {
            throw new InvalidCatalogRequest("搜索词不能超过 100 个字符。");
        }
        if (page < 1 || page > MAX_PAGE) {
            throw new InvalidCatalogRequest("页码必须在 1 到 " + MAX_PAGE + " 之间。");
        }

        var result = media.search(query, page);
        return new BilibiliSearchResponse(query, result.page(), result.total(), page < MAX_PAGE && result.hasMore(),
                result.videos().stream().map(this::toResponse).toList());
    }

    private BilibiliSearchResponse.Video toResponse(BilibiliSearchVideo video) {
        String bvid = video.bvid();
        var official = playback.resolve(bvid);
        Integer duration = video.durationSeconds() > 0 ? video.durationSeconds() : null;
        return new BilibiliSearchResponse.Video(bvid, 1, video.title(), video.author(), duration, video.coverUrl(),
                video.playCount(), video.publishedAt(), official.sourceUrl(), official.embedUrl());
    }
}
