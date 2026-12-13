package local.music.catalog.domain;

public interface BilibiliSearchProvider {
    BilibiliSearchPage search(String keyword, int page);
}
