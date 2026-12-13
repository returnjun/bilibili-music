package local.music;

import com.fasterxml.jackson.databind.ObjectMapper;
import local.music.catalog.application.ResolveTrack;
import local.music.catalog.application.SearchBilibili;
import local.music.catalog.application.SearchSongs;
import local.music.catalog.domain.BilibiliSearchProvider;
import local.music.catalog.domain.MusicProvider;
import local.music.catalog.domain.VideoMetadataLookup;
import local.music.catalog.domain.SongRepository;
import local.music.catalog.infrastructure.bilibili.BilibiliMusicProvider;
import local.music.catalog.infrastructure.bilibili.BilibiliWebApi;
import local.music.catalog.infrastructure.persistence.CatalogJsonRepository;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;

import java.io.IOException;

@SpringBootApplication
public class MusicPlayerApplication {
    public static void main(String[] args) {
        SpringApplication.run(MusicPlayerApplication.class, args);
    }

    @Bean
    MusicProvider musicProvider() {
        return new BilibiliMusicProvider();
    }

    @Bean
    BilibiliWebApi bilibiliWebApi(ObjectMapper objectMapper) {
        return new BilibiliWebApi(objectMapper);
    }

    @Bean
    ResolveTrack resolveTrack(MusicProvider musicProvider, VideoMetadataLookup metadata) {
        return new ResolveTrack(musicProvider, metadata);
    }

    @Bean
    SearchBilibili searchBilibili(BilibiliSearchProvider search, MusicProvider musicProvider) {
        return new SearchBilibili(search, musicProvider);
    }

    @Bean
    SongRepository songRepository(ObjectMapper objectMapper) throws IOException {
        return new CatalogJsonRepository(objectMapper);
    }

    @Bean
    SearchSongs searchSongs(SongRepository songRepository, MusicProvider musicProvider) {
        return new SearchSongs(songRepository, musicProvider);
    }
}
