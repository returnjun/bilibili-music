package local.music.catalog.types;

public final class InvalidCatalogRequest extends RuntimeException {
    public InvalidCatalogRequest(String message) {
        super(message);
    }
}
