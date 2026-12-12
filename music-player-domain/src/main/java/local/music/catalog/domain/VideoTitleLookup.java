package local.music.catalog.domain;

import java.util.Optional;

public interface VideoTitleLookup {
    Optional<String> findTitle(String externalId);
}
