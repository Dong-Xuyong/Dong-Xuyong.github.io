# Music

`/music/`

## `data/music.json`

Array of entries.

| field | |
| --- | --- |
| id | string |
| type | `track` or `album` |
| title | string |
| artist | string |
| youtube | url |
| youtubeId | string, track |
| playlistId | string, album |
| bpm | number or null |
| genre | string[] |
| mood | string[] |
| use | multi-label array from `driving`, `gym`, `focus`, `rest`, `workout`, `karaoke`, `party` |
| energy | `low`, `medium`, `high`, or `null` when unknown |
| playlists | string[], optional. YouTube Music playlist names the track came from (`Liked` = liked music). Drives the Playlist chip group |
| lrclibId | number, optional. LRCLIB record id for the song's lyrics, found by a batch lookup. LRCLIB lyrics themselves stay live; Chinese songs missing from LRCLIB may have a fallback in `data/lyrics-fallback.json` |
| lyricsOffset | number, optional. Seconds added to lyric timestamps when matching the player. Positive means the highlighted line comes later, for a video whose intro is longer than the album audio the LRC follows |
| language | string, optional. From the title/artist script, the playlist (Rap pt, cpop), the LRCLIB lyrics text, or `scripts/tag-language.js`. Left empty when unknown |
| year | number, optional. Release year from a matched iTunes Search result |
| decade | string, optional. Derived from `year`, e.g. `2010s` |

Tempo chips come from `bpm`: `<100 BPM`, `100–120 BPM`, `>120 BPM`. `null` matches none.

Imported tracks keep `bpm: null` and `energy: null` until verified. Filters: OR inside a group, AND across groups. The Artist group shows the 30 most frequent artists when there are more.

Lyrics: a song page fetches lyrics live from LRCLIB (`/api/get/<lrclibId>`, then `/api/get` with the original title, the cleaned title and each side of ` - `, then `/api/search`). Traditional LRCLIB titles and artists are converted to Simplified before scoring, and CJK songs also search `q=<title>` when `track_name`+`artist_name` misses. A plain hit does not stop the search: a synced record of the same song is preferred, including when the artist name is romanized. If LRCLIB has no match, the page loads `data/lyrics-fallback.json` on demand for NetEase/QQ lyrics collected by `tools/enrich_zh_lyrics.py`. Enhanced LRC (A2) word-time tags such as `<00:43.373>` are stripped, and word-per-line dumps are joined back into full lines, at one shared normalizer used for live lookup, fallback lyrics, and the localStorage cache. For a Chinese song, romanized pinyin-only lyrics (Latin letters with tone marks and almost no Han characters) are skipped so another LRCLIB candidate or the NetEase/QQ fallback can supply Han lyrics; mixed songs may still contain English lines. Synced lyrics follow the player time plus the song's `lyricsOffset` and any per-song nudge saved in the karaoke view. Plain lyrics show "Unsynced lyrics" in the full-screen view and start at the top. Results are cached in localStorage. "No lyrics found" is shown when nothing matches. Language and Decade chip groups filter like the others; the top Genre row shows the 15 most frequent genres, and the Filters sheet lists them all.

Favorites: a heart on each card toggles a local favorite. Tracks tagged `Liked` in `playlists` or `moods` start as favorites; unfavorite and extra favorites persist in `localStorage` (`music-favorites`). The Favorites chip filters that live set. Play counts persist in `music-plays` and increment once per track per play session (in-app start or Play on YouTube). Stats opens from the header.
