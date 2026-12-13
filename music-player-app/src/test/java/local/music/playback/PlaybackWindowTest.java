package local.music.playback;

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
import java.net.http.WebSocket;
import java.net.http.WebSocketHandshakeException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

class PlaybackWindowTest {
    private static final HttpClient HTTP = HttpClient.newHttpClient();
    private static ConfigurableApplicationContext application;
    private static String origin;
    private static URI endpoint;

    @BeforeAll
    static void start() {
        application = new SpringApplicationBuilder(MusicPlayerApplication.class)
                .run("--server.port=0", "--spring.main.banner-mode=off");
        int port = ((WebServerApplicationContext) application).getWebServer().getPort();
        origin = "http://127.0.0.1:" + port;
        endpoint = URI.create("ws://127.0.0.1:" + port + "/api/playback/window");
    }

    @AfterAll
    static void stop() {
        if (application != null) application.close();
    }

    @Test
    void servesOnlyTheLocalScreenShell() throws Exception {
        var response = HTTP.send(HttpRequest.newBuilder(URI.create(origin + "/official-screen.html")).GET().build(),
                HttpResponse.BodyHandlers.ofString());
        assertEquals(200, response.statusCode());
        assertTrue(response.body().contains("frame-src https://player.bilibili.com"));
    }

    @Test
    void anotherOriginCannotOpenAWindow() {
        var error = assertThrows(CompletionException.class, () -> HTTP.newWebSocketBuilder()
                .header("Origin", "https://other.invalid").buildAsync(endpoint, new WebSocket.Listener() {})
                .orTimeout(5, TimeUnit.SECONDS).join());
        var rejected = assertInstanceOf(WebSocketHandshakeException.class, error.getCause());
        assertEquals(403, rejected.getResponse().statusCode());
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "{}",
            "{\"action\":\"load\",\"token\":\"477901c3-a97b-4a12-bbc8-b7bd0c3065a9\",\"bvid\":\"invalid\",\"page\":1,\"start\":0}",
            "{\"action\":\"play\",\"token\":\"477901c3-a97b-4a12-bbc8-b7bd0c3065a9\"}"
    })
    void invalidFirstMessagesCloseTheSession(String invalid) throws Exception {
        var closed = new CompletableFuture<Integer>();
        var session = HTTP.newWebSocketBuilder().header("Origin", origin)
                .buildAsync(endpoint, new WebSocket.Listener() {
                    @Override
                    public CompletionStage<?> onClose(WebSocket socket, int status, String reason) {
                        closed.complete(status);
                        return null;
                    }
                }).get(5, TimeUnit.SECONDS);
        try {
            session.sendText(invalid, true).get(5, TimeUnit.SECONDS);
            assertEquals(1007, closed.get(5, TimeUnit.SECONDS));
        } finally {
            session.abort();
        }
    }
}
