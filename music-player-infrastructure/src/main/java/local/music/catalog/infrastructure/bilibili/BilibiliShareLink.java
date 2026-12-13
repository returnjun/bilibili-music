package local.music.catalog.infrastructure.bilibili;

import local.music.catalog.types.InvalidCatalogRequest;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Set;
import java.util.regex.Pattern;

final class BilibiliShareLink {
    private static final String HOST = "b23.tv";
    private static final Pattern SHORT_PATH = Pattern.compile("/([A-Za-z0-9]{1,32})/?");
    private static final Set<Integer> REDIRECT_CODES = Set.of(301, 302, 303, 307, 308);
    private static final Duration TIMEOUT = Duration.ofSeconds(4);
    private static final HttpClient HTTP = HttpClient.newBuilder()
            .connectTimeout(TIMEOUT)
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    private BilibiliShareLink() {}

    static BilibiliVideoReference resolve(String input) {
        URI shortLink = validatedShortLink(input);
        if (shortLink == null) {
            return BilibiliVideoReference.parse(input);
        }
        var request = HttpRequest.newBuilder(shortLink)
                .timeout(TIMEOUT)
                .method("HEAD", HttpRequest.BodyPublishers.noBody())
                .build();
        HttpResponse<Void> response;
        try {
            response = HTTP.send(request, HttpResponse.BodyHandlers.discarding());
        } catch (IOException exception) {
            throw unavailableShortLink();
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw unavailableShortLink();
        }
        if (!REDIRECT_CODES.contains(response.statusCode())) {
            throw invalidShortLink();
        }

        String location = response.headers().firstValue("Location").orElseThrow(BilibiliShareLink::invalidShortLink);
        try {
            // Inspect the Location header only. Never request the redirect destination.
            return BilibiliVideoReference.parse(shortLink.resolve(location).toString());
        } catch (IllegalArgumentException | InvalidCatalogRequest exception) {
            throw invalidShortLink();
        }
    }

    private static URI validatedShortLink(String input) {
        if (input == null || input.length() > 2048) {
            return null;
        }
        URI uri;
        try {
            uri = URI.create(input.strip());
        } catch (IllegalArgumentException exception) {
            return null;
        }
        if (!"https".equalsIgnoreCase(uri.getScheme()) || !HOST.equalsIgnoreCase(uri.getRawAuthority())) {
            return null;
        }

        var path = SHORT_PATH.matcher(uri.getRawPath());
        // Rebuild only the trusted host and slug so tracking and fragments are never forwarded.
        return path.matches() ? URI.create("https://" + HOST + "/" + path.group(1)) : null;
    }

    private static InvalidCatalogRequest invalidShortLink() {
        return new InvalidCatalogRequest("这个 B 站分享链接已失效或没有指向视频。请尝试复制视频页的完整地址。");
    }

    private static InvalidCatalogRequest unavailableShortLink() {
        return new InvalidCatalogRequest("暂时无法打开 B 站分享链接。可以稍后重试，或粘贴视频页的完整地址。");
    }
}
