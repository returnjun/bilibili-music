package local.music.catalog.domain;

import java.net.URI;
import java.util.List;

public record Recording(String id, String artist, String label, Integer durationSeconds, URI audioUrl,
                        List<LyricCue> lyrics, List<VideoReference> videos) {
    public Recording {
        if (id == null || id.isBlank() || artist == null || artist.isBlank() || label == null || label.isBlank()) {
            throw new IllegalArgumentException("A recording requires an identifier, artist and label.");
        }
        lyrics = List.copyOf(lyrics);
        videos = List.copyOf(videos);
        if (durationSeconds != null && durationSeconds <= 0) {
            throw new IllegalArgumentException("Recording duration must be positive: " + id);
        }
        if (audioUrl == null && (videos.isEmpty() || !lyrics.isEmpty())) {
            throw new IllegalArgumentException("A video-only recording needs a video and cannot attach timed lyrics: " + id);
        }
        double previous = -1;
        for (LyricCue cue : lyrics) {
            if (cue.atSeconds() <= previous || (durationSeconds != null && cue.atSeconds() >= durationSeconds)) {
                throw new IllegalArgumentException("Lyric times must increase within the recording duration: " + id);
            }
            previous = cue.atSeconds();
        }
    }
}
