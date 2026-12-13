package local.music.catalog.infrastructure.bilibili;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import local.music.catalog.domain.BilibiliSearchProvider;
import local.music.catalog.domain.BilibiliSearchPage;
import local.music.catalog.domain.BilibiliSearchVideo;
import local.music.catalog.domain.VideoMetadata;
import local.music.catalog.domain.VideoMetadataLookup;
import local.music.catalog.domain.VideoReference;
import local.music.catalog.types.BilibiliUnavailable;
import org.jsoup.Jsoup;

import java.io.IOException;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

public final class BilibiliWebApi implements BilibiliSearchProvider, VideoMetadataLookup {
    private static final String USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            + "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    private static final URI NAV = URI.create("https://api.bilibili.com/x/web-interface/nav");
    private static final Duration API_TIMEOUT = Duration.ofSeconds(10);
    private static final int PAGE_SIZE = 24;
    private static final int MAX_JSON_BYTES = 2 * 1024 * 1024;
    private static final long WBI_TTL_MILLIS = Duration.ofMinutes(30).toMillis();
    private static final long SEARCH_TTL_MILLIS = Duration.ofMinutes(1).toMillis();
    private static final long VIDEO_TTL_MILLIS = Duration.ofMinutes(10).toMillis();

    private final HttpClient http;
    private final ObjectMapper json;
    private final Map<String, Cached<BilibiliSearchPage>> searches = new ConcurrentHashMap<>();
    private final Map<String, Cached<VideoMetadata>> videos = new ConcurrentHashMap<>();
    private volatile Cached<WbiKeys> wbiKeys;

    public BilibiliWebApi(ObjectMapper json) {
        this.json = json;
        CookieManager cookies = new CookieManager(null, CookiePolicy.ACCEPT_ALL);
        this.http = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(6))
                .followRedirects(HttpClient.Redirect.NEVER)
                .cookieHandler(cookies)
                .build();
    }

    @Override
    public BilibiliSearchPage search(String keyword, int page) {
        String cacheKey = page + "\u0000" + keyword;
        BilibiliSearchPage cached = fresh(searches.get(cacheKey));
        if (cached != null) {
            return cached;
        }

        Map<String, String> parameters = new LinkedHashMap<>();
        parameters.put("search_type", "video");
        parameters.put("keyword", keyword);
        parameters.put("page", Integer.toString(page));
        parameters.put("page_size", Integer.toString(PAGE_SIZE));
        JsonNode root = getJson(signed("https://api.bilibili.com/x/web-interface/wbi/search/type", parameters),
                "https://search.bilibili.com/");
        requireSuccess(root);

        JsonNode data = root.path("data");
        int total = data.path("numResults").asInt(0);
        int actualPage = data.path("page").asInt(page);
        int pages = data.path("numPages").asInt(0);
        List<BilibiliSearchVideo> videos = new ArrayList<>();
        for (JsonNode item : data.path("result")) {
            BilibiliSearchVideo video = searchVideo(item);
            if (video != null) {
                videos.add(video);
            }
        }
        boolean hasMore = pages > 0 ? actualPage < pages : total > actualPage * PAGE_SIZE;
        BilibiliSearchPage result = new BilibiliSearchPage(List.copyOf(videos), actualPage, total, hasMore);
        cache(searches, cacheKey, result, SEARCH_TTL_MILLIS);
        return result;
    }

    @Override
    public Optional<VideoMetadata> find(String bvid, int page) {
        if (!VideoReference.isBvid(bvid) || page < 1) {
            return Optional.empty();
        }
        String key = bvid + ":" + page;
        VideoMetadata cached = fresh(videos.get(key));
        if (cached != null) {
            return Optional.of(cached);
        }
        try {
            JsonNode root = getJson(URI.create("https://api.bilibili.com/x/web-interface/view?bvid=" + bvid),
                    "https://www.bilibili.com/");
            requireSuccess(root);
            JsonNode data = root.path("data");
            String title = videoTitle(data.path("title").asText());
            if (title == null) {
                return Optional.empty();
            }
            // A multi-part video's total length is not the duration of the requested part.
            JsonNode parts = data.path("pages");
            int duration = 0;
            if (parts.isArray() && !parts.isEmpty()) {
                for (JsonNode part : parts) {
                    if (part.path("page").asInt() == page) {
                        duration = part.path("duration").asInt();
                        break;
                    }
                }
            } else if (page == 1) {
                duration = data.path("duration").asInt();
            }
            VideoMetadata metadata = new VideoMetadata(title, Math.max(0, duration),
                    bilibiliImage(data.path("pic").asText()));
            cache(videos, key, metadata, VIDEO_TTL_MILLIS);
            return Optional.of(metadata);
        } catch (BilibiliUnavailable unavailable) {
            return Optional.empty();
        }
    }

    private static <T> void cache(Map<String, Cached<T>> map, String key, T value, long ttl) {
        long now = System.currentTimeMillis();
        if (map.size() >= 128) {
            map.values().removeIf(item -> item.expiresAtMillis() <= now);
            if (map.size() >= 128) {
                map.keySet().stream().findFirst().ifPresent(map::remove);
            }
        }
        map.put(key, new Cached<>(value, now + ttl));
    }

    private URI signed(String base, Map<String, String> parameters) {
        WbiKeys keys = wbiKeys();
        String query = WbiSigner.sign(keys.imgKey(), keys.subKey(), parameters,
                System.currentTimeMillis() / 1000);
        return URI.create(base + '?' + query);
    }

    private WbiKeys wbiKeys() {
        Cached<WbiKeys> cached = wbiKeys;
        if (cached != null && cached.expiresAtMillis() > System.currentTimeMillis()) {
            return cached.value();
        }
        synchronized (this) {
            cached = wbiKeys;
            if (cached != null && cached.expiresAtMillis() > System.currentTimeMillis()) {
                return cached.value();
            }
            JsonNode root = getJson(NAV, "https://www.bilibili.com/");
            String imageKey = keyFrom(root.path("data").path("wbi_img").path("img_url").asText());
            String subKey = keyFrom(root.path("data").path("wbi_img").path("sub_url").asText());
            if (imageKey == null || subKey == null) {
                throw new BilibiliUnavailable("B 站暂时没有返回签名信息，请稍后重试。");
            }
            WbiKeys keys = new WbiKeys(imageKey, subKey);
            wbiKeys = new Cached<>(keys, System.currentTimeMillis() + WBI_TTL_MILLIS);
            return keys;
        }
    }

    private static String keyFrom(String url) {
        if (url == null || url.isBlank()) {
            return null;
        }
        String name = url.substring(url.lastIndexOf('/') + 1);
        int dot = name.indexOf('.');
        if (dot > 0) {
            name = name.substring(0, dot);
        }
        return name.matches("[0-9a-fA-F]{16,64}") ? name : null;
    }

    private JsonNode getJson(URI uri, String referer) {
        HttpRequest request = HttpRequest.newBuilder(uri)
                .timeout(API_TIMEOUT)
                .header("User-Agent", USER_AGENT)
                .header("Referer", referer)
                .header("Accept", "application/json, text/plain, */*")
                .GET()
                .build();
        try {
            HttpResponse<byte[]> response = http.send(request, HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() != 200) {
                throw new BilibiliUnavailable("B 站接口暂时不可用（HTTP " + response.statusCode() + "）。");
            }
            if (response.body().length > MAX_JSON_BYTES) {
                throw new BilibiliUnavailable("B 站返回的数据过大。");
            }
            JsonNode root = json.readTree(response.body());
            if (root == null) {
                throw new BilibiliUnavailable("B 站返回了无法识别的数据。");
            }
            return root;
        } catch (IOException exception) {
            throw new BilibiliUnavailable("暂时无法连接 B 站，请检查网络后重试。");
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new BilibiliUnavailable("连接 B 站时被中断。");
        }
    }

    private static void requireSuccess(JsonNode root) {
        int code = root.path("code").asInt(-1);
        if (code == 0) {
            return;
        }
        String message = root.path("message").asText("").strip();
        String suffix = message.isEmpty() ? "" : " · " + message;
        throw new BilibiliUnavailable("B 站暂时无法返回结果（" + code + suffix + "）。");
    }

    private static BilibiliSearchVideo searchVideo(JsonNode item) {
        String bvid = item.path("bvid").asText("");
        if (!VideoReference.isBvid(bvid)) {
            return null;
        }
        String title = videoTitle(item.path("title").asText(""));
        if (title == null) {
            return null;
        }
        String author = videoTitle(item.path("author").asText(""));
        return new BilibiliSearchVideo(bvid, title, author == null ? "B 站" : author,
                durationSeconds(item.path("duration").asText("")), bilibiliImage(item.path("pic").asText("")),
                item.path("play").asLong(0), item.path("pubdate").asLong(0));
    }

    private static String videoTitle(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String text = Jsoup.parse(value).text().replaceAll("\\s+", " ").strip();
        if (text.isEmpty()) {
            return null;
        }
        return text.length() > 300 ? text.substring(0, 300) : text;
    }

    private static int durationSeconds(String value) {
        if (value == null || value.isBlank()) {
            return 0;
        }
        String[] parts = value.strip().split(":");
        if (parts.length < 2 || parts.length > 3) {
            return 0;
        }
        int seconds = 0;
        for (String part : parts) {
            if (!part.matches("\\d{1,4}")) {
                return 0;
            }
            seconds = seconds * 60 + Integer.parseInt(part);
        }
        return seconds > 0 && seconds < 24 * 60 * 60 ? seconds : 0;
    }

    private static URI bilibiliImage(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String normalized = value.strip();
        if (normalized.startsWith("//")) {
            normalized = "https:" + normalized;
        }
        try {
            URI uri = URI.create(normalized);
            String host = uri.getHost();
            if (host == null || !("http".equals(uri.getScheme()) || "https".equals(uri.getScheme()))
                    || !(host.endsWith(".hdslb.com") || host.endsWith(".biliimg.com"))) {
                return null;
            }
            if ("http".equals(uri.getScheme())) {
                return URI.create("https" + uri.toString().substring(4));
            }
            return uri;
        } catch (IllegalArgumentException exception) {
            return null;
        }
    }

    private static <T> T fresh(Cached<T> cached) {
        return cached != null && cached.expiresAtMillis() > System.currentTimeMillis() ? cached.value() : null;
    }

    private record WbiKeys(String imgKey, String subKey) {
    }

    private record Cached<T>(T value, long expiresAtMillis) {
    }
}
