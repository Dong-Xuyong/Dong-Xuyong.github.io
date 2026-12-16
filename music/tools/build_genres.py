import os
"""Assign mainGenre + genres (<=4) to catalog entries.
Order: iTunes primaryGenreName (sure match) -> Deezer album genres -> MusicBrainz recording genres/tags
-> MusicBrainz artist genres -> library genre tags / cpop playlist -> artist consensus. Else blank."""
import sys, json, os, collections, copy
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from genre_map import norm, known

G = os.environ.get("GENRE_WORK", os.path.join(os.path.dirname(os.path.abspath(__file__)), "genre-work"))

def load(p, default):
    return json.load(open(p)) if os.path.exists(p) else default

def labels_main(labels):
    """Return list of (main, sub, label) for labels that map to a main genre."""
    out = []
    for l in labels:
        m, s = norm(l)
        if m: out.append((m, s, l))
    return out

CHINESE_POP_HINT = lambda e: e.get("language") == "Chinese" or "cpop" in (e.get("playlists") or []) or "C-pop" in (e.get("genre") or [])

def decide(e, it, dz, mb):
    subs = []
    def add_sub(s):
        if s and s not in subs: subs.append(s)
    evidence = []  # (source, main, label)
    if it and it.get("primaryGenreName"):
        m, s = norm(it["primaryGenreName"])
        if m: evidence.append(("itunes", m, it["primaryGenreName"])); add_sub(s)
        elif s: add_sub(s)
    if dz and dz.get("match") and not dz["match"].get("version"):
        for g in dz["match"].get("genres") or []:
            m, s = norm(g)
            if m: evidence.append(("deezer", m, g)); add_sub(s)
            elif s: add_sub(s)
    mbm = mb.get("match") if mb else None
    if mbm and not mbm.get("version"):
        rec_tags = sorted(mbm.get("tags") or [], key=lambda t: -(t.get("count") or 0))
        for t in rec_tags:
            m, s = norm(t["name"])
            if m: evidence.append(("musicbrainz", m, t["name"])); add_sub(s)
            elif s: add_sub(s)
    # library tags already on the song
    for g in e.get("genre") or []:
        m, s = norm(g)
        if m: evidence.append(("library", m, g)); add_sub(s)
        elif s: add_sub(s)
    if "cpop" in (e.get("playlists") or []):
        evidence.append(("library", "C-pop", "cpop playlist"))
    # pick by source priority
    main, source = None, None
    for src in ("itunes", "deezer", "musicbrainz", "library"):
        c = [x for x in evidence if x[0] == src]
        if not c: continue
        if src == "musicbrainz":
            main = collections.Counter(x[1] for x in c).most_common(1)[0][0]
        else:
            main = c[0][1]
        source = src
        break
    if main is None and mbm:
        at = sorted(mbm.get("artistTags") or [], key=lambda t: -(t.get("count") or 0))
        c = [norm(t["name"])[0] for t in at if norm(t["name"])[0]]
        if c:
            main, source = c[0], "musicbrainz-artist"
            for t in at:
                add_sub(norm(t["name"])[1])
    # refine generic labels
    if main == "Pop" and CHINESE_POP_HINT(e):
        main = "C-pop"
        if e.get("language") == "Chinese": add_sub("Mandopop")
    if main == "Indie/Alternative":
        # a Rock label from any source keeps rock acts under Rock, with Alternative as a sub-genre
        if any(x[1] == "Rock" for x in evidence):
            main = "Rock"; add_sub("Alternative")
    if main == "Pop" and any(x[1] == "Indie/Alternative" for x in evidence) and source != "itunes":
        pass
    # collect sub-genres from all evidence mains that differ from the main
    for src, m, lab in evidence:
        if m != main and m not in subs:
            subs.append(m)
    subs = [s for s in subs if s != main][:4]
    return main, subs, source

def artist_key(e):
    return (e.get("artist") or "").strip().lower()

def build(cat):
    it = load(G + "/itunes_pick.json", {})
    dz = load(G + "/deezer_results.json", {})
    mb = load(G + "/mb_results.json", {})
    rows = []
    for e in cat:
        m, subs, src = decide(e, it.get(e["id"]), dz.get(e["id"]), mb.get(e["id"]))
        rows.append({"e": e, "main": m, "subs": subs, "src": src})
    # artist consensus for blanks
    by_artist = collections.defaultdict(list)
    for r in rows:
        if r["main"]: by_artist[artist_key(r["e"])].append(r["main"])
    for r in rows:
        if r["main"]: continue
        mains = by_artist.get(artist_key(r["e"]), [])
        if not mains: continue
        c = collections.Counter(mains)
        top, n = c.most_common(1)[0]
        if n / len(mains) >= 0.75:
            r["main"], r["src"] = top, "artist"
    return rows

def main(write=False, path=os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "music.json")):
    cat = json.load(open(path))
    rows = build(cat)
    stats = collections.Counter(r["main"] for r in rows)
    srcs = collections.Counter(r["src"] for r in rows)
    print("main:", stats.most_common())
    print("sources:", dict(srcs))
    print("blank:", sum(1 for r in rows if not r["main"]))
    if write:
        out = []
        for r in rows:
            n = copy.deepcopy(r["e"])
            n.pop("mainGenre", None); n.pop("genres", None)
            if r["main"]:
                n["mainGenre"] = r["main"]
                n["genres"] = r["subs"]
            elif r["subs"]:
                n["genres"] = r["subs"]
            out.append(n)
        txt = json.dumps(out, ensure_ascii=False, indent=2) + "\n"
        open(path, "w").write(txt)
    json.dump([{"id": r["e"]["id"], "title": r["e"]["title"], "artist": r["e"]["artist"], "main": r["main"], "subs": r["subs"], "src": r["src"], "genre": r["e"].get("genre")} for r in rows],
              open(G + "/genre_report.json", "w"), ensure_ascii=False, indent=1)

if __name__ == "__main__":
    main(write="--write" in sys.argv)
