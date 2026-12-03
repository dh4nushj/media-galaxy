"""Public, credential-free film metadata and a pinned, local audience dataset."""
import hashlib
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LOCAL = ROOT / "data/private/movies"
SOURCE = LOCAL / "source"
BASE = ROOT / "public/data/movies-curated.json"
RELEASE = "44c525d0c766944910686c60697203cda39305d6"
HASHES = {"ratings.dat": "f8a46fe159d4bea12d5ea38922807ce1d8e7c2563785ebc84c479357d80feb13",
          "LICENSE": "ae985d01e5fe4f32d14937099a4e871dbdc2d93d8ccc2f7a141ec4ecddcab41c"}
US = {"Q18665330": "G", "Q18665334": "PG", "Q18665339": "PG-13"}
UK = {"Q23301853": "U", "Q23301854": "PG", "Q23301855": "12A", "Q23301856": "12"}
DE = {"Q20644794": "FSK 0", "Q20644795": "FSK 6", "Q20644796": "FSK 12"}
FILMS = {"film", "feature film", "animated film", "anime film", "documentary film",
         "computer-animated film", "silent film", "3D film", "live-action film", "short film"}


def read(path, default=None):
    return json.loads(path.read_text()) if path.exists() else default


def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False))
    tmp.replace(path)


def fetch(url, limit):
    for attempt in range(3):
        try:
            headers = {"User-Agent": "MediaGalaxy/1.0 (local film metadata and ratings explorer)"}
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=75) as response:
                data = response.read(limit + 1)
            if len(data) > limit:
                raise ValueError("Source response exceeded size limit")
            return data
        except urllib.error.HTTPError as exc:
            if exc.code not in (429, 500, 502, 503, 504) or attempt == 2:
                raise
            retry = exc.headers.get("Retry-After", "")
            if retry and (not retry.isdigit() or int(retry) > 90):
                raise ValueError("Source requested a longer pause. Retry synchronization later.") from exc
            time.sleep(max(2 ** attempt, int(retry or 0)))
        except (TimeoutError, urllib.error.URLError):
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def ratings_file():
    SOURCE.mkdir(parents=True, exist_ok=True)
    for name, expected in HASHES.items():
        path = SOURCE / name
        if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest() == expected:
            continue
        url = f"https://raw.githubusercontent.com/sidooms/MovieTweetings/{RELEASE}/"
        data = fetch(url + ("latest/" if name == "ratings.dat" else "") + name, 36_000_000)
        if hashlib.sha256(data).hexdigest() != expected:
            raise ValueError("MovieTweetings snapshot checksum mismatch")
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(data)
        tmp.replace(path)
    return SOURCE / "ratings.dat"


def sparql(query):
    args = urllib.parse.urlencode({"query": query, "format": "json"})
    return json.loads(fetch("https://query.wikidata.org/sparql?" + args, 30_000_000))["results"]["bindings"]


def qid(value):
    return value.rsplit("/", 1)[-1]


def candidates():
    found = {}
    for prop, accepted in [("P1657", US), ("P2629", UK)]:
        values = " ".join("wd:" + k for k in accepted)
        rows = sparql(f"""SELECT DISTINCT ?film ?sites WHERE {{
          VALUES ?rating {{ {values} }} ?film wdt:{prop} ?rating; wdt:P345 ?imdb; wikibase:sitelinks ?sites .
          FILTER(?sites >= 5) }}""")
        for row in rows:
            key = qid(row["film"]["value"])
            if re.fullmatch(r"Q[1-9]\d*", key):
                found[key] = int(row["sites"]["value"])
    return found


def details(ids):
    values = " ".join("wd:" + i for i in ids)
    rows = sparql(f"""SELECT DISTINCT ?film ?key ?val ?text WHERE {{
      VALUES ?film {{ {values} }}
      {{ ?film rdfs:label ?val . FILTER(LANG(?val)="en") BIND("title" AS ?key) }} UNION
      {{ VALUES (?p ?key) {{ (wdt:P31 "type") (wdt:P57 "credit") (wdt:P364 "language")
         (wdt:P495 "country") (wdt:P136 "genre") (wdt:P345 "imdb") (wdt:P1657 "us")
         (wdt:P2629 "uk") (wdt:P1981 "de") (wdt:P577 "date") (wdt:P1476 "original") }}
         ?film ?p ?val . OPTIONAL {{ ?val rdfs:label ?text . FILTER(LANG(?text)="en") }} }} UNION
      {{ ?film p:P2047/psv:P2047 ?quantity . ?quantity wikibase:quantityUnit wd:Q7727;
         wikibase:quantityAmount ?val . BIND("minutes" AS ?key) }}
    }}""")
    entities = defaultdict(lambda: defaultdict(set))
    for r in rows:
        k = r["key"]["value"]
        value = r["val"]["value"]
        if k in {"credit", "language", "country", "genre", "type"}:
            value = r.get("text", {}).get("value", "")
        if value:
            entities[qid(r["film"]["value"])][k].add(value)
    return {i: {k: sorted(v) for k, v in f.items()} for i, f in entities.items()}


def normalize(i, f, sites):
    us = {qid(v) for v in f.get("us", [])}
    uk = {qid(v) for v in f.get("uk", [])}
    de = {qid(v) for v in f.get("de", [])}
    genres = f.get("genre", [])
    if (not (us or uk or de) or us - US.keys() or uk - UK.keys() or not FILMS.intersection(f.get("type", []))
            or any(re.search(r"pornograph|erotic film", v, re.I) for v in genres)):
        return None
    if not all(f.get(k) for k in ("title", "credit", "language", "imdb", "date", "genre")):
        return None
    imdb = f["imdb"]
    if len(imdb) != 1 or not re.fullmatch(r"tt\d{7,10}", imdb[0]):
        return None
    dates = sorted(v[:10] for v in f["date"] if re.match(r"^(19|20)\d\d-", v))
    if not dates or dates[0] > date.today().isoformat():
        return None
    region, labels, codes = ("US", US, us) if us else ("UK", UK, uk) if uk else ("DE", DE, de)
    if region == "DE" and de - DE.keys():
        return None
    result = dict(id="film-"+i, title=f["title"][0], year=int(dates[0][:4]), released=dates[0],
                  credits=f["credit"], languages=f["language"], countries=f.get("country", []),
                  genres=genres, rating="/".join(labels[k] for k in labels if k in codes), region=region,
                  imdb=imdb[0], sites=sites)
    if f.get("minutes"):
        minutes = int(float(f["minutes"][0]))
        if 0 < minutes <= 600:
            result["runtime"] = minutes
    if f.get("original"):
        result["originalTitle"] = f["original"][0]
    return result


def refresh():
    """A dated discovery snapshot. Each successful page is an atomic restart point."""
    snapshot = SOURCE / date.today().isoformat()
    index = read(snapshot / "index.json")
    if index is None:
        index = candidates()
        save(snapshot / "index.json", index)
    seeds = [n["id"][5:] for n in read(BASE)["nodes"] if n["film"]["format"] == "Film"]
    ids = sorted(set(index).union(seeds))
    metadata, external = {}, {}
    def fill_titles(rows, cache):
        missing = sorted(i for i,f in rows.items() if not f.get("title"))
        if not missing:
            return
        names = read(cache)
        if names is None:
            values = " ".join("wd:"+i for i in missing)
            # Wikidata uses multilingual default labels for many proper names.
            result = sparql(f"""SELECT ?film ?name WHERE {{ VALUES ?film {{ {values} }}
                ?film rdfs:label ?name . FILTER(LANG(?name)="mul") }}""")
            names = {qid(r["film"]["value"]):r["name"]["value"] for r in result}
            save(cache,names)
        for i,title in names.items():
            rows[i]["title"] = [title]
    for start in range(0, len(ids), 100):
        page = snapshot / f"items-{start:05}.json"
        rows = read(page)
        if rows is None:
            rows = details(ids[start:start+100])
            save(page, rows)
            time.sleep(.3)
        fill_titles(rows, page.with_suffix(".names.json"))
        for i, f in rows.items():
            if len(f.get("imdb", [])) == 1 and re.fullmatch(r"tt\d{7,10}", f["imdb"][0]):
                external["film-"+i] = f["imdb"][0]
            record = normalize(i, f, index[i]) if i in index else None
            if record:
                metadata[record["id"]] = record
    # A second, independently checkpointed cohort widens international coverage.
    international = read(snapshot / "international.json")
    if international is None:
        result = sparql("""SELECT DISTINCT ?film ?sites WHERE {
          VALUES ?cert { wd:Q20644794 wd:Q20644795 wd:Q20644796 }
          ?film wdt:P1981 ?cert; wdt:P345 ?imdb; wikibase:sitelinks ?sites .
          FILTER(?sites >= 12) FILTER NOT EXISTS { ?film wdt:P364 wd:Q1860 }
          } ORDER BY DESC(?sites) ?film LIMIT 1800""")
        international = {qid(r["film"]["value"]):int(r["sites"]["value"]) for r in result}
        save(snapshot / "international.json", international)
    more = sorted(set(international)-set(ids))
    for start in range(0,len(more),100):
        page = snapshot / f"world-{start:05}.json"
        rows = read(page)
        if rows is None:
            rows = details(more[start:start+100])
            save(page, rows)
            time.sleep(.3)
        fill_titles(rows, page.with_suffix(".names.json"))
        for i,f in rows.items():
            record = normalize(i,f,international[i])
            if record:
                metadata[record["id"]] = record
                external[record["id"]] = record["imdb"]
    return {"date": date.today().isoformat(), "films": metadata, "external": external}


def cache_posters():
    """Download only rights-reviewed, pinned thumbnails from the published manifest."""
    manifest = read(LOCAL / "commons-posters.json", {})
    directory = LOCAL / "posters"
    directory.mkdir(parents=True, exist_ok=True)
    errors = []
    for key, poster in manifest.items():
        path = directory / (key + ".jpg")
        if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest() == poster["sha256"]:
            continue
        url = urllib.parse.urlparse(poster["url"])
        if (not re.fullmatch(r"film-Q[1-9]\d*", key) or url.scheme != "https" or
            url.netloc not in {"thumb.wikimedia.org", "upload.wikimedia.org"} or
            not url.path.startswith("/wikipedia/commons/thumb/")):
            raise ValueError("Invalid poster manifest")
        try:
            raw = fetch(url.geturl(), 300_000)
            if not raw.startswith(b"\xff\xd8\xff") or hashlib.sha256(raw).hexdigest() != poster["sha256"]:
                raise ValueError("Poster changed since rights review")
            tmp = path.with_suffix(".tmp")
            tmp.write_bytes(raw)
            tmp.replace(path)
        except (OSError, ValueError) as exc:
            errors.append({"id":key,"error":str(exc)[:200]})
    save(directory / "status.json", {"date":date.today().isoformat(), "errors":errors})
