#!/usr/bin/env python3
"""Audit Chinese songs and fill LRCLIB ids plus NetEase/QQ lyric fallbacks.

LRCLIB is checked first, with Traditional titles/artists folded to Simplified
before scoring. Songs that still have no LRCLIB lyrics are looked up on NetEase
Cloud Music and QQ Music. Only exact or high-confidence title+artist matches
are kept; lyrics are converted to Simplified Chinese and never invented.

Usage:
  python3 music/tools/enrich_zh_lyrics.py           # audit, print counts
  python3 music/tools/enrich_zh_lyrics.py --write   # update catalog + fallback JSON
  python3 music/tools/enrich_zh_lyrics.py --limit 20
"""
from __future__ import print_function

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

from common import (
    HAN,
    HANGUL,
    KANA,
    artist_parts,
    artist_sim,
    clean_title,
    load_catalog,
    title_sim,
)
from language import metadata_language

try:
    from opencc import OpenCC
    T2S = OpenCC("t2s")
    S2T = OpenCC("s2t")
except Exception:
    T2S = None
    S2T = None

HERE = os.path.dirname(os.path.abspath(__file__))
MUSIC = os.path.dirname(HERE)
CATALOG_PATH = os.path.join(MUSIC, "data", "music.json")
FALLBACK_PATH = os.path.join(MUSIC, "data", "lyrics-fallback.json")
WORK = os.environ.get("LYRICS_WORK", os.path.join(HERE, "lyrics-work"))
CACHE = os.path.join(WORK, "raw")
REPORT_PATH = os.path.join(WORK, "report.json")

UA_LRCLIB = "DongMusicEnrich/1.0 (personal music app; contact via github Dong-Xuyong)"
UA_BROWSER = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)

LRC_LINE = re.compile(r"\[(\d{1,3}):(\d{1,2}(?:\.\d+)?)\]")
META_LINE = re.compile(r"^\[(ti|ar|al|by|offset|re|ve):", re.I)
CREDIT_LINE = re.compile(
    r"^(作?词|作?詞|作曲|编曲|編曲|制作人|製作人|出品|监制|監製|录音|錄音|"
    r"混音|母带|母帶|吉他|贝斯|貝斯|鼓|弦乐|弦樂)\s*[:：]"
)
EMPTY_LYRIC = re.compile(r"(暂无歌词|暫無歌詞|纯音乐|純音樂|此歌曲为没有填词|没有填词)")

_last = {}
NET_FAILS = {"lrclib": 0, "netease": 0, "qq": 0}


def to_simp(text):
    s = "" if text is None else str(text)
    if not s:
        return s
    # Prefer the same OpenCC build the Music app uses (tw->cn). The Python
    # reimplementation leaves some Traditional characters such as 著 unchanged.
    converted = node_to_simp(s)
    if converted is not None:
        return converted
    if T2S is not None:
        try:
            return T2S.convert(s)
        except Exception:
            return s
    return s


_NODE_T2CN = None


def node_to_simp(text):
    global _NODE_T2CN
    if _NODE_T2CN is False:
        return None
    try:
        import subprocess
        if _NODE_T2CN is None:
            probe = subprocess.run(
                ["node", "-e", "require('./opencc-t2cn.js')"],
                cwd=MUSIC,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=10,
            )
            _NODE_T2CN = probe.returncode == 0
            if not _NODE_T2CN:
                return None
        proc = subprocess.run(
            [
                "node",
                "-e",
                "var OpenCC=require('./opencc-t2cn.js');"
                "var c=OpenCC.Converter({from:'tw',to:'cn'});"
                "process.stdout.write(c(require('fs').readFileSync(0,'utf8')));",
            ],
            cwd=MUSIC,
            input=text,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=20,
            universal_newlines=True,
        )
        if proc.returncode != 0:
            return None
        return proc.stdout
    except Exception:
        _NODE_T2CN = False
        return None


def to_trad(text):
    s = "" if text is None else str(text)
    if S2T is not None and s:
        try:
            return S2T.convert(s)
        except Exception:
            return s
    return s


def is_chinese_song(entry):
    lang = entry.get("language")
    if lang == "Chinese":
        return True
    if lang in ("Japanese", "Korean", "English", "Portuguese", "Spanish", "French", "Italian"):
        return False
    text = (entry.get("title") or "") + " " + (entry.get("artist") or "")
    if KANA.search(text) or HANGUL.search(text):
        return False
    if HAN.search(text):
        return True
    guessed, _src = metadata_language(entry)
    return guessed == "Chinese"


def polite_get(url, min_interval, headers, timeout=20):
    os.makedirs(CACHE, exist_ok=True)
    import hashlib
    path = os.path.join(CACHE, hashlib.sha1(url.encode("utf-8")).hexdigest() + ".json")
    if os.path.exists(path):
        rec = json.load(open(path, encoding="utf-8"))
        return rec["status"], rec["body"]
    host = urllib.parse.urlparse(url).netloc
    wait = min_interval - (time.time() - _last.get(host, 0))
    if wait > 0:
        time.sleep(wait)
    status, body = None, None
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                status = resp.status
                body = resp.read().decode("utf-8", "replace")
            break
        except urllib.error.HTTPError as err:
            status = err.code
            body = err.read().decode("utf-8", "replace") if err.fp else ""
            if err.code == 429 or err.code >= 500:
                time.sleep(8 * (attempt + 1))
                continue
            break
        except Exception as err:
            status = -1
            body = str(err)
            time.sleep(4 * (attempt + 1))
    _last[host] = time.time()
    if status in (200, 404):
        json.dump(
            {"url": url, "status": status, "body": body, "fetched": time.strftime("%Y-%m-%dT%H:%M:%S")},
            open(path, "w", encoding="utf-8"),
            ensure_ascii=False,
        )
    return status, body


def get_json(url, interval, headers, source):
    status, body = polite_get(url, interval, headers)
    if status != 200:
        if status not in (404,):
            NET_FAILS[source] = NET_FAILS.get(source, 0) + 1
        return status, None
    text = (body or "").strip()
    if text.startswith("callback(") or text.startswith("MusicJsonCallback("):
        start = text.find("(")
        end = text.rfind(")")
        if start != -1 and end > start:
            text = text[start + 1 : end]
    try:
        return status, json.loads(text)
    except Exception:
        NET_FAILS[source] = NET_FAILS.get(source, 0) + 1
        return status, None


def lrclib_headers():
    return {"User-Agent": UA_LRCLIB, "Accept": "application/json"}


def netease_headers():
    return {
        "User-Agent": UA_BROWSER,
        "Accept": "application/json,text/plain,*/*",
        "Referer": "https://music.163.com/",
    }


def qq_headers():
    return {
        "User-Agent": UA_BROWSER,
        "Accept": "application/json,text/plain,*/*",
        "Referer": "https://y.qq.com/",
    }


def title_variants(entry):
    title = entry.get("title") or ""
    artist = entry.get("artist") or ""
    out = []

    def add(t):
        t = re.sub(r"\s+", " ", (t or "")).strip(" -–—|\"'")
        if t and t.lower() not in [o.lower() for o in out]:
            out.append(t)

    add(title)
    add(clean_title(title, artist))
    add(to_simp(title))
    add(to_trad(title))
    for base in list(out):
        for sep in (" - ", " – ", " — ", " | "):
            if sep in base:
                left, right = base.split(sep, 1)
                add(clean_title(left, artist))
                add(clean_title(right, artist))
                break
    return out[:8]


def artist_variants(entry):
    artist = entry.get("artist") or ""
    out = []
    extras = artist_parts(artist)
    for a in [artist, to_simp(artist), to_trad(artist)] + extras:
        a = (a or "").strip()
        if a and a not in out:
            out.append(a)
        simp = to_simp(a)
        trad = to_trad(a)
        if simp and simp not in out:
            out.append(simp)
        if trad and trad not in out:
            out.append(trad)
    return out


def has_lyrics(cand):
    return bool((cand.get("plainLyrics") or "").strip() or (cand.get("syncedLyrics") or "").strip())


def score_lrclib(entry, cand, titles):
    ts = max(title_sim(t, cand.get("trackName") or cand.get("name") or "") for t in titles)
    ar = max(artist_sim(a, cand.get("artistName") or "") for a in artist_variants(entry))
    return ts, ar


def accept_lrclib(ts, ar):
    if ts >= 0.85 and ar >= 0.75:
        return True
    if ts >= 0.95 and ar >= 0.6:
        return True
    return False


def pick_lrclib(entry, cands, titles):
    ranked = []
    for cand in cands:
        if not cand or not cand.get("id"):
            continue
        ts, ar = score_lrclib(entry, cand, titles)
        if not accept_lrclib(ts, ar):
            continue
        ranked.append((
            has_lyrics(cand),
            bool((cand.get("syncedLyrics") or "").strip()),
            ts + ar,
            cand,
            ts,
            ar,
        ))
    if not ranked:
        return None
    ranked.sort(key=lambda row: (row[0], row[1], row[2]), reverse=True)
    best = ranked[0]
    return {"cand": best[3], "ts": best[4], "ar": best[5]}


def lookup_lrclib(entry):
    titles = title_variants(entry)
    artists = artist_variants(entry)
    headers = lrclib_headers()
    # 1) stored id
    if entry.get("lrclibId"):
        url = "https://lrclib.net/api/get/" + str(entry["lrclibId"])
        _st, rec = get_json(url, 0.35, headers, "lrclib")
        if rec and rec.get("id"):
            ts, ar = score_lrclib(entry, rec, titles)
            if ts >= 0.6 and ar >= 0.5 and has_lyrics(rec):
                return {"id": rec["id"], "via": "id", "ts": ts, "ar": ar, "synced": bool((rec.get("syncedLyrics") or "").strip())}
    # 2) exact get with Simplified and Traditional names
    for title in titles[:4]:
        for artist in artists[:2]:
            q = urllib.parse.urlencode({"track_name": title, "artist_name": artist})
            url = "https://lrclib.net/api/get?" + q
            _st, rec = get_json(url, 0.35, headers, "lrclib")
            if rec and rec.get("id"):
                ts, ar = score_lrclib(entry, rec, titles)
                if accept_lrclib(ts, ar) and has_lyrics(rec):
                    return {"id": rec["id"], "via": "get", "ts": ts, "ar": ar, "synced": bool((rec.get("syncedLyrics") or "").strip())}
    # 3) search: q=title finds Traditional-indexed rows that track_name+artist misses
    queries = []
    for title in titles[:4]:
        queries.append(title)
        queries.append((title + " " + (entry.get("artist") or "")).strip())
    seen = set()
    cands = []
    for q in queries:
        key = q.lower()
        if not q or key in seen:
            continue
        seen.add(key)
        url = "https://lrclib.net/api/search?" + urllib.parse.urlencode({"q": q})
        _st, res = get_json(url, 0.35, headers, "lrclib")
        if isinstance(res, list):
            cands.extend(res)
        hit = pick_lrclib(entry, cands, titles)
        if hit and has_lyrics(hit["cand"]) and (hit["cand"].get("syncedLyrics") or "").strip():
            rec = hit["cand"]
            return {"id": rec["id"], "via": "search", "ts": hit["ts"], "ar": hit["ar"], "synced": True}
    hit = pick_lrclib(entry, cands, titles)
    if hit and has_lyrics(hit["cand"]):
        rec = hit["cand"]
        return {
            "id": rec["id"],
            "via": "search",
            "ts": hit["ts"],
            "ar": hit["ar"],
            "synced": bool((rec.get("syncedLyrics") or "").strip()),
        }
    return None


def lrc_to_plain(text):
    lines = []
    for raw in str(text or "").splitlines():
        line = LRC_LINE.sub("", raw).strip()
        if not line or META_LINE.match(raw.strip()):
            continue
        lines.append(line)
    return "\n".join(lines).strip()


def looks_synced(text):
    return bool(LRC_LINE.search(text or ""))


def usable_lyrics(synced, plain):
    synced = to_simp(synced or "").strip()
    plain = to_simp(plain or "").strip()
    if synced and not looks_synced(synced):
        if not plain:
            plain = synced
        synced = ""
    if synced:
        plain = lrc_to_plain(synced)
    elif plain and looks_synced(plain):
        synced = plain
        plain = lrc_to_plain(plain)
    blob = (plain or synced or "").strip()
    if not blob or EMPTY_LYRIC.search(blob):
        return None
    # Drop a file that is only credits / title cards.
    body = "\n".join(
        line for line in (plain or "").splitlines()
        if line.strip() and not CREDIT_LINE.match(line.strip())
    ).strip()
    if len(re.sub(r"\s+", "", body)) < 8:
        return None
    out = {}
    if synced:
        out["synced"] = synced
    if plain:
        out["plain"] = plain
    return out


def names_match(entry, title, artist):
    titles = title_variants(entry)
    ts = max(title_sim(t, title or "") for t in titles)
    ar = max(artist_sim(a, artist or "") for a in artist_variants(entry))
    if ts >= 0.9 and ar >= 0.8:
        return True, ts, ar
    if ts >= 0.95 and ar >= 0.7:
        return True, ts, ar
    return False, ts, ar


def netease_artists(song):
    names = []
    for key in ("artists", "ar"):
        for item in song.get(key) or []:
            name = item.get("name") if isinstance(item, dict) else None
            if name:
                names.append(name)
    return " / ".join(names)


def fetch_netease_lyric(song_id):
    url = "https://music.163.com/api/song/lyric?id=%s&lv=1&kv=1&tv=-1" % int(song_id)
    _st, data = get_json(url, 0.45, netease_headers(), "netease")
    if not isinstance(data, dict):
        return None
    if data.get("nolyric") or data.get("uncollected"):
        return None
    lrc = ((data.get("lrc") or {}).get("lyric") or "").strip()
    return usable_lyrics(lrc if looks_synced(lrc) else "", lrc)


def lookup_netease(entry):
    headers = netease_headers()
    stored = ((entry.get("source") or {}).get("netease"))
    if stored:
        url = "https://music.163.com/api/song/detail?ids=[%s]" % int(stored)
        _st, data = get_json(url, 0.45, headers, "netease")
        songs = (data or {}).get("songs") or []
        song = songs[0] if songs else None
        if song:
            title = song.get("name") or ""
            artist = netease_artists(song)
            ok, ts, ar = names_match(entry, title, artist)
            if ok:
                lyric = fetch_netease_lyric(song.get("id") or stored)
                if lyric:
                    lyric.update({"src": "netease", "matchTitle": title, "matchArtist": artist, "ts": ts, "ar": ar})
                    return lyric
    query = ((entry.get("title") or "") + " " + (entry.get("artist") or "")).strip()
    url = "https://music.163.com/api/cloudsearch/pc?" + urllib.parse.urlencode({
        "s": query, "type": 1, "limit": 8, "offset": 0,
    })
    _st, data = get_json(url, 0.45, headers, "netease")
    songs = ((data or {}).get("result") or {}).get("songs") or []
    best = None
    for song in songs:
        title = song.get("name") or ""
        artist = netease_artists(song)
        ok, ts, ar = names_match(entry, title, artist)
        if not ok:
            continue
        key = ts + ar
        if not best or key > best[0]:
            best = (key, song, title, artist, ts, ar)
    if not best:
        return None
    lyric = fetch_netease_lyric(best[1].get("id"))
    if not lyric:
        return None
    lyric.update({"src": "netease", "matchTitle": best[2], "matchArtist": best[3], "ts": best[4], "ar": best[5]})
    return lyric


def qq_singers(song):
    names = []
    for item in song.get("singer") or []:
        name = item.get("name") if isinstance(item, dict) else None
        if name:
            names.append(name)
    return " / ".join(names)


def fetch_qq_lyric(songmid):
    url = "https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?" + urllib.parse.urlencode({
        "songmid": songmid, "format": "json", "nobase64": 1, "g_tk": 5381,
    })
    _st, data = get_json(url, 0.45, qq_headers(), "qq")
    if not isinstance(data, dict):
        return None
    lrc = (data.get("lyric") or "").strip()
    return usable_lyrics(lrc if looks_synced(lrc) else "", lrc)


def lookup_qq(entry):
    query = ((entry.get("title") or "") + " " + (entry.get("artist") or "")).strip()
    url = "https://c.y.qq.com/soso/fcgi-bin/client_search_cp?" + urllib.parse.urlencode({
        "w": query, "format": "json", "n": 8, "p": 1,
    })
    _st, data = get_json(url, 0.45, qq_headers(), "qq")
    songs = ((((data or {}).get("data") or {}).get("song") or {}).get("list")) or []
    best = None
    for song in songs:
        title = song.get("songname") or song.get("name") or ""
        artist = qq_singers(song)
        ok, ts, ar = names_match(entry, title, artist)
        if not ok:
            continue
        # Prefer the original recording over a short remix/改编 when scores tie.
        interval = song.get("interval") or 0
        key = (ts + ar, interval)
        if not best or key > best[0]:
            best = (key, song, title, artist, ts, ar)
    if not best:
        return None
    mid = best[1].get("songmid")
    if not mid:
        return None
    lyric = fetch_qq_lyric(mid)
    if not lyric:
        return None
    lyric.update({"src": "qq", "matchTitle": best[2], "matchArtist": best[3], "ts": best[4], "ar": best[5]})
    return lyric


def compact_fallback(rec):
    out = {"src": rec.get("src") or "fallback"}
    if rec.get("synced"):
        out["synced"] = rec["synced"]
    if rec.get("plain"):
        out["plain"] = rec["plain"]
    return out


def load_fallback():
    if not os.path.exists(FALLBACK_PATH):
        return {}
    try:
        data = json.load(open(FALLBACK_PATH, encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--write", action="store_true", help="write lrclibId updates and fallback lyrics")
    parser.add_argument("--limit", type=int, default=0, help="audit only the first N Chinese songs")
    parser.add_argument("--skip-fallback", action="store_true", help="only audit LRCLIB matches")
    args = parser.parse_args()

    if T2S is None:
        print("OpenCC t2s is required for Simplified/Traditional matching.", file=sys.stderr)
        return 2

    catalog = load_catalog()
    chinese = [e for e in catalog if is_chinese_song(e)]
    if args.limit:
        chinese = chinese[: args.limit]

    existing_fallback = load_fallback()
    fallback = dict(existing_fallback)
    report = {
        "chinese": len(chinese),
        "lrclib": 0,
        "lrclibNewIds": 0,
        "lrclibKeptIds": 0,
        "fallbackNetease": 0,
        "fallbackQq": 0,
        "missing": 0,
        "network": NET_FAILS,
        "songs": [],
    }

    id_updates = {}
    for i, entry in enumerate(chinese):
        row = {"id": entry["id"], "title": entry.get("title"), "artist": entry.get("artist")}
        hit = lookup_lrclib(entry)
        if hit:
            report["lrclib"] += 1
            row["lrclibId"] = hit["id"]
            row["via"] = "lrclib:" + hit["via"]
            if entry.get("lrclibId") == hit["id"]:
                report["lrclibKeptIds"] += 1
            else:
                report["lrclibNewIds"] += 1
                id_updates[entry["id"]] = hit["id"]
            fallback.pop(entry["id"], None)
            print("%d/%d LRCLIB %s %s | %s -> %s" % (
                i + 1, len(chinese), hit["id"], entry["id"], entry.get("title"), hit["via"]
            ), flush=True)
        else:
            lyric = None
            if not args.skip_fallback:
                lyric = lookup_netease(entry) or lookup_qq(entry)
            if lyric:
                fallback[entry["id"]] = compact_fallback(lyric)
                if lyric.get("src") == "qq":
                    report["fallbackQq"] += 1
                else:
                    report["fallbackNetease"] += 1
                row["via"] = lyric.get("src")
                print("%d/%d FALLBACK %s %s | %s -> %s" % (
                    i + 1, len(chinese), lyric.get("src"), entry["id"], entry.get("title"), lyric.get("matchTitle")
                ), flush=True)
            else:
                report["missing"] += 1
                row["via"] = "none"
                print("%d/%d NONE %s | %s / %s" % (
                    i + 1, len(chinese), entry["id"], entry.get("title"), entry.get("artist")
                ), flush=True)
        report["songs"].append(row)

    os.makedirs(WORK, exist_ok=True)
    json.dump(report, open(REPORT_PATH, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    print("")
    print("Chinese songs:", report["chinese"])
    print("LRCLIB matches:", report["lrclib"])
    print("  existing lrclibId kept:", report["lrclibKeptIds"])
    print("  lrclibId populated/updated:", report["lrclibNewIds"])
    print("NetEase fallback:", report["fallbackNetease"])
    print("QQ fallback:", report["fallbackQq"])
    print("Still no lyrics:", report["missing"])
    print("Network failures:", NET_FAILS)

    if args.write:
        if id_updates:
            for entry in catalog:
                if entry["id"] in id_updates:
                    entry["lrclibId"] = id_updates[entry["id"]]
            with open(CATALOG_PATH, "w", encoding="utf-8") as fh:
                json.dump(catalog, fh, ensure_ascii=False, indent=2)
                fh.write("\n")
        # Keep fallback keys stable and drop entries that now match LRCLIB.
        ordered = {k: fallback[k] for k in sorted(fallback)}
        with open(FALLBACK_PATH, "w", encoding="utf-8") as fh:
            json.dump(ordered, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
        print("Wrote", CATALOG_PATH)
        print("Wrote", FALLBACK_PATH, "(%d songs)" % len(ordered))
    return 0


if __name__ == "__main__":
    sys.exit(main())
