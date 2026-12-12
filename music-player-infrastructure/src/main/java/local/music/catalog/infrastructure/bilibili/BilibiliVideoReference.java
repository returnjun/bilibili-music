package local.music.catalog.infrastructure.bilibili;

import local.music.catalog.domain.VideoReference;
import local.music.catalog.types.InvalidCatalogRequest;

import java.net.URI;
import java.util.Set;
import java.util.regex.Pattern;

record BilibiliVideoReference(String bvid, int page, int startSeconds) {
    private static final Pattern VIDEO_PATH = Pattern.compile("/video/([^/]+)/?");
    private static final Pattern UNSIGNED_DECIMAL = Pattern.compile("[0-9]+");
    private static final Set<String> VIDEO_HOSTS = Set.of("www.bilibili.com", "bilibili.com", "m.bilibili.com");

    BilibiliVideoReference {
        if (!VideoReference.isBvid(bvid)) {
            throw invalidReference();
        }
        if (page < 1) {
            throw invalidNumber("p", 1);
        }
        if (startSeconds < 0) {
            throw invalidNumber("t", 0);
        }
    }

    static BilibiliVideoReference parse(String input) {
        if (input == null || input.length() > 2048) {
            throw invalidReference();
        }
        String trimmed = input.strip();
        if (VideoReference.isBvid(trimmed)) {
            return new BilibiliVideoReference(trimmed, 1, 0);
        }

        URI uri;
        try {
            uri = URI.create(trimmed);
        } catch (IllegalArgumentException exception) {
            throw invalidReference();
        }
        String host = uri.getHost();
        if (host == null || VIDEO_HOSTS.stream().noneMatch(host::equalsIgnoreCase)
                || !("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()))
                || uri.getRawUserInfo() != null || uri.getPort() != -1) {
            throw invalidReference();
        }
        var video = VIDEO_PATH.matcher(uri.getRawPath());
        if (!video.matches() || !VideoReference.isBvid(video.group(1))) {
            throw invalidReference();
        }

        String query = uri.getRawQuery();
        return new BilibiliVideoReference(video.group(1), queryNumber(query, "p", 1), queryNumber(query, "t", 0));
    }

    private static int queryNumber(String query, String name, int minimum) {
        if (query == null) {
            return minimum;
        }
        Integer result = null;
        for (String parameter : query.split("&")) {
            String[] pair = parameter.split("=", 2);
            if (!name.equals(pair[0])) {
                continue;
            }
            if (result != null || pair.length != 2 || !UNSIGNED_DECIMAL.matcher(pair[1]).matches()) {
                throw invalidNumber(name, minimum);
            }
            try {
                result = Integer.valueOf(pair[1]);
            } catch (NumberFormatException exception) {
                throw invalidNumber(name, minimum);
            }
            if (result < minimum) {
                throw invalidNumber(name, minimum);
            }
        }
        return result == null ? minimum : result;
    }

    private static InvalidCatalogRequest invalidReference() {
        return new InvalidCatalogRequest("请输入 BV 号或完整的 B 站视频链接（bilibili.com/video/BV…）。短链接请在 B 站打开后复制完整地址。");
    }

    private static InvalidCatalogRequest invalidNumber(String name, int minimum) {
        return new InvalidCatalogRequest(name + " 必须是大于或等于 " + minimum + " 的整数，并且只能填写一次。");
    }
}
