package local.music.catalog.domain;

import local.music.catalog.types.InvalidCatalogRequest;

import java.text.Normalizer;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;
import java.util.stream.Stream;

public final class SongSearchQuery {
    private static final int MAX_LENGTH = 120;
    private static final Pattern DELIMITERS = Pattern.compile("[^\\p{L}\\p{M}\\p{N}]+");

    private final boolean browseAll;
    private final List<String> keywords;

    public SongSearchQuery(String input) {
        if (input != null && input.length() > MAX_LENGTH) {
            throw new InvalidCatalogRequest("搜索词最多 120 个字符。");
        }
        browseAll = input == null || input.isBlank();
        String normalized = normalize(input == null ? "" : input);
        keywords = normalized.isEmpty() ? List.of() : List.of(normalized.split(" "));
    }

    public List<Recording> matchingRecordings(Song song) {
        if (browseAll || keywords.isEmpty()) {
            return browseAll ? song.recordings() : List.of();
        }
        List<String> titles = Stream.concat(Stream.of(song.title()), song.aliases().stream())
                .map(SongSearchQuery::normalize)
                .toList();
        return song.recordings().stream().filter(recording -> matches(titles, recording)).toList();
    }

    private boolean matches(List<String> titles, Recording recording) {
        String artist = normalize(recording.artist());
        String searchable = String.join(" ", titles) + " " + artist + " " + normalize(recording.label());
        if (keywords.stream().allMatch(searchable::contains)) {
            return true;
        }
        if (keywords.size() != 1) {
            return false;
        }
        String artistName = artist.replace(" ", "");
        String compactQuery = keywords.get(0);
        return titles.stream().map(title -> title.replace(" ", ""))
                .anyMatch(title -> (title + artistName).equals(compactQuery) || (artistName + title).equals(compactQuery));
    }

    private static String normalize(String value) {
        return DELIMITERS.matcher(Normalizer.normalize(value, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT))
                .replaceAll(" ").strip();
    }
}
