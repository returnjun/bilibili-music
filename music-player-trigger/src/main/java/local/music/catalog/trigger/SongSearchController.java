package local.music.catalog.trigger;

import local.music.catalog.api.SongResponse;
import local.music.catalog.application.SearchSongs;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/songs")
public class SongSearchController {
    private final SearchSongs searchSongs;

    public SongSearchController(SearchSongs searchSongs) {
        this.searchSongs = searchSongs;
    }

    @GetMapping
    List<SongResponse> search(@RequestParam(name = "q", required = false) String query) {
        return searchSongs.execute(query);
    }
}
