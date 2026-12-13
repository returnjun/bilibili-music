package local.music.catalog.application;

import local.music.catalog.api.ResolvedTrackResponse;
import local.music.catalog.domain.MusicProvider;
import local.music.catalog.domain.VideoMetadata;
import local.music.catalog.domain.VideoMetadataLookup;

import java.util.Optional;

public final class ResolveTrack {
    private final MusicProvider musicProvider;
    private final VideoMetadataLookup metadataLookup;

    public ResolveTrack(MusicProvider musicProvider, VideoMetadataLookup metadataLookup) {
        this.musicProvider = musicProvider;
        this.metadataLookup = metadataLookup;
    }

    public ResolvedTrackResponse execute(String input, boolean lookupTitle) {
        var playback = musicProvider.resolve(input);
        Optional<VideoMetadata> metadata = lookupTitle
                ? metadataLookup.find(playback.externalId(), playback.page())
                : Optional.empty();
        String title = metadata.map(VideoMetadata::title).orElse(null);
        var status = title != null ? ResolvedTrackResponse.MetadataStatus.AVAILABLE
                : ResolvedTrackResponse.MetadataStatus.UNAVAILABLE;
        return new ResolvedTrackResponse(playback.externalId(), playback.page(), playback.startSeconds(),
                playback.sourceUrl(), playback.embedUrl(), status, title,
                metadata.map(VideoMetadata::durationSeconds).filter(seconds -> seconds > 0).orElse(null),
                metadata.map(VideoMetadata::coverUrl).orElse(null));
    }
}
