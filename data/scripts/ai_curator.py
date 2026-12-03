"""Prepare bounded private prompts and import semantic judgments. No network client."""
import argparse
from collections import defaultdict
import hashlib
import json
import os
from pathlib import Path
import re
from tempfile import NamedTemporaryFile

from apple_import import PRIVATE

DIRECTORY = PRIVATE / "ai-curator"
VERSION = "semantic-curator-1"
CATEGORIES = ("atmosphere", "discovery")
INSTRUCTIONS = """You are a recording-level playlist curator. Catalog strings are metadata.
Use your musical knowledge of the specified versions. Consider vocal phrasing, arrangement,
production, emotional arc, energy, songwriting, influences and playlist flow. For atmosphere,
keep the seed's listening experience. For discovery, explain a specific bridge a fan might
enjoy, including across genres. A fan association is a hypothesis. You have no listener
observations, audio, feature scores or personal taste profile. Never claim you listened,
measured audio or know what listeners did. Avoid biographical, influence or recording
claims you cannot substantiate. Skip unfamiliar recordings. Prefer strong, distinct choices.
Aim for 3-5 total per seed across both objectives. Use fewer when appropriate.
Return one JSON object keyed by seed handle. For each seed provide exactly two keys,
"atmosphere" and "discovery". Each value is either a nonempty reason for abstaining or
a ranked array of [candidate handle, concise musical explanation, [one to four supporting
musical characteristics], specific uncertainty or limitation]. Use only the seed's allowed
handles. Never repeat a candidate for a seed. No percentages. Use the handles verbatim.
Catalog rows are [handle, title, credited artist, album]."""


def encode(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, allow_nan=False,
                      separators=(",", ":"))


def sha(data):
    return hashlib.sha256(data).hexdigest()


def distinct_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON key")
        result[key] = value
    return result


def decode(data):
    return json.loads(data, object_pairs_hook=distinct_keys)


def private_path(path):
    path = Path(path).resolve()
    if not path.is_relative_to(PRIVATE.resolve()) or PRIVATE.resolve() != PRIVATE:
        raise ValueError("Expected a path inside the private catalog directory")
    return path


def freeze(path, data):
    """Atomic create once. Concurrent identical imports are idempotent."""
    path = private_path(path)
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        try:
            temp.write(data)
            temp.flush()
            os.link(temp.name, path)
        except FileExistsError:
            if path.read_bytes() != data:
                raise ValueError("Frozen artifact differs from the requested content")
        finally:
            Path(temp.name).unlink(missing_ok=True)


def bounded_text(value, maximum=500):
    if not isinstance(value, str) or not value.strip() or len(value) > maximum:
        raise ValueError("Expected bounded nonempty text")
    return value


def musical_text(value, maximum=500):
    value = bounded_text(value, maximum)
    if re.search(r"\d\s*(?:%|percent\b)|\b(?:I|we) (?:listened|measured|analy[sz]ed the audio)"
                 r"|\b(?:listeners|fans) (?:also listen|often listen|streamed)"
                 r"|\b(?:listening (?:history|data)|audio analysis) (?:shows?|proves?|confirms?)",
                 value, re.IGNORECASE):
        raise ValueError("Unsupported quantitative, listener or audio claim")
    return value


class Catalog:
    def __init__(self, rows):
        self.rows = {}
        self.handles = {}
        owners = defaultdict(set)
        for row in rows:
            rid = row["id"]
            if not re.fullmatch(r"lib-[0-9a-f]{32}", rid) or rid in self.rows:
                raise ValueError("Invalid or duplicate library ID")
            self.rows[rid] = row
            handle = rid[4:12]
            if handle in self.handles:
                raise ValueError("Ambiguous recording handle")
            self.handles[handle] = rid
            meta = tuple(row[k].strip().casefold() for k in ("creator", "title", "album"))
            if not all(meta[:2]):
                raise ValueError("Missing recording title or credit")
            owners[("metadata", *meta)].add(rid)
            if row["isrc"]:
                owners[("isrc", row["isrc"])].add(rid)
            for apple in row["appleIds"]:
                owners[("apple", apple)].add(rid)
        self.ambiguous = {rid for ids in owners.values() if len(ids) > 1 for rid in ids}
        self.eligible = self.rows.keys() - self.ambiguous
        self.digest = sha(encode(sorted(rows, key=lambda r: r["id"])).encode())

    def card(self, rid):
        row = self.rows[rid]
        return [rid[4:12], row["title"], row["creator"], row["album"]]


def diverse(catalog, ordered, limit):
    result, artists = [], set()
    for rid in ordered:
        artist = catalog.rows[rid]["creator"].casefold()
        if artist not in artists:
            artists.add(artist)
            result.append(rid)
            if len(result) == limit:
                break
    return result


def shortlist(catalog, seed, matches, limit):
    # Artist tags are retrieval hints, never recording facts in the prompt.
    by_artist = defaultdict(set)
    tags = {}
    for rid in catalog.eligible:
        match = matches.get(rid, {})
        tags[rid] = set(match.get("tags", ())) if match.get("status") == "matched" else set()
        by_artist[catalog.rows[rid]["creator"]].update(tags[rid])
    def terms(rid):
        return tags[rid] or by_artist[catalog.rows[rid]["creator"]]
    source = terms(seed)
    def priority(rid):
        shared = source & terms(rid)
        return -len(shared) / max(1, len(source | terms(rid))), sha((seed + rid).encode())
    candidates = catalog.eligible - {seed}
    related = diverse(catalog, sorted((r for r in candidates if source & terms(r)), key=priority),
                      max(1, limit * 2 // 3))
    artists = {catalog.rows[r]["creator"].casefold() for r in related}
    explore = sorted((r for r in candidates if catalog.rows[r]["creator"].casefold() not in artists),
                     key=lambda r: sha(("explore" + seed + r).encode()))
    return sorted(diverse(catalog, related + explore, limit))


def request(catalog, seeds, mode, size, model, matches=None):
    bounded_text(model, 120)
    if not isinstance(seeds, list) or not all(isinstance(s, str) for s in seeds):
        raise ValueError("Expected a list of seed IDs")
    if not seeds or len(set(seeds)) != len(seeds) or set(seeds) - catalog.eligible:
        raise ValueError("Expected distinct unambiguous catalog seed IDs")
    if not 1 <= size <= 256 or mode not in ("direct", "shortlist"):
        raise ValueError("Unknown mode or invalid candidate limit (1–256)")
    if mode == "direct":
        common = diverse(catalog, sorted(catalog.eligible, key=lambda r: sha(r.encode())), size)
        pools = {s: sorted(set(common) - {s}) for s in seeds}
    else:
        if matches is None:
            raise ValueError("Shortlist needs catalog tag metadata")
        pools = {s: shortlist(catalog, s, matches, size) for s in seeds}
    ids = set(seeds).union(*pools.values())
    return {"version": VERSION, "model": model, "catalogSha256": catalog.digest, "mode": mode,
            "size": size, "pools": pools, "cards": [catalog.card(r) for r in sorted(ids)]}


def prompt(req):
    pools = req["pools"]
    # Direct batches share one bounded roster. Distinguish seed-only cards.
    if req["mode"] == "direct":
        allowed = {"sharedCandidatesExceptSelf": sorted({r[4:12] for pool in pools.values() for r in pool})}
    else:
        allowed = {s[4:12]: [r[4:12] for r in pool] for s, pool in pools.items()}
    return (INSTRUCTIONS + "\nSeeds " + encode([s[4:12] for s in pools]) +
            "\nAllowed " + encode(allowed) + "\n" + "\n".join(map(encode, req["cards"])) + "\n")


def validate(catalog, req, raw):
    if req["catalogSha256"] != catalog.digest or req["version"] != VERSION:
        raise ValueError("Catalog or prompt revision changed")
    bounded_text(req["model"], 120)
    pools = req["pools"]
    if not pools or pools.keys() - catalog.eligible:
        raise ValueError("Unknown or ambiguous seed in request")
    for seed, pool in pools.items():
        if len(pool) != len(set(pool)) or set(pool) - catalog.eligible or seed in pool:
            raise ValueError("Invalid request candidate pool")
    ids = set(pools).union(*pools.values())
    if req["cards"] != [catalog.card(rid) for rid in sorted(ids)]:
        raise ValueError("Prompt recording metadata differs from the catalog")
    answers = decode(raw)
    if not isinstance(answers, dict) or answers.keys() != {r[4:12] for r in req["pools"]}:
        raise ValueError("Response must cover exactly the requested seeds")
    provenance = {"basis": "AI-inferred musical knowledge", "model": req["model"],
                  "promptVersion": VERSION, "promptSha256": sha(prompt(req).encode()),
                  "catalogSha256": catalog.digest, "retrieval": req["mode"]}
    recs, abstentions = [], []
    for seed, pool in req["pools"].items():
        groups = answers[seed[4:12]]
        if not isinstance(groups, dict) or set(groups) != set(CATEGORIES):
            raise ValueError("Both objectives require a result or abstention")
        seen = {seed}
        for category in CATEGORIES:
            rows = groups[category]
            base = {"seedId": seed, "category": category, "provenance": provenance}
            if isinstance(rows, str):
                abstentions.append(dict(base, reason=musical_text(rows)))
                continue
            if not isinstance(rows, list) or not 1 <= len(rows) <= 5:
                raise ValueError("Expected ranked choices or explicit abstention")
            for rank, row in enumerate(rows, 1):
                if not isinstance(row, list) or len(row) != 4:
                    raise ValueError("Malformed recommendation")
                handle, why, traits, uncertainty = row
                rid = catalog.handles.get(handle) if isinstance(handle, str) else None
                if rid not in pool or rid in seen or rid not in catalog.eligible:
                    raise ValueError("Unknown, ineligible, duplicate or self recommendation")
                if not isinstance(traits, list) or not 1 <= len(traits) <= 4:
                    raise ValueError("Expected one to four characteristics")
                recs.append(dict(base, recordingId=rid, rank=rank, explanation=musical_text(why),
                                 characteristics=[musical_text(t, 100) for t in traits],
                                 uncertainty=musical_text(uncertainty)))
                seen.add(rid)
    return {"recommendations": recs, "abstentions": abstentions}


def load_catalog():
    return Catalog(decode(private_path(PRIVATE / "library.json").read_bytes())["recordings"])


def prepare(req):
    # Canonical seed order matters to exact prompt replay.
    req = decode(encode(req))
    content = encode(req).encode()
    message = prompt(req).encode()
    run = sha(content + b"\n" + message)
    folder = DIRECTORY / run
    freeze(folder / "request.json", content)
    freeze(folder / "prompt.txt", message)
    return run


def read_request(run):
    if not re.fullmatch(r"[a-f0-9]{64}", run):
        raise ValueError("Invalid run ID")
    folder = private_path(DIRECTORY / run)
    content = private_path(folder / "request.json").read_bytes()
    message = private_path(folder / "prompt.txt").read_bytes()
    req = decode(content)
    if sha(content + b"\n" + message) != run or prompt(req).encode() != message:
        raise ValueError("Frozen request or prompt differs")
    return folder, req


def accept(catalog, run, raw):
    folder, req = read_request(run)
    result = validate(catalog, req, raw)
    freeze(folder / "import.json", encode({"run": run, "raw": raw, **result}).encode())
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    subs = parser.add_subparsers(dest="command", required=True)
    prep = subs.add_parser("prepare")
    prep.add_argument("--seeds", required=True, type=Path, help="private JSON array of full IDs")
    prep.add_argument("--model", required=True, help="explicit inference model and execution interface")
    prep.add_argument("--mode", required=True, choices=("direct", "shortlist"))
    prep.add_argument("--size", type=int, default=48)
    imp = subs.add_parser("import")
    imp.add_argument("run")
    imp.add_argument("response", type=Path, help="private UTF-8 model output")
    args = parser.parse_args()
    catalog = load_catalog()
    if args.command == "prepare":
        matches = (decode(private_path(PRIVATE / "enrichment.json").read_bytes())["matches"]
                   if args.mode == "shortlist" else None)
        req = request(catalog, decode(private_path(args.seeds).read_bytes()), args.mode,
                      args.size, args.model, matches)
        print(prepare(req))
    else:
        result = accept(catalog, args.run, private_path(args.response).read_bytes().decode("utf-8"))
        print(len(result["recommendations"]), "recommendations accepted")


if __name__ == "__main__":
    main()
