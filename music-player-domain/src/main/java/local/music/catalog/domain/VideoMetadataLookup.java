package local.music.catalog.domain;

import java.util.Optional;

public interface VideoMetadataLookup {
    Optional<VideoMetadata> find(String externalId, int page);
}
