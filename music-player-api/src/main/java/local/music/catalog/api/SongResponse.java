package local.music.catalog.api;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.net.URI;
import java.util.List;

public record SongResponse(String id, String title, List<String> aliases, List<RecordingResponse> recordings) {

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record RecordingResponse(String id, String artist, String label, Integer durationSeconds, URI audioUrl,
                                    List<LyricResponse> lyrics, List<VideoResponse> videos) {
    }

    public record LyricResponse(double atSeconds, String text) {
    }

    public record VideoResponse(String bvid, int page, String title, URI sourceUrl, URI embedUrl, String relation) {
    }
}
