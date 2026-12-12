package local.music.catalog.infrastructure.bilibili;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import local.music.catalog.domain.VideoReference;
import local.music.catalog.domain.VideoTitleLookup;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;

import java.io.IOException;
import java.util.Optional;

public final class BilibiliVideoTitleLookup implements VideoTitleLookup {
    private static final int TIMEOUT_MILLIS = 4500;
    private static final int MAX_HTML_BYTES = 512 * 1024;
    private static final String PAGE_SUFFIX = "_哔哩哔哩_bilibili";

    private final ObjectMapper json;

    public BilibiliVideoTitleLookup(ObjectMapper json) {
        this.json = json;
    }

    @Override
    public Optional<String> findTitle(String bvid) {
        if (!VideoReference.isBvid(bvid)) {
            return Optional.empty();
        }

        String publicPage = "https://www.bilibili.com/video/" + bvid;
        try {
            var response = Jsoup.connect(publicPage + "/")
                    .userAgent("MusicPlayer/0.1")
                    .followRedirects(false)
                    .timeout(TIMEOUT_MILLIS)
                    .maxBodySize(MAX_HTML_BYTES)
                    .ignoreHttpErrors(true)
                    .execute();
            try (var body = response.bodyStream()) {
                if (response.statusCode() == 200) {
                    return titleFrom(Jsoup.parse(body, response.charset(), publicPage + "/"), publicPage);
                }
            }
        } catch (IOException ignored) {
            // Public metadata is optional. The official player URL can still be returned.
        }
        return Optional.empty();
    }

    private Optional<String> titleFrom(Document page, String publicPage) {
        for (var script : page.select("script[type='application/ld+json']")) {
            try {
                var data = json.readTree(script.data());
                if (data == null || !"VideoObject".equals(data.path("@type").asText())) {
                    continue;
                }
                String url = data.path("url").asText();
                String title = data.path("name").asText().strip();
                if ((publicPage.equals(url) || (publicPage + "/").equals(url)) && !title.isBlank()) {
                    return Optional.of(title);
                }
            } catch (JsonProcessingException ignored) {
                // Continue with the page's other metadata when one block is malformed.
            }
        }

        String title = page.select("meta[property='og:title']").attr("content").strip();
        if (title.endsWith(PAGE_SUFFIX)) {
            String withoutSuffix = title.substring(0, title.length() - PAGE_SUFFIX.length()).strip();
            if (!withoutSuffix.isBlank()) {
                return Optional.of(withoutSuffix);
            }
        }
        return Optional.empty();
    }
}
