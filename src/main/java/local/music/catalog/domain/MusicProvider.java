package local.music.catalog.domain;

public interface MusicProvider {
    OfficialPlayback resolve(String userInput);
}
