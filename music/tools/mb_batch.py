import os
"""MusicBrainz pass: recording search (title+artist), sure matches only, then recording tags/genres
and artist genres. <= 1 request/second, identifying User-Agent, cached raw responses."""
import sys, json, os, time, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common
from common import polite_get, title_sim, artist_sim, load_catalog
from lrclib_batch import title_variants, artist_variants
from itunes_batch import VERSION
from deezer_batch import artist_from_title

common.UA = "DongMusicGenre/1.0 ( https://github.com/Dong-Xuyong/Dong-Xuyong.github.io )"
OUT = os.environ.get("GENRE_WORK", os.path.join(os.path.dirname(os.path.abspath(__file__)), "genre-work"))
RAW = OUT + "/raw/mb"
os.makedirs(RAW, exist_ok=True)
RES = OUT + "/mb_results.json"

def get(url):
    for attempt in range(4):
        st, body = polite_get(url, 1.1, RAW)
        if st == 200:
            try: return json.loads(body)
            except Exception: return {}
        time.sleep(3 * (attempt + 1))
    return {}

def lucene(s):
    return "".join("\\" + c if c in '+-&|!(){}[]^"~*?:\\/' else c for c in s)

def ok(e, rec, titles):
    tn = rec.get("title") or ""
    names = []
    for a in rec.get("artist-credit", []) or []:
        if isinstance(a, dict):
            if a.get("name"): names.append(a["name"])
            if a.get("artist", {}).get("name"): names.append(a["artist"]["name"])
    ts = max(title_sim(t, tn) for t in titles)
    ar = max([artist_sim(a, n) for a in artist_variants(e) for n in names] + [0])
    if ts >= 0.85 and ar >= 0.75: return True
    if ts >= 0.9 and max([artist_from_title(e, n) for n in names] + [0]) >= 0.85: return True
    return False

def taglist(obj):
    out = []
    for k in ("genres", "tags"):
        for t in obj.get(k) or []:
            if t.get("name") and (t.get("count") or 0) >= 1:
                out.append({"name": t["name"], "count": t.get("count"), "kind": k})
    return out

def main(only_ids=None):
    cat = load_catalog()
    res = json.load(open(RES)) if os.path.exists(RES) else {}
    for i, e in enumerate(cat):
        if e["id"] in res: continue
        if only_ids is not None and e["id"] not in only_ids: continue
        titles = title_variants(e)
        artist = artist_variants(e)[0]
        cands = []
        for t in titles[:2]:
            q = 'recording:"' + lucene(t) + '" AND artist:"' + lucene(artist) + '"'
            d = get("https://musicbrainz.org/ws/2/recording/?fmt=json&limit=8&query=" + urllib.parse.quote(q))
            cands.extend(d.get("recordings", []) or [])
            if any(ok(e, c, titles) for c in cands): break
        rec = {"id": e["id"], "title": e["title"], "artist": e["artist"], "match": None}
        good = [c for c in cands if ok(e, c, titles)]
        if good:
            sv = set(m.group(1).lower() for m in VERSION.finditer(e["title"] + " " + e["artist"]))
            def is_ver(c):
                txt = (c.get("title") or "") + " " + (c.get("disambiguation") or "")
                return bool(set(m.group(1).lower() for m in VERSION.finditer(txt)) - sv)
            good.sort(key=lambda c: (is_ver(c), -(c.get("score") or 0)))
            pick = good[0]
            full = get("https://musicbrainz.org/ws/2/recording/" + pick["id"] + "?fmt=json&inc=genres+tags+artist-credits")
            tags = taglist(full)
            artist_tags = []
            aids = [a["artist"]["id"] for a in full.get("artist-credit", []) if isinstance(a, dict) and a.get("artist")]
            if aids:
                ad = get("https://musicbrainz.org/ws/2/artist/" + aids[0] + "?fmt=json&inc=genres+tags")
                artist_tags = taglist(ad)
            rec["match"] = {"mbid": pick["id"], "title": pick.get("title"), "disambiguation": pick.get("disambiguation"),
                            "artists": [a.get("name") for a in pick.get("artist-credit", []) if isinstance(a, dict)],
                            "version": is_ver(pick), "tags": tags, "artistTags": artist_tags,
                            "artistId": aids[0] if aids else None}
        res[e["id"]] = rec
        if len(res) % 10 == 0:
            json.dump(res, open(RES, "w"), ensure_ascii=False, indent=1)
            print(i, len(res), flush=True)
    json.dump(res, open(RES, "w"), ensure_ascii=False, indent=1)
    print("done", len(res), sum(1 for r in res.values() if r["match"]), flush=True)

if __name__ == "__main__":
    ids = None
    if len(sys.argv) > 1:
        ids = set(json.load(open(sys.argv[1])))
    main(ids)
