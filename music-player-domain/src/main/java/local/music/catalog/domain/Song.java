package local.music.catalog.domain;

import java.util.List;

public record Song(String id, String title, List<String> aliases, List<Recording> recordings) {
    public Song {
        if (id == null || id.isBlank() || title == null || title.isBlank()) {
            throw new IllegalArgumentException("A song requires an identifier and a title.");
        }
        aliases = List.copyOf(aliases);
        recordings = List.copyOf(recordings);
        if (recordings.isEmpty() || recordings.stream().map(Recording::id).distinct().count() != recordings.size()) {
            throw new IllegalArgumentException("A song requires one or more recordings with distinct identifiers: " + id);
        }
    }
}
