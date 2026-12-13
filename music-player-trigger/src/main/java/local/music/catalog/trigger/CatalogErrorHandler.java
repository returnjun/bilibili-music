package local.music.catalog.trigger;

import local.music.catalog.types.BilibiliUnavailable;
import local.music.catalog.types.InvalidCatalogRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice(basePackageClasses = SongSearchController.class)
public class CatalogErrorHandler {
    @ExceptionHandler(InvalidCatalogRequest.class)
    ProblemDetail invalidRequest(InvalidCatalogRequest exception) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, exception.getMessage());
    }

    @ExceptionHandler(BilibiliUnavailable.class)
    ProblemDetail bilibiliUnavailable(BilibiliUnavailable exception) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_GATEWAY, exception.getMessage());
    }
}
