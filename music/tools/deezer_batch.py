import os
"""Deezer pass: search tracks by title+artist, keep sure matches, fetch album genres. Cached raw responses."""
import sys, json, os, urllib.parse, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import polite_get, title_sim, artist_sim, load_catalog
from lrclib_batch import title_variants, artist_variants
from itunes_batch import VERSION

OUT = os.environ.get("GENRE_WORK", os.path.join(os.path.dirname(os.path.abspath(__file__)), "genre-work"))
RAW = OUT + "/raw/deezer"
os.makedirs(RAW, exist_ok=True)

def get(url):
    st, body = polite_get(url, 0.25, RAW)
    try: return json.loads(body) if st == 200 else {}
    except Exception: return {}

def artist_from_title(entry, cand_artist):
    best = 0
    for t in [entry["title"]] + title_variants(entry):
        t2 = t.replace(" – ", " - ")
        if " - " in t2:
            best = max(best, artist_sim(t2.split(" - ", 1)[0], cand_artist))
    return best

def run(cat):
    res = {}
    if os.path.exists(OUT + "/deezer_results.json"):
        res = json.load(open(OUT + "/deezer_results.json"))
    for i, e in enumerate(cat):
        if e["id"] in res: continue
        titles = title_variants(e)
        artists = artist_variants(e)
        queries = []
        for t in titles[:3]:
            queries.append(f'{artists[0]} {t}'.strip())
        found = []
        for q in queries:
            d = get("https://api.deezer.com/search?limit=8&q=" + urllib.parse.quote(q))
            found.extend(d.get("data", []) or [])
            if any(ok_match(e, c, titles) for c in found): break
        best = None
        for c in found:
            if not ok_match(e, c, titles): continue
            tn = c.get("title") or ""
            cv = set(m.group(1).lower() for m in VERSION.finditer(tn + " " + (c.get("album", {}).get("title") or "")))
            sv = set(m.group(1).lower() for m in VERSION.finditer(e["title"] + " " + e["artist"]))
            version = bool(cv - sv)
            key = (version, -(c.get("rank") or 0))
            if best is None or key < best[0]:
                best = (key, c)
        rec = {"id": e["id"], "title": e["title"], "artist": e["artist"], "match": None}
        if best:
            c = best[1]
            alb = c.get("album", {})
            genres = []
            if alb.get("id"):
                a = get(f"https://api.deezer.com/album/{alb['id']}")
                genres = [g.get("name") for g in ((a.get("genres") or {}).get("data") or []) if g.get("name")]
            rec["match"] = {"deezerId": c.get("id"), "title": c.get("title"), "artist": c.get("artist", {}).get("name"),
                            "album": alb.get("title"), "albumId": alb.get("id"), "genres": genres, "version": best[0][0]}
        res[e["id"]] = rec
        if i % 25 == 0:
            json.dump(res, open(OUT + "/deezer_results.json", "w"), ensure_ascii=False, indent=1)
            print(i, len(res), flush=True)
    json.dump(res, open(OUT + "/deezer_results.json", "w"), ensure_ascii=False, indent=1)
    print("done", len(res), sum(1 for r in res.values() if r["match"]), flush=True)

def ok_match(e, c, titles):
    tn = c.get("title") or c.get("title_short") or ""
    an = (c.get("artist") or {}).get("name") or ""
    ts = max([title_sim(t, tn) for t in titles] + [title_sim(t, c.get("title_short") or "") for t in titles])
    ar = max(artist_sim(a, an) for a in artist_variants(e))
    if ts >= 0.85 and ar >= 0.75: return True
    if ts >= 0.9 and artist_from_title(e, an) >= 0.85: return True
    return False

if __name__ == "__main__":
    run(load_catalog())
