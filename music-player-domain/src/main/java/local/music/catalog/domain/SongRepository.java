package local.music.catalog.domain;

import java.util.List;

public interface SongRepository {
    List<Song> findAll();
}
