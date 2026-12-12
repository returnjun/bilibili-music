package local.music.catalog.domain;

public record LyricCue(double atSeconds, String text) {
    public LyricCue {
        if (!Double.isFinite(atSeconds) || atSeconds < 0 || text == null || text.isBlank()) {
            throw new IllegalArgumentException("A lyric cue requires text and a non-negative playback time.");
        }
    }
}
