package local.music.catalog.infrastructure.bilibili;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Map;
import java.util.TreeMap;

final class WbiSigner {
    private static final int[] MIXIN_KEY_ENC_TAB = {
            46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39,
            12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63,
            57, 62, 11, 36, 20, 34, 44, 52
    };

    private WbiSigner() {
    }

    static String sign(String imgKey, String subKey, Map<String, String> parameters, long timestamp) {
        String mixinKey = mixinKey(imgKey + subKey);
        Map<String, String> sorted = new TreeMap<>(parameters);
        sorted.put("wts", Long.toString(timestamp));

        StringBuilder query = new StringBuilder();
        for (var entry : sorted.entrySet()) {
            if (!query.isEmpty()) {
                query.append('&');
            }
            query.append(encode(entry.getKey())).append('=').append(encode(withoutForbidden(entry.getValue())));
        }
        String unsigned = query.toString();
        return unsigned + "&w_rid=" + md5(unsigned + mixinKey);
    }

    private static String mixinKey(String source) {
        StringBuilder key = new StringBuilder(32);
        for (int index = 0; index < MIXIN_KEY_ENC_TAB.length && key.length() < 32; index++) {
            int position = MIXIN_KEY_ENC_TAB[index];
            if (position < source.length()) {
                key.append(source.charAt(position));
            }
        }
        return key.toString();
    }

    private static String withoutForbidden(String value) {
        return value.replaceAll("[!'()*]", "");
    }

    private static String encode(String value) {
        byte[] bytes = value.getBytes(StandardCharsets.UTF_8);
        StringBuilder encoded = new StringBuilder(bytes.length + 16);
        for (byte item : bytes) {
            int current = item & 0xff;
            if (current >= 'a' && current <= 'z' || current >= 'A' && current <= 'Z'
                    || current >= '0' && current <= '9' || current == '-' || current == '_'
                    || current == '.' || current == '~') {
                encoded.append((char) current);
            } else {
                encoded.append('%');
                encoded.append(Character.toUpperCase(Character.forDigit(current >> 4, 16)));
                encoded.append(Character.toUpperCase(Character.forDigit(current & 0xf, 16)));
            }
        }
        return encoded.toString();
    }

    private static String md5(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("MD5").digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte item : digest) {
                hex.append(Character.forDigit((item >> 4) & 0xf, 16));
                hex.append(Character.forDigit(item & 0xf, 16));
            }
            return hex.toString();
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("MD5 is required for Bilibili request signing.", exception);
        }
    }
}
