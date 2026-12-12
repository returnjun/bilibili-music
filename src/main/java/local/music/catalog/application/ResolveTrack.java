package local.music.catalog.application;

import local.music.catalog.domain.MusicProvider;
import local.music.catalog.domain.OfficialPlayback;

public final class ResolveTrack {
    private final MusicProvider musicProvider;

    public ResolveTrack(MusicProvider musicProvider) {
        this.musicProvider = musicProvider;
    }

    public OfficialPlayback execute(String input) {
        return musicProvider.resolve(input);
    }
}
