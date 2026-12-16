"""Normalise source genre names (iTunes, Deezer, MusicBrainz, library tags) to a small vocabulary."""
import re

# main genre vocabulary
MAIN = ["C-pop", "Pop", "Rock", "Hip-Hop/Rap", "R&B/Soul", "Electronic/Dance", "Indie/Alternative",
        "Folk", "Singer/Songwriter", "Country", "Latin", "Brazilian", "African", "K-pop", "J-pop",
        "Classical", "Soundtrack", "Jazz", "Easy Listening", "Fado", "World", "Children's Music", "Reggae"]

# source label (lowercased) -> (main or None, sub tag or None)
MAP = {
    "pop": ("Pop", None), "teen pop": ("Pop", "Teen Pop"), "pop rock": ("Pop", "Pop Rock"),
    "mandopop": ("C-pop", "Mandopop"), "c-pop": ("C-pop", None), "chinese pop": ("C-pop", "Mandopop"),
    "cantopop/hk-pop": ("C-pop", "Cantopop"), "cantopop": ("C-pop", "Cantopop"), "taiwanese pop": ("C-pop", "Mandopop"),
    "música asiática": (None, None), "asian music": (None, None),
    "rock": ("Rock", None), "hard rock": ("Rock", "Hard Rock"), "metal": ("Rock", "Metal"), "pop-rock": ("Rock", "Pop Rock"),
    "post-rock": ("Rock", "Post-Rock"), "punk": ("Rock", "Punk"), "classic rock": ("Rock", "Classic Rock"),
    "alternative": ("Indie/Alternative", "Alternative"), "alternativa": ("Indie/Alternative", "Alternative"),
    "alternative rock": ("Indie/Alternative", "Alternative Rock"), "indie rock": ("Indie/Alternative", "Indie Rock"),
    "indie pop": ("Indie/Alternative", "Indie Pop"), "indie": ("Indie/Alternative", None),
    "indie rock/pop rock": ("Indie/Alternative", "Indie Rock"), "alternativo e indie": ("Indie/Alternative", None),
    "hip-hop/rap": ("Hip-Hop/Rap", None), "hip-hop": ("Hip-Hop/Rap", None), "rap": ("Hip-Hop/Rap", None),
    "rap/hip hop": ("Hip-Hop/Rap", None), "chinese hip-hop": ("Hip-Hop/Rap", "Chinese Hip-Hop"), "trap": ("Hip-Hop/Rap", "Trap"),
    "lofi hip hop": ("Hip-Hop/Rap", "Lo-fi"), "portuguese hip hop": ("Hip-Hop/Rap", None),
    "r&b/soul": ("R&B/Soul", None), "r&b": ("R&B/Soul", None), "soul": ("R&B/Soul", "Soul"), "contemporary r&b": ("R&B/Soul", None),
    "dance": ("Electronic/Dance", "Dance"), "electronic": ("Electronic/Dance", None), "electrónica": ("Electronic/Dance", None),
    "electro": ("Electronic/Dance", "Electro"), "house": ("Electronic/Dance", "House"), "progressive house": ("Electronic/Dance", "Progressive House"),
    "afro house": ("Electronic/Dance", "Afro House"), "synth-pop": ("Electronic/Dance", "Synth-pop"), "trip hop": ("Electronic/Dance", "Trip Hop"),
    "ambient": ("Electronic/Dance", "Ambient"), "edm": ("Electronic/Dance", None), "techno": ("Electronic/Dance", "Techno"),
    "drum and bass": ("Electronic/Dance", "Drum and Bass"), "electronica": ("Electronic/Dance", None),
    "singer/songwriter": ("Singer/Songwriter", None), "singer & songwriter": ("Singer/Songwriter", None),
    "folk": ("Folk", None), "folk rock": ("Folk", "Folk Rock"),
    "country": ("Country", None),
    "urbano latino": ("Latin", "Urbano Latino"), "pop latino": ("Latin", "Pop Latino"), "música tropical": ("Latin", "Tropical"),
    "latin": ("Latin", None), "latin urban": ("Latin", "Urbano Latino"), "reggaeton": ("Latin", "Reggaeton"), "salsa": ("Latin", "Salsa"),
    "brazilian": ("Brazilian", None), "sertanejo": ("Brazilian", "Sertanejo"), "baile funk": ("Brazilian", "Baile Funk"),
    "música brasileira": ("Brazilian", None), "bossa nova": ("Brazilian", "Bossa Nova"), "mpb": ("Brazilian", "MPB"),
    "african": ("African", None), "afro-pop": ("African", "Afro-Pop"), "afrobeats": ("African", "Afrobeats"),
    "k-pop": ("K-pop", None), "j-pop": ("J-pop", None),
    "classical": ("Classical", None), "clássica": ("Classical", None), "classical crossover": ("Classical", "Classical Crossover"),
    "piano": ("Classical", "Piano"), "classical crossover/piano": ("Classical", "Piano"),
    "soundtrack": ("Soundtrack", None), "banda sonora": ("Soundtrack", None), "soundtracks": ("Soundtrack", None),
    "jazz": ("Jazz", None), "bossa nova/jazz": ("Jazz", None),
    "easy listening": ("Easy Listening", None), "new age": ("Easy Listening", "New Age"),
    "fado": ("Fado", None), "world": ("World", None), "worldbeat": ("World", "Worldbeat"), "worldwide": (None, None),
    "children's music": ("Children's Music", None), "reggae": ("Reggae", None),
    # non-genre labels
    "portuguese": (None, None), "instrumental": (None, "Instrumental"), "vocal": (None, None), "music": (None, None),
}

def norm(label):
    """-> (main or None, sub or None). Unknown labels: (None, None)."""
    if not label: return (None, None)
    k = str(label).strip().lower()
    if k in MAP: return MAP[k]
    return (None, None)

def known(label):
    return str(label or "").strip().lower() in MAP
