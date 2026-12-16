
import json, re, sys, urllib.parse
from common import *
from lrclib_batch import title_variants, artist_variants

CACHE = ROOT + "/raw/itunes"
INTERVAL = 3.1

def get_json(url):
    st, body = polite_get(url, INTERVAL, CACHE, timeout=25)
    if st != 200: return st, None
    try: return st, json.loads(body)
    except Exception: return st, None

VERSION = re.compile(r"\b(live|remix|karaoke|instrumental|acoustic|cover|sped up|slowed|tribute|made famous|in the style of|originally performed)\b", re.I)

def process(entry):
    titles = title_variants(entry)
    artists = artist_variants(entry)
    log = {"id": entry["id"], "title": entry["title"], "artist": entry["artist"], "tries": [], "rejected": [], "candidates": []}
    results = []
    queries = []
    for t in titles[:3]:
        queries.append((artists[0] + " " + t).strip())
    if len(artists) > 1:
        queries.append((artists[1] + " " + titles[min(1, len(titles)-1)]).strip())
    for q in queries:
        url = "https://itunes.apple.com/search?" + urllib.parse.urlencode({"term": q, "entity": "song", "limit": 5})
        st, res = get_json(url)
        log["tries"].append({"url": url, "status": st, "n": len(res.get("results", [])) if isinstance(res, dict) else None})
        if isinstance(res, dict):
            results.extend(res.get("results", []))
        good = [c for c in results if accept(entry, c, titles)[0]]
        if good: break
    seen = set(); best = None
    for c in results:
        tid = c.get("trackId")
        if tid in seen: continue
        seen.add(tid)
        ok, ts, ar, why = accept(entry, c, titles)
        rec = {"trackId": tid, "trackName": c.get("trackName"), "artistName": c.get("artistName"), "collectionName": c.get("collectionName"),
               "releaseDate": c.get("releaseDate"), "primaryGenreName": c.get("primaryGenreName"), "ts": round(ts, 2), "ar": round(ar, 2)}
        if ok:
            log["candidates"].append(rec)
        elif ts >= 0.6 or ar >= 0.8:
            rec["why"] = why
            log["rejected"].append(rec)
    if log["candidates"]:
        # earliest release among accepted matches = original release year
        dated = [c for c in log["candidates"] if c.get("releaseDate")]
        dated.sort(key=lambda c: c["releaseDate"])
        pick = dated[0] if dated else log["candidates"][0]
        year = int(pick["releaseDate"][:4]) if pick.get("releaseDate") else None
        log["match"] = dict(pick, year=year)
    log["rejected"] = log["rejected"][:6]
    return log

def accept(entry, c, titles):
    tn = c.get("trackName") or ""
    an = c.get("artistName") or ""
    ts = max(title_sim(t, tn) for t in titles)
    ar = max(artist_sim(a, an) for a in artist_variants(entry))
    src = entry["title"] + " " + entry.get("artist", "")
    # version mismatch: candidate is live/remix/karaoke/cover while the entry is not
    cv = set(m.group(1).lower() for m in VERSION.finditer(tn + " " + an + " " + (c.get("collectionName") or "")))
    sv = set(m.group(1).lower() for m in VERSION.finditer(src))
    if (cv - sv) & {"karaoke", "tribute", "made famous", "in the style of", "originally performed", "cover"}:
        return False, ts, ar, "karaoke/tribute"
    if (cv - sv) & {"live", "remix"} and ts < 0.97:
        return False, ts, ar, "live/remix version"
    if ts >= 0.85 and ar >= 0.8:
        return True, ts, ar, ""
    if ts >= 0.95 and ar >= 0.7:
        return True, ts, ar, ""
    return False, ts, ar, "low similarity"

if __name__ == "__main__":
    cat = load_catalog()
    only = sys.argv[1:]
    out = []
    for i, e in enumerate(cat):
        if only and e["id"] not in only: continue
        log = process(e)
        out.append(log)
        m = log.get("match")
        print(i, e["id"], repr(e["title"])[:50], "|", e["artist"][:25], "=>", (m["trackName"], m["artistName"], m["year"], m["primaryGenreName"]) if m else None, flush=True)
        json.dump(out, open(ROOT + ("/itunes_sample.json" if only else "/itunes_results.json"), "w"), ensure_ascii=False, indent=1)
