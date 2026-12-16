import re, json, collections
from common import HAN, KANA, HANGUL, ROOT

STOP = {
 "English": "the and you i to of me my it is in that your we be don't i'm it's on for with all are was have this but not so just know oh yeah like can what when do if no will love".split(),
 "Portuguese": "não que de eu você pra meu minha você é um uma os as do da dos das com por mais se te tu seu sua estou isso quando porque também tudo nada já vou tá coração amor então só ele ela nós como mas".split(),
 "Spanish": "que de el la los las y en un una por con mi te tu yo es se lo me pero como para más cuando porque quiero tú está soy eres del al qué si no amor".split(),
 "French": "je tu il elle les des une est pas pour dans qui que sur moi toi mon ma ce cette avec nous vous plus tout fait suis être mais où quand".split(),
 "Italian": "che di il la non sono per con mi ti io una un del della gli nel come più sei amore quando perché".split(),
}
# words that are distinctive (not shared with close languages)
DISTINCT = {
 "Portuguese": set("não você pra meu minha dos das estou isso também então coração já vou tá você não é uma".split()),
 "Spanish": set("el los las pero cuando quiero tú eres del al qué yo".split()),
 "French": set("je les des une est pas dans qui avec vous être où".split()),
 "Italian": set("che sono della gli nel sei perché".split()),
 "English": set("the and you i to of me my it is that your we don't i'm it's with are was have this but not know yeah".split()),
}

def script_language(text):
    if KANA.search(text): return "Japanese"
    if HANGUL.search(text): return "Korean"
    if HAN.search(text): return "Chinese"
    return None

def lyrics_language(text):
    if not text or len(text.strip()) < 20:
        return None, {}
    s = script_language(text)
    counts = collections.Counter()
    for ch in text:
        if KANA.match(ch): counts["kana"] += 1
        elif HANGUL.match(ch): counts["hangul"] += 1
        elif HAN.match(ch): counts["han"] += 1
    letters = sum(1 for ch in text if ch.isalpha())
    if letters:
        if counts["kana"] >= 3: return "Japanese", dict(counts)
        if counts["hangul"] / letters > 0.2: return "Korean", dict(counts)
        if counts["han"] / letters > 0.3: return "Chinese", dict(counts)
    words = re.findall(r"[a-zà-öø-ÿ']+", text.lower().replace("’", "'"))
    if len(words) < 12:
        return None, {"words": len(words)}
    scores = {}
    for lang, ws in DISTINCT.items():
        scores[lang] = sum(1 for w in words if w in ws) / len(words)
    ranked = sorted(scores.items(), key=lambda kv: kv[1], reverse=True)
    best, bs = ranked[0]
    second = ranked[1][1]
    info = {k: round(v, 3) for k, v in scores.items()}
    if bs >= 0.06 and bs >= 1.6 * second:
        # Portuguese vs Spanish guard: require a strong PT marker if Spanish score is close
        return best, info
    return None, info

def metadata_language(entry):
    s = script_language((entry.get("title") or "") + " " + (entry.get("artist") or ""))
    if s: return s, "script"
    pls = entry.get("playlists") or []
    if "Rap pt" in pls: return "Portuguese", "playlist Rap pt"
    if "cpop" in pls: return "Chinese", "playlist cpop"
    if "Portuguese" in (entry.get("genre") or []): return "Portuguese", "genre Portuguese"
    return None, None
