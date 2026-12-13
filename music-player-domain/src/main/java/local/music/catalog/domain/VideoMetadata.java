package local.music.catalog.domain;

import java.net.URI;

public record VideoMetadata(String title, int durationSeconds, URI coverUrl) {
}
