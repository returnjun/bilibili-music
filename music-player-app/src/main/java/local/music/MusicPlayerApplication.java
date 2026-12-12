package local.music;

import com.fasterxml.jackson.databind.ObjectMapper;
import local.music.catalog.application.ResolveTrack;
import local.music.catalog.application.SearchSongs;
import local.music.catalog.domain.MusicProvider;
import local.music.catalog.domain.SongRepository;
import local.music.catalog.domain.VideoTitleLookup;
import local.music.catalog.infrastructure.bilibili.BilibiliMusicProvider;
import local.music.catalog.infrastructure.bilibili.BilibiliVideoTitleLookup;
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
    VideoTitleLookup videoTitleLookup(ObjectMapper objectMapper) {
        return new BilibiliVideoTitleLookup(objectMapper);
    }

    @Bean
    ResolveTrack resolveTrack(MusicProvider musicProvider, VideoTitleLookup videoTitleLookup) {
        return new ResolveTrack(musicProvider, videoTitleLookup);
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
