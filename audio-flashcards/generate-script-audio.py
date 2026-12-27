#!/usr/bin/env python3
"""Generate neural MP3 + lineTimings for one speaking script.

Requires: pip install edge-tts
Voices: en-US-AndrewMultilingualNeural (EN), pt-PT-DuarteNeural (PT-PT)
"""
from __future__ import annotations

import argparse
import asyncio
import json
import re
import sys
from pathlib import Path

CUE_RE = re.compile(r"\[(?:PAUSE|SLOW|EMPHASIZE|DROP PITCH|LOUDER|BREATHE)\]")


def strip_cues(line: str) -> str:
    text = CUE_RE.sub(" ", line or "")
    return re.sub(r"\s+", " ", text).strip()


def voice_for(script: dict) -> str:
    if script.get("voice"):
        return str(script["voice"])
    lang = str(script.get("lang") or "en")
    return "pt-PT-DuarteNeural" if lang.lower().startswith("pt") else "en-US-AndrewMultilingualNeural"


async def synthesize(text: str, voice: str, dest: Path) -> list[dict]:
    try:
        import edge_tts
    except ImportError as exc:
        raise SystemExit("Install edge-tts first: pip install edge-tts") from exc

    communicate = edge_tts.Communicate(text, voice)
    boundaries = []
    dest.parent.mkdir(parents=True, exist_ok=True)
    with dest.open("wb") as audio:
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                boundaries.append(
                    {
                        "text": chunk.get("text") or "",
                        "start": chunk["offset"] / 10_000_000,
                        "end": (chunk["offset"] + chunk["duration"]) / 10_000_000,
                    }
                )
    return boundaries


def line_timings(lines: list[str], words: list[dict], duration: float) -> list[dict]:
    spoken = [strip_cues(line) for line in lines]
    timings = []
    cursor = 0
    for i, line in enumerate(spoken):
        tokens = [t for t in re.findall(r"\S+", line)]
        if not tokens:
            start = timings[-1]["end"] if timings else 0.0
            timings.append({"start": round(start, 3), "end": round(start + 0.4, 3)})
            continue
        start = words[cursor]["start"] if cursor < len(words) else (timings[-1]["end"] if timings else 0.0)
        take = min(len(tokens), max(0, len(words) - cursor))
        if take:
            end = words[cursor + take - 1]["end"]
            cursor += take
        else:
            end = start + max(0.8, duration / max(1, len(spoken)))
        if i == len(spoken) - 1:
            end = max(end, duration)
        timings.append({"start": round(start, 3), "end": round(end, 3)})
    return timings


def mp3_duration(path: Path) -> float:
    # Fallback: last word end, else file size estimate is avoided.
    return 0.0


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--script", required=True, help="JSON file with one script object or {scripts:[...]}")
    parser.add_argument("--out", required=True, help="Output directory for MP3 files")
    parser.add_argument("--id", default="", help="Script id when the file holds a pack")
    args = parser.parse_args()

    payload = json.loads(Path(args.script).read_text(encoding="utf-8"))
    if "scripts" in payload:
        scripts = payload["scripts"]
        script = next((s for s in scripts if s.get("id") == args.id), None) if args.id else scripts[0]
    else:
        script = payload
    if not script or not script.get("lines"):
        raise SystemExit("Script needs id and lines")

    lines = script["lines"]
    spoken = " ".join(strip_cues(line) for line in lines if strip_cues(line))
    voice = voice_for(script)
    out_dir = Path(args.out)
    mp3 = out_dir / f"{script['id']}.mp3"
    words = await synthesize(spoken, voice, mp3)
    duration = words[-1]["end"] if words else 0.0
    timings = line_timings(lines, words, duration)
    result = {
        "id": script["id"],
        "voice": voice,
        "audioUrl": f"audio/scripts/{script['id']}.mp3",
        "audioDurationSec": round(duration, 2),
        "lineTimings": timings,
        "file": str(mp3),
    }
    json.dump(result, sys.stdout, indent=2)
    sys.stdout.write("\n")


if __name__ == "__main__":
    asyncio.run(main())
