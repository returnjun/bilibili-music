package local.music;

import local.music.catalog.application.ResolveTrack;
import local.music.catalog.domain.MusicProvider;
import local.music.catalog.infrastructure.bilibili.BilibiliMusicProvider;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;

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
    ResolveTrack resolveTrack(MusicProvider musicProvider) {
        return new ResolveTrack(musicProvider);
    }
}
