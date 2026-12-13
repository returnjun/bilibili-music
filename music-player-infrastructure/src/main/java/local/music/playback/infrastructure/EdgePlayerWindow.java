package local.music.playback.infrastructure;

import java.io.BufferedWriter;
import java.io.Closeable;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

/** One isolated official player per connected local client. No request data is a process argument. */
public final class EdgePlayerWindow implements Closeable {
    private final Process process;
    private final BufferedWriter input;

    public EdgePlayerWindow(int port, Consumer<String> receive, Runnable disconnected) throws IOException {
        Path root = Path.of("").toAbsolutePath();
        if (root.endsWith("music-player-app")) root = root.getParent();
        Path script = root.resolve("frontend/desktop/compact-player.mjs");
        if (!Files.isRegularFile(script) || !Files.isRegularFile(root.resolve("frontend/node_modules/playwright-core/package.json"))) {
            throw new IOException("Desktop player is not installed");
        }
        process = new ProcessBuilder("node.exe", script.toString(), Integer.toString(port))
                .redirectError(ProcessBuilder.Redirect.INHERIT).start();
        input = process.outputWriter(StandardCharsets.UTF_8);
        Thread reader = new Thread(() -> {
            try (var output = process.inputReader(StandardCharsets.UTF_8)) {
                String line;
                while ((line = output.readLine()) != null) {
                    if (line.length() > 2048) break;
                    receive.accept(line);
                }
            } catch (IOException ignored) {
                // Closing the window or the application closes the pipe.
            } finally {
                disconnected.run();
            }
        }, "official-player-events");
        reader.setDaemon(true);
        reader.start();
    }

    public synchronized void send(String message) throws IOException {
        input.write(message);
        input.newLine();
        input.flush();
    }

    @Override
    public synchronized void close() {
        try {
            input.close();
        } catch (IOException ignored) {
            // The window may have been closed first.
        }
        process.onExit().orTimeout(5, TimeUnit.SECONDS)
                .exceptionally(error -> { process.destroy(); return process; });
    }
}
