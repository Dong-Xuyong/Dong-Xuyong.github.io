# Genre pipeline

Fills `mainGenre` and `genres` (at most 4) in `music/data/music.json`.

Order of sources, each used only on a sure title+artist match:
1. iTunes `primaryGenreName`, from `genre-work/itunes_pick.json` (built earlier from the cached iTunes responses).
2. Deezer: `python3 music/tools/deezer_batch.py` writes `genre-work/deezer_results.json` (album genres).
3. MusicBrainz: `python3 music/tools/mb_batch.py [ids.json]` writes `genre-work/mb_results.json`. At most 1 request per second, with an identifying User-Agent. Recording tags first, then the artist's genres.
4. The library's own `genre` tags and the `cpop` playlist.
5. The same artist's other songs, if at least 75% of them share one main genre.

Otherwise the song is left blank.

Then run `python3 music/tools/build_genres.py --write`.

Names are normalised by `genre_map.py`. Working files and cached raw responses go in `genre-work/`, or in `$GENRE_WORK`.
For new songs, such as a NetEase import, add them to music.json, run the Deezer and MusicBrainz batches (cached responses are reused), then run the build.

# Use pipeline

Fills multi-label `use` tags (`driving`, `gym`, `focus`, `rest`, `workout`, `karaoke`, `party`) in `music/data/music.json` from playlists, genres, moods, artist/title cues, and lyrics availability.

Run `python3 music/tools/build_uses.py` for a dry-run audit, or `python3 music/tools/build_uses.py --write` to update `music/data/music.json`.

# Chinese lyrics enrichment

Audits Chinese songs against LRCLIB with Simplified/Traditional folding, then fills `music/data/lyrics-fallback.json` from NetEase Cloud Music or QQ Music when LRCLIB has no high-confidence match.

```
python3 music/tools/enrich_zh_lyrics.py
python3 music/tools/enrich_zh_lyrics.py --write
```

Requires OpenCC (`t2s` / `s2t`). Cached HTTP responses go in `lyrics-work/`. Fallback lyrics are loaded by the app only when a song page needs them.
