package local.music.phone;

import com.fasterxml.jackson.databind.ObjectMapper;
import local.music.MusicPlayerApplication;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.web.context.WebServerApplicationContext;
import org.springframework.context.ConfigurableApplicationContext;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import static org.junit.jupiter.api.Assertions.*;

class PhoneLinkTest {
    private static final HttpClient HTTP = HttpClient.newHttpClient();
    private static ConfigurableApplicationContext app;
    private static String base;

    @BeforeAll
    static void start() {
        app = new SpringApplicationBuilder(MusicPlayerApplication.class)
                .run("--server.port=0", "--spring.main.banner-mode=off");
        int port = ((WebServerApplicationContext) app).getWebServer().getPort();
        base = "http://127.0.0.1:" + port + "/api/phone/";
    }

    @AfterAll
    static void stop() {
        if (app != null) app.close();
    }

    private static HttpRequest.Builder request(String endpoint) {
        return HttpRequest.newBuilder(URI.create(base + endpoint)).header("X-Music-Player", "1");
    }

    private static HttpResponse<String> send(HttpRequest.Builder request) throws Exception {
        return HTTP.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void disabledAtStartupAndNoArchive() throws Exception {
        var response = send(request("status"));
        assertEquals(200, response.statusCode());
        var data = new ObjectMapper().readTree(response.body());
        assertTrue(data.get("url").isNull());
        assertTrue(data.get("code").isNull());
        assertFalse(data.get("paired").asBoolean());
        assertFalse(data.get("sharing").asBoolean());
        assertFalse(data.get("speaker").asBoolean());
        assertEquals("no-store", response.headers().firstValue("Cache-Control").orElseThrow());
        assertEquals(403, send(request("library")).statusCode());
    }

    @Test
    void desktopDisallowsForeignSiteAndMissingHeader() throws Exception {
        assertEquals(403, send(request("status").header("Origin", "https://other.invalid")).statusCode());
        assertEquals(403, send(HttpRequest.newBuilder(URI.create(base + "status"))).statusCode());
        assertEquals(403, send(request("pair").POST(HttpRequest.BodyPublishers.noBody())).statusCode());
        assertEquals(403, send(request("speaker")).statusCode());
    }

    @Test
    void cannotOpenAllInterfaces() throws Exception {
        var response = send(request("open").header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString("{\"ip\":\"0.0.0.0\"}")));
        assertEquals(400, response.statusCode());
        assertNull(app.getBean(PhoneLink.class).status().url());
    }

    @Test
    void matchesOnlyPrivatePeersInTheSelectedSubnet() {
        var network = new PhoneLink.Network("192.168.30.130", "Wi-Fi", 25);
        assertTrue(network.accepts("192.168.30.250"));
        assertFalse(network.accepts("192.168.30.126"));
        assertFalse(network.accepts("192.168.31.130"));
        assertFalse(network.accepts("127.0.0.1"));
        assertFalse(network.accepts("::1"));
        assertFalse(new PhoneLink.Network("172.16.10.2", "Wi-Fi", 8).accepts("172.48.10.3"));
    }
}
