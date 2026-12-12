package local.music.catalog.infrastructure.bilibili;

import local.music.catalog.domain.MusicProvider;
import local.music.catalog.domain.OfficialPlayback;
import local.music.catalog.domain.VideoReference;

import java.net.URI;

public final class BilibiliMusicProvider implements MusicProvider {
    @Override
    public OfficialPlayback resolve(String userInput) {
        return playbackFor(BilibiliVideoReference.parse(userInput));
    }

    @Override
    public OfficialPlayback preview(VideoReference reference) {
        return playbackFor(new BilibiliVideoReference(reference.bvid(), reference.page(), 0));
    }

    private static OfficialPlayback playbackFor(BilibiliVideoReference video) {
        String position = "p=" + video.page() + "&t=" + video.startSeconds();
        URI source = URI.create("https://www.bilibili.com/video/" + video.bvid() + "/?" + position);
        URI embed = URI.create("https://player.bilibili.com/player.html?bvid=" + video.bvid()
                + "&" + position + "&autoplay=0&danmaku=0");
        return new OfficialPlayback(video.bvid(), video.page(), video.startSeconds(), source, embed);
    }
}
