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
| use | `driving`, `gym`, `focus`, `rest`; imported tracks may also use `workout`, `karaoke`, `party` |
| energy | `low`, `medium`, `high`, or `null` when unknown |
| playlists | string[], optional. YouTube Music playlist names the track came from (`Liked` = liked music). Drives the Playlist chip group |

Tempo chips come from `bpm`: `<100 BPM`, `100–120 BPM`, `>120 BPM`. `null` matches none.

Imported tracks keep `bpm: null` and `energy: null` until verified. Filters: OR inside a group, AND across groups. The Artist group shows the 30 most frequent artists when there are more.
