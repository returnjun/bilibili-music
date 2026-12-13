package local.music.catalog;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import local.music.MusicPlayerApplication;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.web.context.WebServerApplicationContext;
import org.springframework.context.ConfigurableApplicationContext;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class TrackResolutionTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final HttpClient HTTP = HttpClient.newHttpClient();
    private static ConfigurableApplicationContext application;
    private static URI endpoint;

    @BeforeAll
    static void startApplication() {
        application = new SpringApplicationBuilder(MusicPlayerApplication.class)
                .run("--server.port=0", "--spring.main.banner-mode=off");
        int port = ((WebServerApplicationContext) application).getWebServer().getPort();
        endpoint = URI.create("http://127.0.0.1:" + port + "/api/tracks/resolve");
    }

    @AfterAll
    static void stopApplication() {
        if (application != null) {
            application.close();
        }
    }

    @Test
    void bareBvReturnsGuestEmbedWithDefaultPartAndStart() throws Exception {
        var response = resolve(" BV1B7411m7LV ");
        assertEquals(200, response.statusCode());
        JsonNode result = JSON.readTree(response.body());
        assertEquals("BV1B7411m7LV", result.path("bvid").asText());
        assertEquals(1, result.path("page").intValue());
        assertEquals(0, result.path("startSeconds").intValue());
        assertEquals("https://player.bilibili.com/player.html?bvid=BV1B7411m7LV&p=1&t=0&autoplay=0&danmaku=0",
                result.path("embedUrl").asText());
        assertEquals("UNAVAILABLE", result.path("metadataStatus").asText());
        assertFalse(result.has("title"));
        assertFalse(result.has("availability"));
    }

    @Test
    void fullLinkKeepsPositionAndDropsUnrelatedParameters() throws Exception {
        var response = resolve("https://www.bilibili.com/video/BV16t4y1d7XE/?p=2&t=10&cid=5&autoplay=1&spm_id_from=333.1#share");
        assertEquals(200, response.statusCode());
        JsonNode result = JSON.readTree(response.body());
        assertEquals(2, result.path("page").intValue());
        assertEquals(10, result.path("startSeconds").intValue());
        assertEquals("https://www.bilibili.com/video/BV16t4y1d7XE/?p=2&t=10", result.path("sourceUrl").asText());
        assertEquals("https://player.bilibili.com/player.html?bvid=BV16t4y1d7XE&p=2&t=10&autoplay=0&danmaku=0",
                result.path("embedUrl").asText());
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "", "BV-too-short", "//www.bilibili.com/video/BV16t4y1d7XE/",
            "https://www.bilibili.com.example.org/video/BV16t4y1d7XE/",
            "https://other.example@www.bilibili.com/video/BV16t4y1d7XE/",
            "https://www.bilibili.com:8123/video/BV16t4y1d7XE/",
            "http://b23.tv/GjxGA2r", "https://b23.tv.example.org/GjxGA2r",
            "https://example.org@b23.tv/GjxGA2r", "https://b23.tv:443/GjxGA2r",
            "https://b23.tv/GjxGA2r/extra", "https://b23.tv/%47jxGA2r",
            "https://www.bilibili.com/video/BV16t4y1d7XE/addon",
            "https://www.bilibili.com/video/BV16t4y1d7XE/?p=0",
            "https://www.bilibili.com/video/BV16t4y1d7XE/?p=1&p=2",
            "https://www.bilibili.com/video/BV16t4y1d7XE/?t=-1",
            "https://www.bilibili.com/video/BV16t4y1d7XE/?t=2147483648"
    })
    void rejectsUnsupportedReferencesAndPositions(String input) throws Exception {
        var response = resolve(input);
        assertEquals(400, response.statusCode());
        assertTrue(response.headers().firstValue("Content-Type").orElseThrow().startsWith("application/problem+json"));
        assertTrue(JSON.readTree(response.body()).path("detail").isTextual());
    }

    @Test
    void rejectsMissingInput() throws Exception {
        assertEquals(400, post("{}").statusCode());
    }

    private HttpResponse<String> resolve(String input) throws Exception {
        return post(JSON.writeValueAsString(Map.of("input", input)));
    }

    private HttpResponse<String> post(String body) throws Exception {
        var request = HttpRequest.newBuilder(endpoint)
                .timeout(Duration.ofSeconds(10))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build();
        return HTTP.send(request, HttpResponse.BodyHandlers.ofString());
    }
}
