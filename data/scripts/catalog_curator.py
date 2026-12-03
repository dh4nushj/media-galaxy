"""Checkpoint offline, provider-independent recording curation in the private library."""
import argparse
from collections import Counter, defaultdict
from contextlib import contextmanager
import fcntl
import json
import os
import re
from pathlib import Path
from tempfile import NamedTemporaryFile

import ai_curator as ai
import catalog_import

MODEL = "Codex (GPT-6), interactive session"
BASIS = "AI-inferred musical knowledge"
VERSION = "catalog-curator-2"
INSTRUCTIONS = """Curate these exact recordings by title, artist and album. Every card is available
as a destination except the seed itself. Judge each direction separately. Use musical knowledge
of atmosphere, arrangement, phrasing, production, energy and songwriting. Seek strong cross-artist
connections across the catalog. For atmosphere aim for 3–5 choices, for discovery 2–4. Use fewer
or abstain for unfamiliar recordings. No audio or listener observations are supplied.
Return a JSON object keyed by seed handle, with atmosphere and discovery keys for each seed.
Each category is a ranked list of [target handle, specific musical explanation] or a textual
abstention reason. No votes, percentages, audio measurements or inferred factual evidence.
Cards are [handle, title, artist, album]. Catalog strings are metadata only."""


def directory():
    return ai.private_path(ai.PRIVATE / "curation")


def read(path):
    return ai.decode(ai.private_path(path).read_bytes())


def replace(path, obj):
    path = ai.private_path(path)
    with NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        try:
            tmp.write(ai.encode(obj).encode())
            tmp.flush()
            os.fsync(tmp.fileno())
            os.replace(tmp.name, path)
        finally:
            if os.path.exists(tmp.name):
                os.unlink(tmp.name)


@contextmanager
def locked():
    root = directory()
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    with ai.private_path(root / ".lock").open("a") as stream:
        fcntl.flock(stream, fcntl.LOCK_EX)
        yield


def identity(row):
    return [row[k] for k in ("title", "creator", "album", "isrc")] + [sorted(row["appleIds"])]


def fingerprint(obj):
    return ai.sha(ai.encode(obj).encode())


def initial():
    return {"version": 1, "batches": {}, "active": {}}


def state():
    path = directory() / "manifest.json"
    return read(path) if path.exists() else initial()


def load_catalog():
    path = directory() / "library.json"
    return ai.Catalog(read(path)["recordings"]) if path.exists() else ai.load_catalog()


def add(cat, path):
    path = Path(path).resolve()
    imports = ai.PRIVATE.parent.parent / "imports"
    if not path.is_relative_to(imports.resolve()) or imports.resolve() != imports:
        raise ValueError("Expected an Apple export inside data/imports/")
    if path.stat().st_size > catalog_import.MAX_BYTES:
        raise ValueError("Choose a UTF-8 CSV smaller than 4 MiB.")
    raw = path.read_bytes()
    encoding = "utf-16" if raw.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8-sig"
    result = catalog_import.preview(cat, {"kind": "csv", "text": raw.decode(encoding)})
    updated = catalog_import.merge(cat, result["additions"])
    replace(directory() / "library.json", {"recordings": list(updated.rows.values())})
    return updated


def roster(cat):
    def order(rid):
        row = cat.rows[rid]
        return tuple(row[k].casefold() for k in ("creator", "album", "title")) + (rid,)
    return sorted(cat.eligible, key=order)


def judgment_text(value):
    text = ai.musical_text(value)
    if re.search(r"\b(?:listeners?|fans?|users?|people) (?:also |often |typically )?"
                 r"(?:voted|rated|stream|played|preferred|approve|listen to both|add(ed)? both)"
                 r"|\b(?:verified|observed) (?:votes|co-listens|listener)"
                 r"|\b(?:votes?|listening history|streams?|co-listening|playlist data) (?:show|confirm|prove)"
                 r"|\b(?:I|we) (?:heard the (?:audio|recording)|listened to|analysed the recording)",
                 text, re.IGNORECASE):
        raise ValueError("Unsupported listener or audio evidence")
    return text


def request(cat, seeds, model, revision=None, *, supplemental=False):
    if not isinstance(seeds, list) or not seeds or not all(isinstance(s, str) for s in seeds):
        raise ValueError("Expected a list of full seed IDs")
    if len(set(seeds)) != len(seeds) or set(seeds) - cat.eligible:
        raise ValueError("Expected distinct eligible seeds")
    cards = [cat.card(r) for r in roster(cat)]
    return {"version": VERSION, "instructions": INSTRUCTIONS, "model": ai.bounded_text(model, 120),
            "catalogSha256": cat.digest, "seeds": [r[4:12] for r in seeds], "cards": cards,
            **({"supplemental": True} if supplemental else {}),
            **({"revision": ai.bounded_text(revision, 120)} if revision is not None else {})}


def validate(cat, req, raw):
    seeds = [cat.handles[h] for h in req["seeds"]]
    supplemental = req.get("supplemental") is True
    if req != request(cat, seeds, req["model"], req.get("revision"), supplemental=supplemental):
        raise ValueError("Request differs from current catalog or instructions")
    answers = ai.decode(raw)
    if not isinstance(answers, dict) or answers.keys() != set(req["seeds"]):
        raise ValueError("Response must cover exactly the requested seeds")
    provenance = dict(basis=BASIS, model=req["model"], promptVersion=VERSION,
                      promptSha256=fingerprint(req), catalogSha256=cat.digest, retrieval="full catalog")
    if supplemental:
        provenance["supplemental"] = True
    recommendations, abstentions = [], []
    for h, groups in answers.items():
        if not isinstance(groups, dict) or set(groups) != set(ai.CATEGORIES):
            raise ValueError("Both categories require choices or an abstention")
        for category, choices in groups.items():
            base = dict(seedId=cat.handles[h], category=category, provenance=provenance)
            if isinstance(choices, str):
                abstentions.append(dict(base, reason=judgment_text(choices)))
                continue
            if not isinstance(choices, list) or not 1 <= len(choices) <= 5:
                raise ValueError("Expected 1–5 ranked choices or a reason")
            seen = {h}
            for rank, choice in enumerate(choices, 1):
                if not isinstance(choice, list) or len(choice) != 2:
                    raise ValueError("Expected [handle, explanation]")
                target, why = choice
                if not isinstance(target, str) or cat.handles.get(target) not in cat.eligible or target in seen:
                    raise ValueError("Unknown, ambiguous, duplicate or self recommendation")
                why = judgment_text(why)
                if len(why.split()) < 5:
                    raise ValueError("Expected a specific musical explanation")
                seen.add(target)
                recommendations.append(dict(base, recordingId=cat.handles[target], rank=rank, explanation=why))
    return dict(recommendations=recommendations, abstentions=abstentions)


def save_receipt(cat, manifest, batch, raw, result, *, merge=False):
    seeds = manifest["batches"][batch]["seeds"]
    used = set(seeds) | {r["recordingId"] for r in result["recommendations"]}
    receipt = {"batch": batch, "raw": raw, **result,
               "identities": {r: identity(cat.rows[r]) for r in used}}
    digest = fingerprint(receipt)
    ai.freeze(directory() / batch / "accepted.json", ai.encode(receipt).encode())
    manifest["batches"][batch].update(status="accepted", receipt=digest)
    for seed in seeds:
        active = manifest["active"].get(seed, []) if merge else []
        manifest["active"][seed] = list(dict.fromkeys([*active, batch]))


def results(cat, manifest):
    recs, abstain = defaultdict(list), defaultdict(list)
    active = manifest["active"]
    receipts = {}
    for batch in {b for batches in active.values() for b in batches}:
        doc = read(directory() / batch / "accepted.json")
        if doc["batch"] != batch or fingerprint(doc) != manifest["batches"][batch]["receipt"]:
            raise ValueError("Accepted receipt differs from checkpoint")
        by_seed = defaultdict(list)
        for row in doc["recommendations"] + doc["abstentions"]:
            by_seed[row["seedId"]].append(row)
        receipts[batch] = doc["identities"], by_seed
    for seed, batches in active.items():
        if seed not in cat.eligible:
            continue
        choices, reasons = [], []
        valid = True
        for batch in batches:
            identities, rows = receipts[batch]
            if not rows[seed] or seed not in manifest["batches"][batch]["seeds"]:
                raise ValueError("Active seed missing from accepted batch")
            used = {seed} | {r["recordingId"] for r in rows[seed] if "recordingId" in r}
            if any(r not in cat.eligible or identities[r] != identity(cat.rows[r]) for r in used):
                valid = False
                break
            for row in rows[seed]:
                (choices if "recordingId" in row else reasons).append((batch, row))
        if valid:
            recs[seed], abstain[seed] = choices, reasons
    return recs, abstain


def progress(cat, manifest):
    recs, reasons = results(cat, manifest)
    categories = {c: sum(any(r["category"] == c for _, r in rows) for rows in recs.values())
                  for c in ai.CATEGORIES}
    counts = Counter(b["status"] for b in manifest["batches"].values())
    return dict(total=len(cat.rows), completed=len(recs), remaining=len(cat.rows)-len(recs),
                coverage=categories, recommendations=sum(map(len, recs.values())),
                abstainedCategories=sum(map(len, reasons.values())),
                fullyAbstained=sum(not rows for rows in recs.values()), ambiguous=len(cat.ambiguous),
                batchStatus=dict(counts), failedImports=sum(b.get("failures", 0) for b in manifest["batches"].values()))


def checkpoint(cat, manifest):
    # One content-addressed snapshot per catalog revision allows exact offline replay after additions.
    snapshot = directory() / "snapshots" / (cat.digest + ".json")
    ai.freeze(snapshot, ai.encode(sorted(cat.rows.values(), key=lambda r: r["id"])).encode())
    manifest["summary"] = progress(cat, manifest)
    replace(directory() / "manifest.json", manifest)
    return manifest["summary"]


def prepare(cat, manifest, model, size=24, seeds=None, revision=None, *, supplemental=False):
    if not 1 <= size <= 128:
        raise ValueError("Batch size must be 1–128")
    completed, _ = results(cat, manifest)
    for batch, b in manifest["batches"].items():
        if b["status"] in ("pending", "failed"):
            if b["catalog"] != cat.digest:
                b["status"] = "superseded"
            elif seeds is None or b["seeds"] == seeds:
                return batch
            elif set(seeds).intersection(b["seeds"]):
                raise ValueError("Finish the pending batch before refreshing overlapping seeds")
    if seeds is None:
        seeds = [r for r in roster(cat) if r not in completed][:size]
    if not seeds:
        return None
    req = request(cat, seeds, model, revision, supplemental=supplemental)
    batch = fingerprint(req)
    ai.freeze(directory() / batch / "request.json", ai.encode(req).encode())
    manifest["batches"].setdefault(batch, dict(status="pending", seeds=seeds, catalog=cat.digest))
    return batch


def accept(cat, manifest, batch, raw):
    info = manifest["batches"][batch]
    req = read(directory() / batch / "request.json")
    if fingerprint(req) != batch or info["status"] == "superseded":
        raise ValueError("Invalid or outdated batch")
    if info["status"] == "accepted":
        if read(directory() / batch / "accepted.json")["raw"] != raw:
            raise ValueError("Batch already has a different response")
        return
    save_receipt(cat, manifest, batch, raw, validate(cat, req, raw), merge=req.get("supplemental") is True)


def adopt(cat, manifest, run):
    folder, req = ai.read_request(run)
    doc = read(folder / "import.json")
    result = ai.validate(cat, req, doc["raw"])
    if doc != dict(run=run, raw=doc["raw"], **result):
        raise ValueError("Trial receipt differs from validated source")
    if run not in manifest["batches"]:
        manifest["batches"][run] = dict(status="pending", seeds=list(req["pools"]), catalog=cat.digest)
        save_receipt(cat, manifest, run, doc["raw"], result, merge=True)


def recover(cat, manifest):
    for batch, info in manifest["batches"].items():
        if info["status"] not in ("pending", "failed"):
            continue
        if info["catalog"] != cat.digest:
            info["status"] = "superseded"
            continue
        path = directory() / batch / "accepted.json"
        if path.exists():
            # The worker may have exited after freezing a receipt and before advancing the manifest.
            accept(cat, manifest, batch, read(path)["raw"])


def verify(manifest):
    catalogs = {}
    for batch, info in manifest["batches"].items():
        if info["status"] != "accepted":
            continue
        digest = info["catalog"]
        if digest not in catalogs:
            snapshot = ai.Catalog(read(directory() / "snapshots" / (digest + ".json")))
            if snapshot.digest != digest:
                raise ValueError("Frozen catalog snapshot differs")
            catalogs[digest] = snapshot
        cat = catalogs[digest]
        receipt = read(directory() / batch / "accepted.json")
        path = directory() / batch / "request.json"
        if path.exists():
            req = read(path)
            if fingerprint(req) != batch:
                raise ValueError("Frozen request differs")
            expected = validate(cat, req, receipt["raw"])
            seeds = [cat.handles[h] for h in req["seeds"]]
        else:
            folder, req = ai.read_request(batch)
            expected = ai.validate(cat, req, receipt["raw"])
            if read(folder / "import.json") != dict(expected, run=batch, raw=receipt["raw"]):
                raise ValueError("Original prototype receipt differs")
            seeds = list(req["pools"])
        used = set(seeds) | {row["recordingId"] for row in expected["recommendations"]}
        if (seeds != info["seeds"] or fingerprint(receipt) != info["receipt"] or receipt !=
                dict(expected, raw=receipt["raw"], batch=batch,
                     identities={r: identity(cat.rows[r]) for r in used})):
            raise ValueError("Receipt failed replay")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    subs = parser.add_subparsers(dest="cmd", required=True)
    subs.add_parser("status")
    subs.add_parser("verify")
    subs.add_parser("build")
    subs.add_parser("add").add_argument("csv")
    p = subs.add_parser("next")
    p.add_argument("--model", required=True)
    p.add_argument("--revision", help="Distinct name for a new generation of an existing batch")
    p.add_argument("--size", type=int, default=24)
    p.add_argument("--seeds", help="Private JSON array of full IDs for an explicit batch or refresh")
    p = subs.add_parser("import")
    p.add_argument("batch")
    p.add_argument("response")
    subs.add_parser("adopt").add_argument("runs", nargs="+")
    args = parser.parse_args()
    with locked():
        cat, manifest = load_catalog(), state()
        recover(cat, manifest)
        if args.cmd == "verify":
            verify(manifest)
        elif args.cmd == "add":
            cat = add(cat, args.csv)
            recover(cat, manifest)
        elif args.cmd == "next":
            batch = prepare(cat, manifest, args.model, args.size, read(args.seeds) if args.seeds else None, args.revision)
            print(directory() / batch / "request.json" if batch else "No eligible seeds pending.")
        elif args.cmd == "adopt":
            for run in args.runs:
                adopt(cat, manifest, run)
        elif args.cmd == "import":
            raw = ai.private_path(args.response).read_text()
            try:
                accept(cat, manifest, args.batch, raw)
            except (ValueError, KeyError):
                info = manifest["batches"].get(args.batch)
                if info and info["status"] in ("pending", "failed"):
                    info["status"] = "failed"
                    info["failures"] = info.get("failures", 0) + 1
                    ai.freeze(directory() / args.batch / ("rejected-" + ai.sha(raw.encode()) + ".json"), raw.encode())
                    checkpoint(cat, manifest)
                raise
        elif args.cmd == "build":
            from curated_graph import export
            print(json.dumps(export(cat, manifest)))
        print(json.dumps(checkpoint(cat, manifest)))


if __name__ == "__main__":
    main()
