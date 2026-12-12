package local.music.catalog.application;

import local.music.catalog.api.SongResponse;
import local.music.catalog.api.SongResponse.LyricResponse;
import local.music.catalog.api.SongResponse.RecordingResponse;
import local.music.catalog.api.SongResponse.VideoResponse;
import local.music.catalog.domain.MusicProvider;
import local.music.catalog.domain.Recording;
import local.music.catalog.domain.Song;
import local.music.catalog.domain.SongRepository;
import local.music.catalog.domain.SongSearchQuery;
import local.music.catalog.domain.VideoReference;

import java.util.List;

public final class SearchSongs {
    private final SongRepository repository;
    private final MusicProvider musicProvider;

    public SearchSongs(SongRepository repository, MusicProvider musicProvider) {
        this.repository = repository;
        this.musicProvider = musicProvider;
    }

    public List<SongResponse> execute(String input) {
        var query = new SongSearchQuery(input);
        return repository.findAll().stream()
                .map(song -> toResponse(song, query.matchingRecordings(song)))
                .filter(response -> !response.recordings().isEmpty())
                .toList();
    }

    private SongResponse toResponse(Song song, List<Recording> recordings) {
        return new SongResponse(song.id(), song.title(), song.aliases(),
                recordings.stream().map(this::toRecording).toList());
    }

    private RecordingResponse toRecording(Recording recording) {
        var lyrics = recording.lyrics().stream().map(cue -> new LyricResponse(cue.atSeconds(), cue.text())).toList();
        var videos = recording.videos().stream().map(this::toVideo).toList();
        return new RecordingResponse(recording.id(), recording.artist(), recording.label(), recording.durationSeconds(),
                recording.audioUrl(), lyrics, videos);
    }

    private VideoResponse toVideo(VideoReference reference) {
        var playback = musicProvider.preview(reference);
        return new VideoResponse(reference.bvid(), reference.page(), reference.title(), playback.sourceUrl(),
                playback.embedUrl(), reference.relation().name());
    }
}
