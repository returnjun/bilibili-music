package local.music.catalog.application;

import local.music.catalog.api.ResolvedTrackResponse;
import local.music.catalog.domain.MusicProvider;
import local.music.catalog.domain.VideoTitleLookup;

public final class ResolveTrack {
    private final MusicProvider musicProvider;
    private final VideoTitleLookup titles;

    public ResolveTrack(MusicProvider musicProvider, VideoTitleLookup titles) {
        this.musicProvider = musicProvider;
        this.titles = titles;
    }

    public ResolvedTrackResponse execute(String input, boolean lookupTitle) {
        var playback = musicProvider.resolve(input);
        String title = lookupTitle ? titles.findTitle(playback.externalId()).orElse(null) : null;
        var status = title != null ? ResolvedTrackResponse.MetadataStatus.AVAILABLE
                : ResolvedTrackResponse.MetadataStatus.UNAVAILABLE;
        return new ResolvedTrackResponse(playback.externalId(), playback.page(), playback.startSeconds(),
                playback.sourceUrl(), playback.embedUrl(), status, title);
    }
}
