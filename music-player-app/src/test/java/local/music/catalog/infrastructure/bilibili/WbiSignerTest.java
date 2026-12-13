package local.music.catalog.infrastructure.bilibili;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;

class WbiSignerTest {
    @Test
    void signsSearchParametersWithTheMixinKey() {
        String query = WbiSigner.sign(
                "7cd084941338484aae1ad9425b84077c",
                "4932caff0ff746eab6f01bf08b70ac45",
                Map.of("search_type", "video", "keyword", "找自己", "page", "1", "page_size", "24"),
                1_700_000_000L);

        assertEquals("keyword=%E6%89%BE%E8%87%AA%E5%B7%B1&page=1&page_size=24&search_type=video"
                + "&wts=1700000000&w_rid=b65ee62eb030a4554bd80dce79914bbc", query);
    }

    @Test
    void removesCharactersBilibiliExcludesBeforeSigning() {
        String query = WbiSigner.sign("0123456789abcdef0123456789abcdef",
                "0123456789abcdef0123456789abcdef", Map.of("keyword", "a b!'()*&c"), 1_700_000_000L);

        assertEquals("keyword=a%20b%26c&wts=1700000000&w_rid=f0af2a6e9fa2651f8f24fdc9a96d8b0f", query);
    }
}
