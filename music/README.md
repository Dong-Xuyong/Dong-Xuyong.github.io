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
| use | `driving`, `gym`, `focus`, `rest` |
| energy | `low`, `medium`, or `high` |

Tempo chips come from `bpm`: `<100 BPM`, `100–120 BPM`, `>120 BPM`. `null` matches none.
