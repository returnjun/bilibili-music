package local.music.catalog.trigger;

import local.music.catalog.api.BilibiliSearchResponse;
import local.music.catalog.application.SearchBilibili;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/bilibili")
public class BilibiliController {
    private final SearchBilibili searchBilibili;

    public BilibiliController(SearchBilibili searchBilibili) {
        this.searchBilibili = searchBilibili;
    }

    @GetMapping("/search")
    BilibiliSearchResponse search(@RequestParam(name = "q", defaultValue = "") String query,
                                  @RequestParam(defaultValue = "1") int page) {
        return searchBilibili.execute(query, page);
    }
}
