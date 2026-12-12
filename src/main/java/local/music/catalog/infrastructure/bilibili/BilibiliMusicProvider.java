package local.music.catalog.infrastructure.bilibili;

import local.music.catalog.domain.MusicProvider;
import local.music.catalog.domain.OfficialPlayback;

import java.net.URI;

public final class BilibiliMusicProvider implements MusicProvider {
    @Override
    public OfficialPlayback resolve(String userInput) {
        var video = BilibiliVideoReference.parse(userInput);
        String position = "p=" + video.page() + "&t=" + video.startSeconds();
        URI source = URI.create("https://www.bilibili.com/video/" + video.bvid() + "/?" + position);
        URI embed = URI.create("https://player.bilibili.com/player.html?bvid=" + video.bvid()
                + "&" + position + "&autoplay=0&danmaku=0");
        return new OfficialPlayback(video.bvid(), video.page(), video.startSeconds(), source, embed);
    }
}
