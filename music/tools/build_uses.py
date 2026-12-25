"""Assign multi-label `use` tags to every catalog entry in music/data/music.json.

Canonical USE values (matching USES in music/app.js):
  driving, gym, focus, rest, workout, karaoke, party

Run without flags for a dry-run summary and sample audit.
Run with `--write` to update `music/data/music.json`.
"""
import collections
import copy
import json
import os
import re
import sys

USE_ORDER = ["driving", "gym", "focus", "rest", "workout", "karaoke", "party"]
CJK_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]")

# Exact overrides for the 5 curated seed entries and notable outlier tracks
# whose YouTube title/metadata would otherwise misclassify them.
EXACT_OVERRIDES = {
    # 5 curated seed entries (preserve core seed semantics + enrich multi-label)
    "midnight-city": ["driving", "gym", "workout", "party"],
    "strobe": ["driving", "gym", "workout", "party"],
    "intro": ["driving", "focus", "rest"],
    "opus": ["driving", "gym", "workout", "party"],
    "awake": ["driving", "focus", "rest"],
    # Non-music YouTube vlog/quiz video
    "yt-SqmF0-cWJ3I": [],
    # Notable tracks with misleading or missing genre/playlist metadata
    "yt-foE1mO2yM04": ["driving", "workout", "karaoke", "party"],  # I Took A Pill In Ibiza (Seeb Remix)
    "yt-N4kFTOJcFLU": ["focus", "rest"],  # Parabéns Pra Você beginner piano tutorial
    "yt-BxDiQhNO780": ["driving", "gym", "focus", "workout"],  # Heavy metal hard rock instrumental compilation
    "yt-hO43HEqaByI": ["driving", "gym", "focus", "workout"],  # BEST METAL INSTRUMENTAL compilation
    "yt-D8mUwUUk9VE": ["driving", "gym", "workout", "party"],  # Alan Walker Remix Mashup
    "yt-UGh8CZsCw98": ["driving", "focus", "rest"],  # rafi:ki instrumental hiphop mixtape
    "yt-yY7iGa4t9-I": ["driving", "gym", "focus", "workout"],  # SAMURAI Japanese Trap & Bass Type Beat
    "yt-wTpnau33spM": ["focus", "rest"],  # 花日 — CMJ (instrumental)
    "yt-xujiZrC7hE0": ["focus", "rest", "karaoke"],  # Make It Rain — Foy Vance
    "yt-4ahHWROn8M0": ["focus", "rest", "karaoke"],  # Johnny Cash - Hurt
    "yt--2U0Ivkn2Ds": ["rest", "karaoke"],  # Say Something — A Great Big World, Christina Aguilera
    "yt-0I647GU3Jsc": ["driving", "gym", "workout", "karaoke"],  # Natural — Imagine Dragons
    "yt-Zi_XLOBDo_Y": ["driving", "workout", "karaoke", "party"],  # Billie Jean — Michael Jackson
    "yt-Kr4EQDVETuA": ["driving", "workout", "karaoke", "party"],  # Billie Jean — Michael Jackson
    "yt-gTwn_LoH7ig": ["driving", "rest", "karaoke"],  # Careless Whisper — George Michael
    "yt-Sv6dMFF_yts": ["driving", "workout", "karaoke", "party"],  # We Are Young — Fun.
    "yt-hMAVLXk9QWA": ["driving", "gym", "workout", "karaoke"],  # This Is War — Thirty Seconds To Mars
    "yt-RUjSu2nNv-A": ["driving", "focus", "rest", "karaoke"],  # Free Loop — Daniel Powter
    "yt-Bjm920Fyo34": ["rest", "karaoke"],  # 눈, 코, 입 (Eyes, Nose, Lips) — TAEYANG
    "yt-Gnu1hiuNq8Q": ["driving", "focus", "rest"],  # 关于小熊 — 蛋堡 (jazz-hop)
    "yt-Mk7-GRWq7wA": ["rest", "karaoke"],  # John Legend - All Of Me
    "yt-wxMZkhWum64": ["driving", "gym", "workout", "party"],  # Fetty Wap - 679
    "yt--59jGD4WrmE": ["driving", "gym", "workout"],  # Sucker for Pain
    "yt-qpgTC9MDx1o": ["driving", "workout", "karaoke", "party"],  # Animals — Maroon 5 / Kara's Flowers
    "yt-5Wiio4KoGe8": ["driving", "workout", "karaoke", "party"],  # What Lovers Do ft. SZA
    "yt-Ms1uqdX6wXY": ["driving", "gym", "workout"],  # Start Over — FLAME feat. NF
    "yt-gAg3uMlNyHA": ["driving", "workout"],  # Macklemore x Ryan Lewis - WINGS
    "yt-r63VBOagGAo": ["driving", "workout", "party"],  # Shawn Mendes x Portugal World Cup Song
    "yt-bvAlQlnxpMs": ["driving", "workout", "karaoke", "party"],  # Agir - Tempo É Dinheiro
    "yt-lHT_F3h6_BY": ["driving", "rest", "karaoke"],  # 屋顶 — 周杰伦, 温岚, 吴宗宪
    "yt-1hVkS2ldRhw": ["rest", "karaoke"],  # 我怀念的 — 孙燕姿
    "yt-DKDlPiQRHvY": ["rest", "karaoke"],  # 洋葱 — 杨宗纬
    "yt-lR17BV2_7PQ": ["driving", "rest", "karaoke"],  # 身骑白马 — 徐佳莹
    "yt-zCDVgOp6qjI": ["driving", "rest", "karaoke"],  # 说散就散 — JC 陈咏桐
    "yt-IscPlLsh6iU": ["driving", "focus", "rest", "karaoke"],  # 特别的人 — 方大同
    "yt-V_7Uwxd_q2s": ["driving", "focus", "rest", "karaoke"],  # 特别的人 — Chanlex
    "yt-59hYO0lmk2s": ["driving", "focus", "rest", "karaoke"],  # 我记得 — 赵雷
    "yt-esYjbyBm8zw": ["driving", "gym", "workout", "karaoke"],  # 无名之辈 — 陈雪燃
    "yt-2fQ5es-qLaY": ["driving", "gym", "workout", "karaoke"],  # 烂泥 — 草东没有派对
    "yt-gEDy3YjhgyM": ["driving", "rest", "karaoke"],  # 打上花火 — Daoko, 米津玄師
    "yt-T0motoUoUnw": ["driving", "focus", "karaoke"],  # 心如止水 — Ice Paper
    "yt-PaGl_u9MfnA": ["driving", "gym", "workout"],  # AFK — 法老, Buzzy, 泠风
    "yt-TLftpcp8_EM": ["driving", "gym", "workout"],  # 圣诞劫 — Chinese hip-hop cypher
    "yt-64ftjAZESAM": ["driving", "focus", "karaoke"],  # 巴音布鲁克没有海 — 沙一汀EL
    "yt-Mkwj40oIubY": ["driving", "workout", "party"],  # Ai Se Ele Cai — Zédicó
    "yt-EjOJ_VUduSM": ["driving", "gym", "workout"],  # Baby G & BK.G - Minha Life
    "yt-qlF0g1ZyTbE": ["driving", "gym", "workout"],  # Baralho — Salazarious
    "yt-l_zlJnWllEc": ["driving", "gym", "workout"],  # Deau - Avisa
    "yt-IFbAI1m1J8Q": ["driving", "gym", "workout"],  # Sérgio Pidá ft F-Unit
    "yt-NoQQg8wA9BY": ["driving", "gym", "workout"],  # Homicide — Logic, Eminem
    "yt-RgKAFK5djSk": ["driving", "rest", "karaoke"],  # See You Again — Wiz Khalifa
    "yt-xl8thVrlvjI": ["driving", "rest", "karaoke"],  # See You Again — Wiz Khalifa
    "yt-JApegyYlvyY": ["driving", "focus", "rest", "karaoke"],  # death bed — Powfu
    "yt-7F37r50VUTQ": ["driving", "rest", "karaoke"],  # I Don't Wanna Live Forever
    "yt-iVM78rY92PU": ["driving", "gym", "workout", "karaoke"],  # 黑暗骑士 — 林俊杰, 五月天
}

INSTRUMENTAL_TITLE_RE = re.compile(
    r"(piano music|relaxing music|sleep music|studying|concentration|meditation|"
    r"lofi|lo-fi|\bbgm\b|纯音乐|鋼琴音樂|钢琴音乐|癒し|作業用|勉強用|"
    r"\binstrumental\b|guzheng|bamboo flute|soft rain|birds singing|"
    r"stress relief|healing music|cozy coffee shop|nocturne|comptine|"
    r"river flows in you|best ost covers|naruto\s*vibes|n a r u t o v i b e s)",
    re.I,
)

SLEEP_STUDY_ONLY_RE = re.compile(
    r"(sleep music|stress relief|healing music|meditation|studying|concentration|"
    r"soft rain|birds singing|\d\s*hour|60 min|作業用|勉強用|冥想|深睡|纯音乐|zen\b)",
    re.I,
)

INSTRUMENTAL_ARTISTS = {
    "the soul of wind", "relaxing music pro", "soothing relaxation",
    "rousseau", "yiruma", "the piano guys", "lost in lofi",
    "mr_momo music", "the bootleg boy", "monoman", "cafe music bgm channel",
    "relax cafe music", "relaxing jazz piano", "deepspot lofi", "lo-fi senpai",
    "helynt, gamechops", "antonius b", "animevibe", "s. cloud", "piano rock",
    "tiny lotus", "relax sound", "wuwu秀", "blues lounge", "cmj", "tycho",
    "321 relaxing - meditation relax clips", "♫hq classical music♫",
    "古典音乐 - musica china", "中国乐器 - traditional chinese music",
}

DJ_REMIX_RE = re.compile(r"(dj阿智|dj版|dj\s*remix|动感版|remix\s*mashup)", re.I)

# High-energy rock / metal / workout / hype artists
HYPE_ROCK_ARTISTS = {
    "linkin park", "green day", "guns n' roses", "metallica", "system of a down",
    "imagine dragons", "muse", "one ok rock", "bon jovi", "ac/dc", "survivor",
    "the offspring", "nirvana", "foo fighters", "red hot chili peppers", "queen",
    "marilyn manson", "disturbed", "skillet", "three days grace", "falling in reverse",
    "papa roach", "my chemical romance", "fall out boy", "panic! at the disco",
    "paramore", "avenged sevenfold", "slipknot", "rammstein", "rage against the machine",
    "blink-182", "joan jett & the blackhearts", "the white stripes", "thirty seconds to mars",
    "草东没有派对", "新裤子", "痛仰", "痛仰乐队", "二手玫瑰", "钢心", "刺猬", "五条人",
    "逃跑计划", "逃跑計劃", "五月天", "梁博", "beyond", "黑豹乐队", "唐朝",
    "谢天笑", "扭曲机器", "重塑雕像的权利", "回春丹", "九连真人", "霓虹花园",
    "闪星", "鸟撞 birdstriking", "夏日入侵企画", "布衣乐队", "xutos & pontapés",
}

HYPE_RAP_ARTISTS = {
    "eminem", "neffex", "nf", "kanye west", "jay-z", "2pac", "dr. dre", "50 cent",
    "logic", "future", "travis scott", "kendrick lamar", "pop smoke", "lil baby",
    "macklemore", "macklemore, ryan lewis", "coolio", "dmx", "meek mill", "drake",
    "tech n9ne", "g-eazy", "fetty wap", "gawne", "post malone",
    "piruka", "dillaz", "valete", "sam the kid", "dealema", "wet bed gang", "profjam",
    "plutonio", "bispo", "sp de ville", "fínix mg", "holly hood", "papillon",
    "法老", "杨和苏keyng", "马思唯", "higher brothers", "knowknow", "psy.p",
    "round_2", "wiz_h张子豪", "key.l刘聪", "gali", "艾志恒asen", "艾热",
    "派克特", "高天佐", "capper", "那吾克热", "丹镇北京", "早安", "buzzy",
    "盛宇d-shine", "功夫胖", "jony j", "tt", "pg one", "gai周延",
    "王以太", "谢帝", "布瑞吉bridge", "雾都l4wudu", "小精灵", "姜云升",
    "沙一汀el", "弹壳", "贝贝", "红花会", "digighetto", "活死人",
}

# Chill / jazz-hop / nostalgic rap artists (not heavy lifting gym)
CHILL_RAP_ARTISTS = {
    "蛋堡", "海洋bo", "ice paper", "lu1", "国蛋", "sunkis 宋秉勤",
}

# Soft / ballad / acoustic / folk / soothing vocalists
CHILL_BALLAD_ARTISTS = {
    "billie eilish", "coldplay", "ed sheeran", "james arthur", "passenger",
    "dean lewis", "lewis capaldi", "sam smith", "adele", "john legend",
    "tom odell", "christina perri", "lord huron", "hozier", "johnny cash",
    "anson seabra", "foy vance", "ryan mack", "khalid", "frank ocean",
    "daniel caesar", "sza", "giveon", "lauv", "jeremy zucker", "alec benjamin",
    "calum scott", "kodaline", "snow patrol", "the fray", "birdy", "lana del rey",
    "a great big world", "daniel powter", "george ezra", "myles smith", "taeyang",
    "antónio zambujo", "miguel araújo", "mariza", "carolina deslandes",
    "tiago bettencourt", "salvador sobral", "bárbara tinoco", "rui veloso",
    "joão pedro pais",
    "毛不易", "薛之谦", "林宥嘉", "陈奕迅", "陳奕迅", "林俊杰", "林俊傑", "jj lin",
    "周杰伦", "周杰倫", "李荣浩", "ronghao li", "隔壁老樊", "颜人中", "郑润泽",
    "孙燕姿", "徐佳莹", "徐佳瑩", "蔡健雅", "任然", "于文文", "梁静茹", "张惠妹",
    "莫文蔚", "王菲", "田馥甄", "郁可唯", "刘若英", "光良", "张信哲", "周兴哲", "eric chou",
    "李宗盛", "赵雷", "宋冬野", "陈粒", "房东的猫", "好妹妹", "丢火车", "告五人",
    "苏打绿", "蘇打綠", "方大同", "陶喆", "许嵩", "汪苏泷", "胡夏", "xia hu",
    "卢广仲", "盧廣仲", "队长", "沈以诚", "葛东琪", "邵帅", "王贰浪", "阿冗",
    "棉子", "张芸京", "柳爽", "陈鸿宇", "马頔", "谢春花", "焦迈奇", "郭顶",
    "杨宗纬", "张杰", "华晨宇", "邓紫棋", "g.e.m.邓紫棋", "蔡依林", "萧亚轩",
    "王力宏", "leehom wang", "张震岳", "张智成", "曲婉婷", "wanting",
    "棱镜乐队", "朴树", "许巍", "郑钧", "老狼", "万能青年旅店", "夏小虎",
    "王赫野", "井胧", "范逸臣", "胡彦斌", "任贤齐", "任賢齊", "harlem yu",
    "冯沁苑(买辣椒也用券)", "李千娜", "周深", "单依纯", "周传雄", "杨丞琳",
    "陈绮贞", "韦礼安", "张碧晨", "韩红", "家家", "黄丽玲", "阿肆", "鹿晗", "jam",
}

# Iconic karaoke vocalists / bands (English, Chinese, Portuguese, International)
KARAOKE_ICONS = (
    CHILL_BALLAD_ARTISTS
    | {
        "queen", "linkin park", "green day", "guns n' roses", "bon jovi",
        "imagine dragons", "onerepublic", "the script", "maroon 5", "bruno mars",
        "justin bieber", "shawn mendes", "charlie puth", "justin timberlake",
        "taylor swift", "lady gaga", "rihanna", "katy perry", "miley cyrus",
        "p!nk", "elton john", "alicia keys", "the weeknd", "michael jackson",
        "george michael", "whitney houston", "celine dion", "dua lipa",
        "selena gomez", "zara larsson", "carly rae jepsen", "meghan trainor",
        "one direction", "niall horan", "fun.", "twenty one pilots", "train",
        "aerosmith", "survivor", "hoobastank", "3 doors down", "kings of leon",
        "xutos & pontapés", "d.a.m.a", "d'zrt", "agir", "diogo piçarra",
        "calema", "bárbara bandeira", "luis fonsi", "enrique iglesias",
        "gusttavo lima", "michel teló", "bts", "rosé", "fifty fifty",
        "五月天", "逃跑计划", "逃跑計劃", "梁博", "beyond", "新裤子",
        "草东没有派对", "f.i.r.", "s.h.e", "by2", "高尔宣", "高爾宣 osn",
        "daoko", "米津玄師",
    }
)

# Upbeat party / dance / club artists
PARTY_DANCE_ARTISTS = {
    "avicii", "calvin harris", "the chainsmokers", "kygo", "galantis", "alan walker",
    "major lazer", "lost frequencies", "jonas blue", "clean bandit", "jack ü",
    "skrillex", "robin schulz", "omi", "karetus", "campira", "david guetta",
    "martin garrix", "tiësto", "marshmello", "zedd", "alesso", "dj snake",
    "afrojack", "hardwell", "swedish house mafia", "daft punk", "disclosure",
    "bruno mars", "justin timberlake", "maroon 5", "the weeknd", "dua lipa",
    "rihanna", "katy perry", "lady gaga", "taylor swift", "justin bieber",
    "jason derulo", "pharrell williams", "carly rae jepsen", "zara larsson",
    "fifth harmony", "black eyed peas", "the black eyed peas", "pitbull",
    "flo rida", "lmfao", "earth, wind & fire", "bts", "rosé", "blackpink",
    "michael jackson", "meghan trainor", "topic", "american authors",
    "luis fonsi", "daddy yankee", "maluma", "j. balvin", "ozuna", "nicky jam",
    "enrique iglesias", "bad bunny", "shakira", "anitta", "pedro capó", "farruko",
    "gusttavo lima", "michel teló", "nego do borel", "dennis", "mc kevinho",
    "psirico", "blaya", "deejay telio", "badoxa", "nelson freitas", "rema",
    "d'zrt", "d.a.m.a", "agir", "diogo piçarra", "calema",
    "dj阿智", "永彬ryan.b", "新裤子", "蔡依林", "higher brothers", "马思唯",
}

# Slow / emotional / ballad title hints
SLOW_BALLAD_TITLE_RE = re.compile(
    r"(ballad|acoustic|unplugged|softer version|piano version|goodbye|\bhurt\b|"
    r"all of me|thousand years|the scientist|\byellow\b|one more light|nothing else matters|"
    r"sound of silence|when the party's over|what was i made for|no time to die|"
    r"everything i wanted|let her go|say you won't let go|another love|\bshallow\b|"
    r"make it rain|six feet under|night we met|here without you|don't cry|"
    r"november rain|21 guns|say something|careless whisper|love yourself|"
    r"how would you feel|this town|like i'm gonna lose you|one call away|"
    r"we don't talk anymore|i hate u, i love u|be alright|free loop|keep your head up|"
    r"peter pan was right|die with a smile|always remember us this way|"
    r"成全|安静|安靜|晴天|说好不哭|說好不哭|体面|體面|遗憾|遺憾|说谎|說謊|"
    r"我怀念的|洋葱|屋顶|小情歌|失落沙洲|飞鸟和蝉|刻在我心底的名字|年少有为|"
    r"像风一样|呓语|在你的身边|像我这样的人|像鱼|于是|予你|特别的人|我记得|"
    r"唯一|慢冷|天若有情|倒数|一千年以后|你不知道的事|你，好不好|哪里都是你|"
    r"把回忆拼好给你|知足|丢了你|放生|如愿|多想在平庸的生活|起风了|写给黄淮|"
    r"你是人间四月天|悬溺|熄灭|逝年|晚安|孤独|思念|离别|letting go)",
    re.I,
)

# Upbeat / hype / dance title hints
UPBEAT_TITLE_RE = re.compile(
    r"(party|dance|dancing|club|remix|\bdj\b|uptown|funk|happy|feeling|nights|"
    r"blinding lights|can't hold us|stronger|believer|hall of fame|till i collapse|"
    r"fight back|eye of the tiger|don't stop me now|best day of my life|dynamite|"
    r"shape of you|despacito|bailando|calm down|old town road|gotta feeling|"
    r"call me maybe|good time|work from home|lush life|want to want me|september|"
    r"thunder|enemy|unstoppable|numb|faint|chop suey|uprising|holiday|new divide|"
    r"viva la vida|counting stars|hymn for the weekend|wake me up|waiting for love|"
    r"runaway|closer|faded|rockabye|this is what you came for|cheerleader|firestone|"
    r"animals|what lovers do|strip that down|slow hands|attention|\bapt\.|galway girl|"
    r"blank space|all about that bass|billie jean|my universe|that's what i like|"
    r"lean on|i'm good|we are young|natural|heavy is the crown|highway to hell|"
    r"seven nation army|i love rock|all the small things|toosie slide|one dance|"
    r"你要跳舞吗|想去海边|曹操|入阵曲|放個大招|春风十里报新年|无名之辈|健将|"
    r"kill the game|freestyle|不潮不用花钱)",
    re.I,
)

GYM_ANTHEM_TITLE_RE = re.compile(
    r"(hall of fame|believer|stronger|till i collapse|fight back|eye of the tiger|"
    r"can't hold us|blinding lights|enemy|thunder|unstoppable|numb|faint|chop suey|"
    r"uprising|new divide|natural|heavy is the crown|highway to hell|seven nation army|"
    r"this is war|sucker for pain|killshot|not afraid|无名之辈|曹操|入阵曲|健将|kill the game)",
    re.I,
)

PARTY_ANTHEM_TITLE_RE = re.compile(
    r"(party|dance|dancing|uptown|funk|happy|feeling|gotta feeling|call me maybe|"
    r"good time|shape of you|despacito|bailando|september|dynamite|\bapt\.|"
    r"don't stop me now|best day of my life|work from home|lush life|want to want me|"
    r"old town road|calm down|blinding lights|can't feel my face|billie jean|"
    r"all about that bass|blank space|my universe|that's what i like|lean on|"
    r"i'm good|take you dancing|one dance|你要跳舞吗|放個大招|春风十里报新年|不潮不用花钱)",
    re.I,
)


def artist_matches(artist_low, artist_set):
    if artist_low in artist_set:
        return True
    for part in re.split(r"\s*(?:,|&|/|feat\.?|ft\.?|x|×|、)\s*", artist_low):
        p = part.strip()
        if p and p in artist_set:
            return True
    return False


def classify_entry(entry):
    eid = entry.get("id", "")
    if eid in EXACT_OVERRIDES:
        return EXACT_OVERRIDES[eid][:]

    title = entry.get("title") or ""
    artist = entry.get("artist") or ""
    title_low = title.lower()
    artist_low = artist.lower()
    mg = entry.get("mainGenre") or ""
    sub_genres = {g.lower() for g in (entry.get("genres") or []) + (entry.get("genre") or []) if g}
    moods = set(m for m in (entry.get("moods") or []) if m != "Liked")
    playlists = set(entry.get("playlists") or [])
    src = entry.get("source") if isinstance(entry.get("source"), dict) else {}
    src_playlists = set(src.get("playlists") or [])
    lang = entry.get("language") or ""
    has_lrc = bool(entry.get("lrclibId"))
    energy = entry.get("energy") or ""
    is_cjk = bool(CJK_RE.search(title + artist)) or lang == "Chinese"

    # 1. Children's Music / Nursery rhymes — keep out of adult USE playlists.
    if mg == "Children's Music":
        return []

    # 2. Pure Instrumental / Study / Sleep / Lo-fi / Classical / Jazz BGM.
    is_yt_moonlight = "Moonlight" in playlists
    is_calm_piano = "Calm Piano & Acoustic 🎹" in playlists or "Piano" in playlists
    is_rock_inst = "Rock instromental" in playlists
    is_inst_genre = mg in ("Classical", "Jazz") or (mg == "Easy Listening" and not has_lrc)
    is_inst_sub = bool(sub_genres & {
        "instrumental", "lo-fi", "new age", "piano",
        "classical crossover", "chinese traditional",
    }) or (mg in ("", "Easy Listening", "World", "Electronic/Dance") and bool(sub_genres & {"ambient", "post-rock"}))
    is_inst_artist = artist_matches(artist_low, INSTRUMENTAL_ARTISTS)
    is_inst_title = bool(INSTRUMENTAL_TITLE_RE.search(title))

    if is_yt_moonlight or is_calm_piano or is_rock_inst or is_inst_genre or is_inst_sub or is_inst_artist or is_inst_title:
        # Acoustic vocal song in Calm Piano & Acoustic (e.g. Tiago Bettencourt)
        if is_calm_piano and has_lrc and "acoustic" in title_low and not is_inst_artist and not is_inst_genre:
            return ["driving", "focus", "rest", "karaoke"]
        uses = {"focus", "rest"}
        is_sleep_study = bool(SLEEP_STUDY_ONLY_RE.search(title))
        if not is_sleep_study and (
            "lo-fi" in sub_genres
            or "lofi" in title_low
            or mg == "Jazz"
            or "piano guys" in artist_low
            or "rousseau" in artist_low
            or "yiruma" in artist_low
            or "blues" in title_low
            or "animevibe" in artist_low
        ):
            uses.add("driving")
        return [u for u in USE_ORDER if u in uses]

    # 3. DJ Club Remixes / Mashups (e.g. DJ阿智 from NetEase 月光)
    if DJ_REMIX_RE.search(title) or "dj阿智" in artist_low or artist_low.startswith("dj "):
        uses = {"driving", "workout", "party"}
        if any(k in title_low for k in ("动感", "说唱", "rap", "bass", "mashup", "vol.")):
            uses.add("gym")
        return [u for u in USE_ORDER if u in uses]

    # 4. General vocal & band tracks.
    uses = set()

    # Playlist / mood anchors
    is_workout_anchor = ("Workout" in playlists) or ("Workout" in moods) or ("健身" in src_playlists)
    is_energetic_anchor = ("Lightning" in playlists) or ("Energetic" in moods) or ("闪电" in src_playlists)
    is_party_anchor = ("Hometown party" in playlists) or ("Deep party" in playlists) or ("Party" in moods)
    is_karaoke_anchor = "Karaoke" in playlists
    is_chill_anchor = ("Chill" in playlists) or ("Hometown chill" in playlists) or ("Chill" in moods) or ("放松" in src_playlists)
    is_happy_anchor = ("Happy" in playlists) or ("Happy" in moods) or ("快乐" in src_playlists)
    is_sad_anchor = ("Sadness" in playlists) or ("Sad" in moods) or ("悲伤" in src_playlists)
    is_romance_anchor = ("Romance" in playlists) or ("Romance" in moods) or ("浪漫" in src_playlists)
    is_nostalgic_anchor = ("Nostalgic" in playlists) or ("Nostalgic" in moods) or ("思念" in src_playlists)
    is_chilly_anchor = ("Chilly" in moods) or ("寒意" in src_playlists)
    is_ne_moonlight = "月光" in src_playlists

    # Primary genre signals (avoid letting weak MusicBrainz sub-genre "rock" hijack Pop ballads!)
    is_hard_rock = bool(sub_genres & {"hard rock", "metal", "punk"})
    is_rock_main = (
        mg == "Rock"
        or ("Rock" in playlists)
        or ("Rock" in moods)
        or is_hard_rock
        or bool(sub_genres & {"classic rock", "alternative rock", "indie rock"})
    )
    is_rap_main = (
        mg == "Hip-Hop/Rap"
        or ("Rap" in playlists)
        or ("Rap pt" in playlists)
        or ("Rap" in moods)
        or bool(sub_genres & {"chinese hip-hop", "trap", "hip-hop/rap", "rap"})
    )
    is_edm_main = (
        mg == "Electronic/Dance"
        or bool(sub_genres & {"dance", "electro", "house", "progressive house", "afro house", "electronic/dance", "synth-pop", "edm"})
    )
    is_latin_brazil_afro = (
        mg in ("Latin", "Brazilian", "African")
        or bool(sub_genres & {"urbano latino", "pop latino", "reggaeton", "sertanejo", "baile funk", "afrobeats", "afro-pop", "worldbeat"})
    )
    is_cpop = (
        mg == "C-pop"
        or ("cpop" in playlists)
        or (is_cjk and mg in ("", "Pop") and not is_rock_main and not is_rap_main and not is_edm_main)
    )
    is_pop = mg == "Pop"
    is_indie = mg == "Indie/Alternative"
    is_rnb = mg == "R&B/Soul"
    is_acoustic_folk = mg in ("Singer/Songwriter", "Folk", "Fado", "Country") or ("Hometown chill" in playlists)
    is_kpop_jpop = mg in ("K-pop", "J-pop") or lang in ("Japanese", "Korean")

    is_hype_rock = artist_matches(artist_low, HYPE_ROCK_ARTISTS)
    is_hype_rap = artist_matches(artist_low, HYPE_RAP_ARTISTS)
    is_chill_rap = artist_matches(artist_low, CHILL_RAP_ARTISTS)
    is_chill_ballad_artist = artist_matches(artist_low, CHILL_BALLAD_ARTISTS)
    is_karaoke_icon = artist_matches(artist_low, KARAOKE_ICONS)
    is_party_artist = artist_matches(artist_low, PARTY_DANCE_ARTISTS)
    is_slow_title = bool(SLOW_BALLAD_TITLE_RE.search(title))
    is_upbeat_title = bool(UPBEAT_TITLE_RE.search(title))
    is_gym_anthem = bool(GYM_ANTHEM_TITLE_RE.search(title))
    is_party_anthem = bool(PARTY_ANTHEM_TITLE_RE.search(title))

    # Coarse vibe classification: slow/mellow ballad vs upbeat/rhythmic
    is_slow_ballad = (
        is_slow_title
        or (is_sad_anchor and not is_workout_anchor and not is_energetic_anchor and not is_party_anchor and not is_upbeat_title and not is_hard_rock)
        or (is_chilly_anchor and not is_workout_anchor and not is_energetic_anchor)
        or (is_romance_anchor and not is_happy_anchor and not is_party_anchor and not is_energetic_anchor and not is_workout_anchor and not is_edm_main and not is_latin_brazil_afro and not is_upbeat_title)
        or (is_acoustic_folk and not is_upbeat_title and not is_party_anchor and not is_workout_anchor and not is_energetic_anchor)
        or (is_chill_ballad_artist and is_chill_anchor and not is_happy_anchor and not is_upbeat_title and not is_edm_main and not is_party_anchor and not is_energetic_anchor and not is_workout_anchor)
    )

    # Sweet / mellow happy-chill-romance Mandopop (like 悬溺, 写给黄淮, 你是人间四月天, 有点甜)
    is_sweet_mellow = (
        (is_romance_anchor or is_nostalgic_anchor)
        and is_chill_anchor
        and (is_cpop or is_chill_ballad_artist or is_acoustic_folk)
        and not is_party_anchor
        and not is_energetic_anchor
        and not is_workout_anchor
        and not is_edm_main
        and not is_party_anthem
    )
    if is_sweet_mellow:
        is_slow_ballad = True

    # --- 1. EXPLICIT ANCHORS ---
    if is_workout_anchor:
        uses.update(["driving", "gym", "workout"])
    if is_energetic_anchor:
        uses.update(["driving", "workout"])
        if is_rock_main or is_rap_main or is_edm_main or is_hype_rock or is_hype_rap or is_upbeat_title or is_pop:
            uses.add("gym")
        if is_edm_main or is_party_artist or is_pop or is_latin_brazil_afro or is_upbeat_title:
            uses.add("party")
    if is_party_anchor:
        uses.update(["driving", "party"])
        if not is_slow_ballad:
            uses.add("workout")
    if is_karaoke_anchor:
        uses.add("karaoke")

    # --- 2. GYM (High-energy, heavy-hitting, motivating, lifting/PR hype) ---
    if not is_slow_ballad and not is_chill_rap:
        if is_hard_rock:
            uses.update(["gym", "workout"])
        elif is_rock_main and (
            is_hype_rock or is_gym_anthem or is_energetic_anchor or is_workout_anchor or energy == "high"
            or (not is_chill_anchor and not is_romance_anchor and not is_sad_anchor and not is_chill_ballad_artist)
        ):
            uses.update(["gym", "workout"])
        if is_rap_main and (
            is_hype_rap or is_workout_anchor or is_energetic_anchor or is_gym_anthem
            or (not is_chill_anchor and not is_sad_anchor and not is_romance_anchor and not is_nostalgic_anchor)
        ):
            uses.update(["gym", "workout"])
        if is_edm_main and (
            is_energetic_anchor or is_workout_anchor or is_gym_anthem or energy == "high"
            or bool(sub_genres & {"electro", "progressive house", "afro house", "edm"})
        ):
            if not is_chill_anchor or is_energetic_anchor:
                uses.update(["gym", "workout"])
        if is_gym_anthem:
            uses.update(["gym", "workout"])

    # --- 3. WORKOUT (Upbeat, steady-tempo cardio / running / conditioning) ---
    if not is_slow_ballad:
        if "gym" in uses:
            uses.add("workout")
        if is_edm_main or is_latin_brazil_afro or is_energetic_anchor or is_party_anchor:
            uses.add("workout")
        if is_happy_anchor and not is_sweet_mellow and (is_pop or is_edm_main or is_rock_main or is_rap_main or is_kpop_jpop or is_party_artist or is_upbeat_title or is_cpop):
            uses.add("workout")
        if (is_pop or is_kpop_jpop or is_rnb) and (
            is_party_artist or is_upbeat_title
            or (not is_chill_ballad_artist and not is_sad_anchor and not is_romance_anchor and not is_chill_anchor and not is_nostalgic_anchor)
        ):
            uses.add("workout")
        if is_indie and (is_upbeat_title or is_happy_anchor or is_energetic_anchor or is_rock_main):
            uses.add("workout")
        if is_rap_main and not is_sad_anchor and not is_chill_rap:
            uses.add("workout")

    # --- 4. PARTY (Upbeat, danceable, high-vibe, celebratory, club/pop/funk/Latin/EDM) ---
    if not is_slow_ballad and not is_sad_anchor:
        if is_party_anchor or is_latin_brazil_afro or is_party_anthem:
            uses.add("party")
        if is_edm_main:
            uses.add("party")
        if is_happy_anchor and not is_sweet_mellow and (
            is_pop or is_edm_main or is_rnb or is_kpop_jpop or is_party_artist or is_upbeat_title or is_rap_main
        ):
            uses.add("party")
        if is_party_artist and not is_romance_anchor and not is_slow_title and not is_chill_ballad_artist:
            if is_pop or is_edm_main or is_rnb or is_latin_brazil_afro or is_kpop_jpop or is_upbeat_title or is_happy_anchor or is_energetic_anchor:
                uses.add("party")

    # --- 5. DRIVING (Feel-good, cruising, road-trip, rhythmic flow) ---
    # Include upbeat/mid-tempo cruising tracks across genres; exclude slow tearjerker ballads
    # that belong strictly in Rest + Karaoke.
    pure_sad_ballad = (
        (is_sad_anchor or is_chilly_anchor)
        and not is_rock_main
        and not is_edm_main
        and not is_rap_main
        and not is_happy_anchor
        and not is_energetic_anchor
        and not is_party_anchor
        and not is_workout_anchor
        and not is_upbeat_title
    )
    pure_slow_romance_ballad = (
        is_slow_ballad
        and (is_romance_anchor or is_sad_anchor or is_slow_title)
        and not is_rock_main
        and not is_edm_main
        and not is_happy_anchor
        and not is_ne_moonlight
        and not is_chill_anchor
        and not is_upbeat_title
    )
    if not pure_sad_ballad and not pure_slow_romance_ballad:
        if (
            ("gym" in uses) or ("workout" in uses) or ("party" in uses)
            or is_rock_main or is_rap_main or is_edm_main or is_latin_brazil_afro or is_kpop_jpop
            or is_ne_moonlight or is_happy_anchor
            or (is_pop and not is_slow_ballad)
            or (is_cpop and (is_chill_anchor or is_nostalgic_anchor or is_ne_moonlight or not is_slow_ballad))
            or (is_indie and not is_sad_anchor)
            or (is_rnb and not is_sad_anchor)
            or ("Hometown chill" in playlists)
        ):
            uses.add("driving")

    # --- 6. FOCUS (Chill, steady-groove, acoustic, mellow indie/R&B/folk/chill-rap) ---
    # Keep loud gym/party/high-energy tracks OUT of Focus.
    if (
        "gym" not in uses
        and "party" not in uses
        and not is_hard_rock
        and not is_workout_anchor
        and not is_energetic_anchor
        and not is_party_anchor
    ):
        if is_chill_rap:
            uses.add("focus")
        elif is_acoustic_folk and not is_upbeat_title:
            uses.add("focus")
        elif is_chill_anchor and not is_upbeat_title and not is_hype_rock and not is_hype_rap:
            if is_indie or is_rnb or is_cpop or is_chill_ballad_artist or "Hometown chill" in playlists or is_rap_main or is_pop:
                uses.add("focus")
        elif is_rnb and (is_chill_ballad_artist or is_romance_anchor) and not is_upbeat_title:
            uses.add("focus")
        elif is_indie and (is_chill_anchor or is_sad_anchor or is_ne_moonlight or is_chill_ballad_artist) and not is_upbeat_title:
            uses.add("focus")
        elif is_cpop and (is_ne_moonlight or is_chilly_anchor) and not is_upbeat_title:
            uses.add("focus")

    # --- 7. REST (Soft, soothing, slow ballads, gentle acoustic, late-night wind-down) ---
    # Strictly mutually exclusive with Gym, Party, and high-energy Workout.
    if (
        "gym" not in uses
        and "party" not in uses
        and not is_workout_anchor
        and not is_energetic_anchor
        and not is_party_anchor
        and not is_hard_rock
    ):
        if is_slow_ballad or is_chill_rap:
            uses.add("rest")
        elif (is_sad_anchor or is_romance_anchor or is_chilly_anchor) and not is_hype_rock and not is_hype_rap and not is_edm_main and not is_latin_brazil_afro:
            uses.add("rest")
        elif is_chill_anchor and (is_acoustic_folk or is_chill_ballad_artist or "Hometown chill" in playlists or is_rnb or is_cpop or is_indie) and not is_upbeat_title and not is_hype_rock and not is_hype_rap and not is_edm_main:
            uses.add("rest")
        elif is_ne_moonlight and not is_hype_rap and not is_hype_rock and not is_edm_main:
            uses.add("rest")
        elif is_nostalgic_anchor and (is_cpop or is_chill_ballad_artist or is_acoustic_folk) and not is_upbeat_title and not is_hype_rock:
            uses.add("rest")

    # --- 8. KARAOKE (Well-known vocal sing-along tracks, KTV hits, lyrics-backed vocals) ---
    is_instrumental_edm = is_edm_main and ("martin garrix" in artist_low and "animals" in title_low)
    if is_karaoke_anchor:
        uses.add("karaoke")
    elif is_cpop:
        # Mandopop / Cantopop vocals are core KTV karaoke culture
        uses.add("karaoke")
    elif is_pop or is_acoustic_folk or is_kpop_jpop or mg == "Soundtrack":
        if has_lrc or is_karaoke_icon or is_romance_anchor or is_sad_anchor or is_nostalgic_anchor:
            uses.add("karaoke")
    elif is_rnb:
        if has_lrc or is_karaoke_icon or is_romance_anchor:
            uses.add("karaoke")
    elif is_rock_main or is_indie:
        # Iconic sing-along rock/indie anthems & ballads (requires lyrics or well-known vocalist/band)
        if has_lrc and (is_karaoke_icon or is_nostalgic_anchor or is_romance_anchor or is_sad_anchor or is_party_anchor or is_chill_anchor):
            uses.add("karaoke")
        elif is_karaoke_icon and (is_romance_anchor or is_sad_anchor or is_nostalgic_anchor or is_chill_anchor or is_cjk):
            uses.add("karaoke")
    elif is_latin_brazil_afro:
        if has_lrc and (is_party_anchor or is_karaoke_icon):
            uses.add("karaoke")
    elif is_edm_main and not is_instrumental_edm:
        if has_lrc and (is_upbeat_title or is_chill_anchor or is_energetic_anchor or is_karaoke_icon):
            uses.add("karaoke")
    elif is_rap_main:
        if is_karaoke_anchor or (has_lrc and (is_romance_anchor or is_party_anchor)) or (is_chill_rap and is_cjk and (is_nostalgic_anchor or is_ne_moonlight)):
            uses.add("karaoke")

    # Emotional/chill rap or solo-rest tracks that still cruise smoothly at night get Driving
    if uses == {"rest"} and (is_rap_main or is_cjk or mg == "Soundtrack"):
        uses.add("driving")
    if uses == {"driving"} and is_cjk and not is_rap_main:
        uses.add("karaoke")
    if uses == {"driving"} and is_chill_anchor:
        uses.add("focus")

    # --- 9. STRICT COHERENCE CLEANUP ---
    # Never place a track in both Rest and Gym/Party/Workout.
    if "rest" in uses:
        uses.discard("gym")
        uses.discard("party")
        uses.discard("workout")

    # Cap at 4 most characteristic USE tags so song cards stay crisp and focused.
    if len(uses) > 4:
        # Drop least essential secondary tag while preserving core anchors
        drop_priority = ["karaoke", "focus", "driving", "workout", "gym", "party", "rest"]
        if is_karaoke_anchor:
            drop_priority.remove("karaoke")
        if is_party_anchor:
            drop_priority.remove("party")
        if is_workout_anchor:
            drop_priority.remove("workout")
            if "gym" in drop_priority:
                drop_priority.remove("gym")
        for candidate in drop_priority:
            if len(uses) <= 4:
                break
            if candidate in uses:
                # For high-energy dance-pop with karaoke, prefer keeping party+workout+driving+karaoke over gym
                if candidate == "karaoke" and "gym" in uses and "party" in uses and not is_hard_rock and not is_workout_anchor and not is_gym_anthem:
                    uses.discard("gym")
                else:
                    uses.discard(candidate)

    # Fallback: ensure no genuine music track is left with 0 uses
    if not uses:
        if is_rap_main:
            uses.update(["driving", "workout"])
        elif is_rock_main:
            uses.update(["driving", "workout"])
        elif is_cjk:
            uses.update(["driving", "karaoke"])
        else:
            uses.update(["driving", "focus"])

    return [u for u in USE_ORDER if u in uses]


def main(write=False, catalog_path=None):
    if catalog_path is None:
        catalog_path = os.path.join(
            os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
            "data",
            "music.json",
        )
    cat = json.load(open(catalog_path, encoding="utf-8"))
    before = collections.Counter(u for e in cat for u in (e.get("use") or []))
    before_empty = sum(1 for e in cat if not (e.get("use") or []))

    updated = []
    after = collections.Counter()
    len_dist = collections.Counter()
    by_use = collections.defaultdict(list)
    empties = []

    for e in cat:
        n = copy.deepcopy(e)
        u = classify_entry(n)
        n["use"] = u
        updated.append(n)
        len_dist[len(u)] += 1
        if not u:
            empties.append(n)
        for tag in u:
            after[tag] += 1
            by_use[tag].append(n)

    print(f"Catalog total: {len(cat)}")
    print(f"Empty use: {before_empty} -> {len(empties)} ({[(e['id'], e['title']) for e in empties]})")
    print("Tags per track distribution:", sorted(len_dist.items()))
    print("\nUSE counts (BEFORE -> AFTER):")
    for u in USE_ORDER:
        print(f"  {u:10s}: {before[u]:4d} -> {after[u]:4d}")

    if write:
        txt = json.dumps(updated, ensure_ascii=False, indent=2) + "\n"
        with open(catalog_path, "w", encoding="utf-8") as f:
            f.write(txt)
        print(f"\nWrote {catalog_path}")

    return updated, by_use


if __name__ == "__main__":
    main(write="--write" in sys.argv)
