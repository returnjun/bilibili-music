package local.music.catalog;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import local.music.MusicPlayerApplication;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.web.context.WebServerApplicationContext;
import org.springframework.context.ConfigurableApplicationContext;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.stream.StreamSupport;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SongSearchTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final HttpClient HTTP = HttpClient.newHttpClient();
    private static ConfigurableApplicationContext application;
    private static URI server;

    @BeforeAll
    static void startApplication() {
        application = new SpringApplicationBuilder(MusicPlayerApplication.class)
                .run("--server.port=0", "--spring.main.banner-mode=off");
        int port = ((WebServerApplicationContext) application).getWebServer().getPort();
        server = URI.create("http://127.0.0.1:" + port);
    }

    @AfterAll
    static void stopApplication() {
        if (application != null) {
            application.close();
        }
    }

    @Test
    void browseContainsBothAudioAndBilibiliOnlySongs() throws Exception {
        var response = HTTP.send(request("/api/songs").GET().build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(200, response.statusCode());
        var songs = JSON.readTree(response.body());
        var ids = StreamSupport.stream(songs.spliterator(), false).map(song -> song.path("id").asText()).toList();
        assertTrue(ids.contains("qing-tong"));
        assertTrue(ids.contains("mary-little-lamb"));
        assertTrue(ids.contains("twinkle-little-star"));
        assertEquals(ids.size(), ids.stream().distinct().count());
    }

    @Test
    void titleGroupsOriginalAndCoverWithoutImportingTheMakingOf() throws Exception {
        var songs = matches("青铜");
        assertEquals(1, songs.size());
        var song = songs.path(0);
        assertEquals("qing-tong", song.path("id").asText());
        var recordings = song.path("recordings");
        assertEquals(2, recordings.size());
        var videos = StreamSupport.stream(recordings.spliterator(), false)
                .flatMap(recording -> StreamSupport.stream(recording.path("videos").spliterator(), false)).toList();
        assertEquals(2, videos.size());
        assertTrue(videos.stream().anyMatch(video -> video.path("bvid").asText().equals("BV16t4y1d7XE")
                && video.path("page").asInt() == 1));
        assertTrue(videos.stream().anyMatch(video -> video.path("bvid").asText().equals("BV1HC4y1Y7tM")));
        assertFalse(videos.stream().anyMatch(video -> video.path("bvid").asText().equals("BV16t4y1d7XE")
                && video.path("page").asInt() != 1));
        videos.forEach(video -> assertEquals("RECORDING", video.path("relation").asText()));
    }

    @Test
    void curatedLoveSongSearchExposesDistinctOfficialVideoReferences() throws Exception {
        var songs = matches("就是爱你");
        assertEquals(1, songs.size());
        assertEquals("jiu-shi-ai-ni", songs.path(0).path("id").asText());
        var recordings = songs.path(0).path("recordings");
        assertEquals(3, recordings.size());
        var bvids = StreamSupport.stream(recordings.spliterator(), false).map(recording -> {
            assertFalse(recording.has("audioUrl"));
            assertTrue(recording.path("lyrics").isArray());
            assertEquals(0, recording.path("lyrics").size());
            assertTrue(recording.path("durationSeconds").asInt() > 0);
            var videos = recording.path("videos");
            assertEquals(1, videos.size());
            var video = videos.path(0);
            assertEquals(1, video.path("page").asInt());
            assertEquals("player.bilibili.com", URI.create(video.path("embedUrl").asText()).getHost());
            return video.path("bvid").asText();
        }).toList();
        assertEquals(List.of("BV1hS4y1e7TD", "BV19T411Z7DU", "BV1K54y1W7b9"), bvids);
    }

    @Test
    void blueAndWhitePorcelainSearchReturnsTheMusicVideoAndGalaClip() throws Exception {
        var songs = matches("周杰伦 青花瓷");
        assertEquals(1, songs.size());
        var song = songs.path(0);
        assertEquals("青花瓷", song.path("title").asText());
        var recordings = song.path("recordings");
        assertEquals(2, recordings.size());
        var bvids = StreamSupport.stream(recordings.spliterator(), false).map(recording -> {
            assertEquals("周杰伦", recording.path("artist").asText());
            assertFalse(recording.has("audioUrl"));
            assertEquals(0, recording.path("lyrics").size());
            var videos = recording.path("videos");
            assertEquals(1, videos.size());
            var video = videos.path(0);
            assertEquals(1, video.path("page").asInt());
            assertEquals("player.bilibili.com", URI.create(video.path("embedUrl").asText()).getHost());
            return video.path("bvid").asText();
        }).toList();
        assertEquals(List.of("BV1Exv8ecEuq", "BV1bsZKBCEE7"), bvids);
    }

    @ParameterizedTest
    @ValueSource(strings = {"  青铜 刘欢  ", "刘欢 青铜", "刘欢青铜"})
    void titleAndArtistMatchOneRecording(String query) throws Exception {
        var songs = matches(query);
        assertEquals(1, songs.size());
        var recordings = songs.path(0).path("recordings");
        assertEquals(1, recordings.size());
        assertEquals("刘欢", recordings.path(0).path("artist").asText());
    }

    @Test
    void videoOnlyResultDoesNotClaimAudioOrLyrics() throws Exception {
        var songs = matches("除夕 Ａ－ＳＯＵＬ");
        assertEquals(1, songs.size());
        assertEquals("chu-xi", songs.path(0).path("id").asText());
        var recording = songs.path(0).path("recordings").path(0);
        assertFalse(recording.has("audioUrl"));
        assertTrue(recording.path("lyrics").isArray());
        assertEquals(0, recording.path("lyrics").size());
        var video = recording.path("videos").path(0);
        assertEquals("BV1Ga41127eH", video.path("bvid").asText());
        assertEquals("player.bilibili.com", URI.create(video.path("embedUrl").asText()).getHost());
    }

    @ParameterizedTest
    @CsvSource({"MARY had a LiTTLe Lamb,mary-little-lamb", "小星星,twinkle-little-star"})
    void realAudioResultsHaveTimedLyricsRelatedVideoAndMediaRange(String query, String songId) throws Exception {
        var songs = matches(query);
        assertEquals(1, songs.size());
        assertEquals(songId, songs.path(0).path("id").asText());
        var recording = songs.path(0).path("recordings").path(0);
        var audioUrl = recording.path("audioUrl").asText();
        assertEquals("/media/" + songId + ".mp3", audioUrl);
        var videos = recording.path("videos");
        assertEquals(1, videos.size());
        assertEquals("SAME_SONG", videos.path(0).path("relation").asText());
        var firstCue = recording.path("lyrics").path(0);
        var secondCue = recording.path("lyrics").path(1);
        assertTrue(firstCue.path("atSeconds").isNumber());
        assertFalse(firstCue.path("text").asText().isBlank());
        assertTrue(secondCue.path("atSeconds").asDouble() > firstCue.path("atSeconds").asDouble());
        var response = HTTP.send(request(audioUrl).header("Range", "bytes=0-31").GET().build(),
                HttpResponse.BodyHandlers.ofByteArray());
        assertEquals(206, response.statusCode());
        assertEquals(32, response.body().length);
        assertTrue(response.headers().firstValue("Content-Type").orElseThrow().startsWith("audio/"));
        assertTrue(response.headers().firstValue("Content-Range").orElseThrow().startsWith("bytes 0-31/"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"这首歌不存在于曲库", "???", "刘欢 花宴ichika"})
    void unmatchedQueryReturnsEmptyArray(String query) throws Exception {
        var songs = matches(query);
        assertTrue(songs.isArray());
        assertEquals(0, songs.size());
    }

    @Test
    void oversizedQueryReturnsProblemDetails() throws Exception {
        var response = search("字".repeat(121));
        assertEquals(400, response.statusCode());
        assertTrue(response.headers().firstValue("Content-Type").orElseThrow().startsWith("application/problem+json"));
        assertTrue(JSON.readTree(response.body()).path("detail").asText().contains("120"));
    }

    private JsonNode matches(String input) throws Exception {
        var response = search(input);
        assertEquals(200, response.statusCode(), response.body());
        return JSON.readTree(response.body());
    }

    private HttpResponse<String> search(String input) throws Exception {
        return HTTP.send(request("/api/songs?q=" + URLEncoder.encode(input, StandardCharsets.UTF_8)).GET().build(),
                HttpResponse.BodyHandlers.ofString());
    }

    private HttpRequest.Builder request(String path) {
        return HttpRequest.newBuilder(server.resolve(path)).timeout(Duration.ofSeconds(10));
    }
}
