package local.music.catalog.infrastructure.persistence;

import com.fasterxml.jackson.databind.ObjectMapper;
import local.music.catalog.domain.LyricCue;
import local.music.catalog.domain.Recording;
import local.music.catalog.domain.Song;
import local.music.catalog.domain.SongRepository;
import local.music.catalog.domain.VideoReference;
import org.springframework.core.io.ClassPathResource;

import java.io.IOException;
import java.net.URI;
import java.util.List;

public final class CatalogJsonRepository implements SongRepository {
    private final List<Song> songs;

    public CatalogJsonRepository(ObjectMapper json) throws IOException {
        try (var stream = new ClassPathResource("catalog/songs.json").getInputStream()) {
            List<SongEntry> entries = json.readerForListOf(SongEntry.class).readValue(stream);
            songs = entries.stream().map(SongEntry::toSong).toList();
        }
        if (songs.stream().map(Song::id).distinct().count() != songs.size()) {
            throw new IllegalArgumentException("Song catalog contains duplicate song identifiers.");
        }
    }

    @Override
    public List<Song> findAll() {
        return songs;
    }

    private record SongEntry(String id, String title, List<String> aliases, List<RecordingEntry> recordings) {
        Song toSong() {
            return new Song(id, title, orEmpty(aliases),
                    orEmpty(recordings).stream().map(RecordingEntry::toRecording).toList());
        }
    }

    private record RecordingEntry(String id, String artist, String label, Integer durationSeconds, String audioUrl,
                                  List<LyricEntry> lyrics, List<VideoEntry> videos) {
        Recording toRecording() {
            return new Recording(id, artist, label, durationSeconds, audioUri(audioUrl),
                    orEmpty(lyrics).stream().map(LyricEntry::toCue).toList(),
                    orEmpty(videos).stream().map(VideoEntry::toReference).toList());
        }
    }

    private record LyricEntry(Double atSeconds, String text) {
        LyricCue toCue() {
            if (atSeconds == null) {
                throw new IllegalArgumentException("A lyric cue requires a timestamp.");
            }
            return new LyricCue(atSeconds, text);
        }
    }

    private record VideoEntry(String bvid, int page, String title, VideoReference.Relation relation) {
        VideoReference toReference() {
            return new VideoReference(title, bvid, page, relation);
        }
    }

    private static URI audioUri(String location) {
        if (location == null) {
            return null;
        }
        URI uri = URI.create(location);
        boolean sameOrigin = location.startsWith("/") && !location.startsWith("//") && uri.getRawAuthority() == null;
        boolean externalHttps = "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null && uri.getRawUserInfo() == null;
        if (!sameOrigin && !externalHttps) {
            throw new IllegalArgumentException("Audio location must be a site path or HTTPS URL: " + location);
        }
        return uri;
    }

    private static <T> List<T> orEmpty(List<T> value) {
        return value == null ? List.of() : value;
    }
}
