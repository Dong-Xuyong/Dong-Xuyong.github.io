# Speaking sync contract

Personal speaking data lives only in the private repo `Dong-Xuyong/speaking-data`, using the shared `dong-gh-sync` token. Do not write speaking state to `progress-sync`. Do not commit personal recordings, transcripts, or ratings to this public repo.

Do not modify `data/index.json`, `data/reps.json`, `data/sessions/`, or existing `audio/` files. Add new files for new data.

## Content (read)

Bundled fallback in this app:

- `data/path.json` — stages and lessons
- `data/habits.json` — habit pick list
- `data/scripts.json` — vocal drills and prepared talks

Optional private overlays, merged by `id` (synced entry adds or overrides):

- `data/path.json`
- `data/habits.json`
- `data/scripts.json`

A synced script may include `voice`, `audioUrl`, `audioDurationSec`, and `lineTimings`. Audio for private scripts lives under `audio/` in speaking-data.

`data/reps.json` stays the daily-rep source, newest first. Existing fields: `date`, `title`, `focus`, `note`, `audio`, `transcript`, optional `reflectionQuestion {number,text}`. Optional new fields: `framework`, `prompt`. If `prompt` is missing, the app strips a `27 Dec drive-rep prompt — ` style prefix from `title`. `focus` seeds the one thing to change.

Disconnected, or a missing private file: use the bundled set.

## User state (read/write)

File: `data/user-state.json`

```json
{
  "v": 1,
  "updatedAt": "ISO-8601",
  "habits": { "ids": [], "custom": [], "updatedAt": "" },
  "stories": { "<id>": { "promptId": "", "seed": "", "updatedAt": "" } },
  "path": { "lessons": { "<id>": { "done": true, "updatedAt": "" } }, "rungs": {}, "updatedAt": "" },
  "ratings": { "<slug>": { "scores": {}, "note": "", "updatedAt": "" } },
  "takes": { "<id>": { "kind": "daily", "transcript": "", "metrics": {}, "updatedAt": "" } },
  "baseline": { "prompt": "", "updatedAt": "" },
  "tombstones": { "take:<id>": { "deletedAt": "" } }
}
```

Rules:

- Merge per item by `updatedAt`. Later write wins.
- Preserve unknown keys.
- Deletions write a tombstone. A later stale copy must not resurrect the item.
- On SHA conflict (HTTP 409), re-read, merge, retry once.
- Keep a local cache (`speaking-user-state-v1`) so the app works offline.
- Existing `speaking-self-rating:<slug>` localStorage rows migrate into `ratings`.
- Do not put raw audio blobs in this JSON. Recordings stay on the device.

## Author checks

```bash
node audio-flashcards/validate-content.js
node audio-flashcards/validate-content.js --path path/to/path.json --scripts path/to/scripts.json --habits path/to/habits.json
```

Neural audio for a new teleprompter script:

```bash
python3 audio-flashcards/generate-script-audio.py --script path/to/one-script.json --out audio-flashcards/audio/scripts
```

English voice: `en-US-AndrewMultilingualNeural`. Portuguese: `pt-PT-DuarteNeural`.
