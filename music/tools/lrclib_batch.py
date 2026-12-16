
import json, re, sys, urllib.parse
from common import *

CACHE = ROOT + "/raw/lrclib"
INTERVAL = 0.4  # <= 3 req/s
durations = load_durations()

def get_json(url):
    st, body = polite_get(url, INTERVAL, CACHE)
    if st != 200:
        return st, None
    try:
        return st, json.loads(body)
    except Exception:
        return st, None

def title_variants(entry):
    title = entry["title"]
    artist = entry.get("artist", "")
    out = []
    def add(t):
        t = re.sub(r"\s+", " ", (t or "")).strip(" -–—|\"'")
        if t and t.lower() not in [o.lower() for o in out]:
            out.append(t)
    add(title)
    cleaned = clean_title(title, artist)
    add(cleaned)
    for base in (cleaned, title):
        b = unicodedata.normalize("NFKC", base)
        for sep in (" - ", " – ", " — ", " | "):
            if sep in b:
                left, right = b.split(sep, 1)
                add(clean_title(left, artist)); add(clean_title(right, artist))
                break
        # bracket-free version
        nb = BRACKET.sub(" ", b).strip()
        if len(norm(nb)) >= 2: add(nb)
    for m in re.finditer(r"《([^》]{1,40})》", title):
        add(m.group(1).lstrip("#"))
    # quoted piece
    m = re.search(r"[\"'“‘]([^\"'”’]{2,})[\"'”’]", BRACKET.sub(" ", title))
    if m: add(m.group(1))
    names = [norm(a) for a in artist_variants(entry)]
    kept = [out[0]] + [t for t in out[1:] if norm(t) not in names and len(norm(t)) >= 1]
    return kept[:7]

def artist_variants(entry):
    a = entry.get("artist", "")
    out = [a]
    parts = artist_parts(a)
    if parts and parts[0] != a: out.append(parts[0])
    # channel names like "X - Topic"
    if a.endswith(" - Topic"): out.append(a[:-8])
    return out

def score(entry, cand, titles):
    ts = max(title_sim(t, cand.get("trackName") or cand.get("name") or "") for t in titles)
    ar = max(artist_sim(a, cand.get("artistName") or "") for a in artist_variants(entry))
    d = dur_seconds(durations.get(entry.get("youtubeId")))
    cd = cand.get("duration")
    dd = abs(d - cd) if (d and cd) else None
    return ts, ar, dd

def accept(ts, ar, dd):
    if ts >= 0.85 and ar >= 0.75: return True
    if ts >= 0.95 and ar >= 0.6 and dd is not None and dd <= 3: return True
    if ar >= 0.85 and ts >= 0.75 and dd is not None and dd <= 3: return True
    return False

def has_lyrics(c):
    return bool((c.get("plainLyrics") or "").strip() or (c.get("syncedLyrics") or "").strip())

def process(entry):
    titles = title_variants(entry)
    artists = artist_variants(entry)
    d = dur_seconds(durations.get(entry.get("youtubeId")))
    log = {"id": entry["id"], "title": entry["title"], "artist": entry["artist"], "duration": d, "titles": titles, "tries": [], "rejected": []}
    best = None
    # 1) /api/get with original, cleaned, sides
    for t in titles[:4]:
        for a in artists[:1]:
            q = {"track_name": t, "artist_name": a}
            if d: q["duration"] = d
            url = "https://lrclib.net/api/get?" + urllib.parse.urlencode(q)
            st, c = get_json(url)
            if st == 404 and d:
                q.pop("duration")
                url = "https://lrclib.net/api/get?" + urllib.parse.urlencode(q)
                st, c = get_json(url)
            log["tries"].append({"url": url, "status": st})
            if c and isinstance(c, dict) and c.get("id"):
                ts, ar, dd = score(entry, c, titles)
                if ts >= 0.6 and ar >= 0.5:
                    best = (c, ts, ar, dd, "get")
                    break
                log["rejected"].append({"lrclibId": c.get("id"), "trackName": c.get("trackName"), "artistName": c.get("artistName"), "ts": round(ts, 2), "ar": round(ar, 2), "via": "get"})
        if best: break
    # 2) /api/search fallback
    if not best or not has_lyrics(best[0]):
        cands = []
        queries = []
        for t in titles[:4]:
            queries.append(t + " " + artists[0])
        queries.append(titles[0])
        seen_q = set()
        for q in queries:
            if q.lower() in seen_q: continue
            seen_q.add(q.lower())
            url = "https://lrclib.net/api/search?" + urllib.parse.urlencode({"q": q})
            st, res = get_json(url)
            log["tries"].append({"url": url, "status": st})
            if isinstance(res, list):
                cands.extend(res)
            good = [c for c in cands if accept(*score(entry, c, titles))]
            if any(has_lyrics(c) for c in good):
                break
        ranked = []
        for c in cands:
            ts, ar, dd = score(entry, c, titles)
            if accept(ts, ar, dd):
                ranked.append((has_lyrics(c), bool((c.get("syncedLyrics") or "").strip()), ts + ar, -(dd or 0), c, ts, ar, dd))
            else:
                if ts >= 0.6 or ar >= 0.8:
                    log["rejected"].append({"lrclibId": c.get("id"), "trackName": c.get("trackName"), "artistName": c.get("artistName"), "ts": round(ts, 2), "ar": round(ar, 2), "dd": dd, "via": "search"})
        if ranked:
            ranked.sort(key=lambda r: (r[0], r[1], r[2], r[3]), reverse=True)
            r = ranked[0]
            if not best or (has_lyrics(r[4]) and not has_lyrics(best[0])) or (not has_lyrics(best[0])):
                best = (r[4], r[5], r[6], r[7], "search")
    if best:
        c = best[0]
        log["match"] = {"lrclibId": c["id"], "trackName": c.get("trackName"), "artistName": c.get("artistName"), "duration": c.get("duration"),
                        "ts": round(best[1], 2), "ar": round(best[2], 2), "dd": best[3], "via": best[4],
                        "instrumental": c.get("instrumental"), "synced": bool((c.get("syncedLyrics") or "").strip()), "plain": bool((c.get("plainLyrics") or "").strip())}
        log["_lyrics"] = (c.get("plainLyrics") or "") or re.sub(r"\[[^\]]*\]", "", c.get("syncedLyrics") or "")
    # dedupe rejected
    seen = set(); rej = []
    for r in log["rejected"]:
        if r["lrclibId"] in seen: continue
        seen.add(r["lrclibId"]); rej.append(r)
    log["rejected"] = rej[:8]
    return log

if __name__ == "__main__":
    cat = load_catalog()
    only = sys.argv[1:] 
    out = []
    for i, e in enumerate(cat):
        if only and e["id"] not in only: continue
        log = process(e)
        out.append(log)
        m = log.get("match")
        print(i, e["id"], repr(e["title"])[:50], "|", e["artist"][:25], "=>", (m["lrclibId"], m["trackName"], m["artistName"], m["synced"], m["plain"], m["via"]) if m else None, flush=True)
        if not only:
            json.dump(out, open(ROOT + "/lrclib_results.json", "w"), ensure_ascii=False, indent=1)
    if only:
        json.dump(out, open(ROOT + "/lrclib_sample.json", "w"), ensure_ascii=False, indent=1)
