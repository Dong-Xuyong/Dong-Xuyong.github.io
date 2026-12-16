
import json, re, glob, unicodedata, time, urllib.request, urllib.parse, os, hashlib

ROOT = os.environ.get("GENRE_WORK", os.path.join(os.path.dirname(os.path.abspath(__file__)), "genre-work"))
UA = "DongMusicEnrich/1.0 (personal music app; contact via github Dong-Xuyong)"

def load_catalog():
    return json.load(open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "music.json")))

def load_durations():
    dur = {}
    for f in glob.glob("/workspace/ytm/*.json"):
        j = json.load(open(f))
        for t in j.get("tracks", []):
            if t.get("videoId") and t.get("duration"):
                dur.setdefault(t["videoId"], t["duration"])
    return dur

def dur_seconds(s):
    if not s: return None
    parts = [int(p) for p in s.split(":") if p.isdigit()]
    if not parts: return None
    n = 0
    for p in parts: n = n * 60 + p
    return n

_last = {}
def polite_get(url, min_interval, cache_dir, timeout=20):
    """GET with on-disk cache of raw responses and a minimum interval between network calls."""
    os.makedirs(cache_dir, exist_ok=True)
    key = hashlib.sha1(url.encode()).hexdigest()
    path = os.path.join(cache_dir, key + ".json")
    if os.path.exists(path):
        rec = json.load(open(path))
        return rec["status"], rec["body"]
    host = urllib.parse.urlparse(url).netloc
    wait = min_interval - (time.time() - _last.get(host, 0))
    if wait > 0: time.sleep(wait)
    status, body = None, None
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                status = r.status
                body = r.read().decode("utf-8", "replace")
            break
        except urllib.error.HTTPError as e:
            status = e.code
            body = e.read().decode("utf-8", "replace") if e.fp else ""
            if e.code == 429 or e.code >= 500:
                time.sleep(10 * (attempt + 1)); continue
            break
        except Exception as e:
            status = -1; body = str(e)
            time.sleep(5 * (attempt + 1))
    _last[host] = time.time()
    if status in (200, 404):
        json.dump({"url": url, "status": status, "body": body, "fetched": time.strftime("%Y-%m-%dT%H:%M:%S")}, open(path, "w"), ensure_ascii=False)
    return status, body

HAN = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]")
KANA = re.compile(r"[\u3040-\u30ff]")
HANGUL = re.compile(r"[\uac00-\ud7af\u1100-\u11ff]")

try:
    import opencc
    _T2S = opencc.OpenCC("t2s")
except Exception:
    _T2S = None

def fold(s):
    if _T2S is not None and s:
        s = _T2S.convert(s)
    s = unicodedata.normalize("NFKC", s or "").lower()
    s = "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))
    return s

JUNK = re.compile(r"""\b(
 official\s*(music\s*)?(video|audio|lyric[s]?\s*video|visuali[sz]er|mv)? |
 lyric[s]?(\s*video)? | mv | m/v | audio | video | hd | hq | 4k | 8k |
 visuali[sz]er | remaster(ed)?(\s*\d{4})? | \d{4}\s*remaster(ed)? |
 video\s*oficial | v[ií]deo\s*oficial | clipe\s*oficial | legendado | letra[s]? |
 with\s*lyrics | color\s*coded | explicit | clean | full\s*(version|song) |
 music\s*video | live(\s*at.*|\s*from.*|\s*in.*|\s*performance)? |
 bgm | topic | prod\.?.* | clip\s*officiel
)\b""", re.I | re.X)

BRACKET = re.compile(r"[\(\[\{【〔（]([^\)\]\}】〕）]*)[\)\]\}】〕）]")

def strip_junk_brackets(t):
    def rep(m):
        inner = m.group(1).strip()
        if not inner: return " "
        if JUNK.search(inner): return " "
        if re.match(r"^(ft\.?|feat\.?|featuring|com|with)\b", inner, re.I): return " "
        return m.group(0)
    return BRACKET.sub(rep, t)

def clean_title(title, artist=""):
    t = unicodedata.normalize("NFKC", title or "")
    t = strip_junk_brackets(t)
    # trailing "ft. X" / "feat. X" / "featuring X"
    t = re.sub(r"\s*[\(\[]?\b(ft\.?|feat\.?|featuring)\s+.*?(?=\s[-–—|]\s|$)", " ", t, flags=re.I)
    # trailing junk words after a separator or at the end
    t = re.sub(r"\s*[\|\-–—/]?\s*(official\s*(music\s*)?(video|audio)|lyric[s]?\s*video|v[ií]deo\s*oficial|video\s*oficial|official)\s*$", "", t, flags=re.I)
    t = re.sub(r"\s+(mv|m/v)\s*$", "", t, flags=re.I)
    t = re.sub(r"\s*\|?\s*choreography\s*by\s*:?.*$", "", t, flags=re.I)
    t = re.sub(r"\s*\bon\s*screen\s*lyrics\b", " ", t, flags=re.I)
    t = re.sub(r"\s*\|\s*(video\s*lyric|lyric\s*video)\s*\|?", " ", t, flags=re.I)
    # "Artist - Title" when the left part is the artist
    if artist and " - " in t:
        left, right = t.split(" - ", 1)
        if sim(left, artist) >= 0.8 and right.strip():
            t = right
    # quoted title: Dealema "Nada dura para sempre"
    m = re.match(r'^\s*(.+?)\s*["“]([^"”]+)["”]\s*(.*)$', t.replace("''", '"'))
    rest = (m.group(3) if m else "").strip(" -–—|.")
    if m and ((artist and sim(m.group(1), artist) >= 0.7) or not rest or JUNK.search(rest)):
        t = m.group(2)
    t = re.sub(r"\s+", " ", t).strip(" -–—|\"'")
    return t or (title or "")

def norm(s):
    s = fold(s)
    s = BRACKET.sub(" ", s)
    s = re.sub(r"\b(ft|feat|featuring)\b.*$", " ", s)
    s = re.sub(r"[^\w\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()

def sim(a, b):
    import difflib
    a, b = norm(a), norm(b)
    if not a or not b: return 0.0
    if a == b: return 1.0
    return difflib.SequenceMatcher(None, a, b).ratio()

def title_sim(a, b):
    s = sim(a, b)
    na, nb = norm(a), norm(b)
    if na and nb and (na == nb):
        return 1.0
    # containment: one is the other plus a short suffix
    if na and nb and (na in nb or nb in na) and min(len(na), len(nb)) / max(len(na), len(nb)) >= 0.6:
        s = max(s, 0.88)
    return s

def artist_parts(a):
    a = unicodedata.normalize("NFKC", a or "")
    parts = re.split(r"\s*(?:,|&|\bx\b|\bX\b|/|\bfeat\.?\b|\bft\.?\b|\be\b)\s*", a)
    return [p.strip() for p in parts if p.strip()]

def artist_sim(entry_artist, cand_artist):
    best = sim(entry_artist, cand_artist)
    # "Ronghao Li" vs "Li Ronghao": same name tokens in another order
    ta = sorted(norm(entry_artist).split()); tc = sorted(norm(cand_artist).split())
    if len(ta) > 1 and ta == tc:
        best = 1.0
    for p in artist_parts(entry_artist):
        best = max(best, sim(p, cand_artist))
        for q in artist_parts(cand_artist):
            best = max(best, sim(p, q))
    na, nc = norm(entry_artist), norm(cand_artist)
    if na and nc and (nc in na or na in nc) and min(len(na), len(nc)) >= 3:
        best = max(best, 0.9)
    return best
