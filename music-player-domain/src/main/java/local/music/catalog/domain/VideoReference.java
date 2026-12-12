package local.music.catalog.domain;

import java.util.Objects;
import java.util.regex.Pattern;

public record VideoReference(String title, String bvid, int page, Relation relation) {
    private static final Pattern BVID = Pattern.compile("BV[A-Za-z0-9]{10}");

    public VideoReference {
        if (title == null || title.isBlank()) {
            throw new IllegalArgumentException("A video reference requires a title.");
        }
        if (!isBvid(bvid) || page < 1) {
            throw new IllegalArgumentException("A video reference requires a BV identifier and a positive page.");
        }
        Objects.requireNonNull(relation, "A video reference requires a relation to the recording.");
    }

    public static boolean isBvid(String value) {
        return value != null && BVID.matcher(value).matches();
    }

    public enum Relation {
        RECORDING,
        SAME_SONG
    }
}
