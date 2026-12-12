package local.music.catalog.domain;

public final class InvalidTrackReference extends RuntimeException {
    public InvalidTrackReference(String message) {
        super(message);
    }
}
