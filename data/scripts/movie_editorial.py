"""Immutable local film judgments. IDs are resolved before acceptance; no service calls."""
import fcntl
import hashlib
import json
import sys

from movie_sources import LOCAL, read, save


def digest(payload):
    return hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False,
                                     separators=(",", ":")).encode()).hexdigest()


def receipts(local, directory="accepted"):
    result = []
    for path in sorted((local/"editorial"/directory).glob("*.json")):
        batch = read(path)
        if not isinstance(batch, dict) or digest(batch) != path.stem:
            raise ValueError("Editorial receipt checksum mismatch")
        result.append((path.stem, batch))
    return result


def apply(graph, batches):
    nodes = {n["id"]: n for n in graph["nodes"]}
    for fingerprint, batch in batches:
        if not isinstance(batch["model"], str) or not 1 <= len(batch["model"].strip()) <= 120 or not batch["sources"]:
            raise ValueError("Empty editorial receipt")
        for key, categories in batch["sources"].items():
            n = nodes[key]
            if n["curated"] or set(categories) != {"atmosphere", "discovery"}:
                raise ValueError("Already reviewed source or missing category: "+key)
            edges = {e["to"]: e for e in n["edges"]}
            for category, entries in categories.items():
                if isinstance(entries, str) and 15 <= len(entries) <= 500:
                    n["abstentions"][category] = entries
                    continue
                if not isinstance(entries, list) or not entries or len(entries) > 8:
                    raise ValueError("Missing recommendations or explicit abstention")
                seen = set()
                for rank, (target, why) in enumerate(entries, 1):
                    if target not in nodes or target == key or target in seen or not isinstance(why, str) or not 15 <= len(why.strip()) <= 500:
                        raise ValueError("Invalid editorial destination or explanation: "+key)
                    seen.add(target)
                    edge = edges.setdefault(target, dict(to=target, kind="curated", weight=0))
                    edge.setdefault("judgments", []).append(dict(category=category, rank=rank, explanation=why,
                        model=batch["model"], batch=fingerprint))
                    if edge["kind"] == "curated":
                        edge["weight"] = max(edge["weight"], 1/(1+rank))
            n["edges"] = sorted(edges.values(), key=lambda e: (-e["weight"], e["to"]))
            n["curated"] = True
    graph["provenance"]["completed"] = sum(n["curated"] for n in nodes.values())



def correct(graph, corrections):
    """A correction receipt references the immutable judgment it replaces."""
    nodes = {n["id"]: n for n in graph["nodes"]}
    for fingerprint, receipt in corrections:
        for edit in receipt["corrections"]:
            edges = nodes[edit["source"]]["edges"]
            edge = next((e for e in edges if e["to"] == edit["target"]), {})
            judgment = next((j for j in edge.get("judgments", []) if j["category"] == edit["category"]
                             and j["batch"] == edit["originalBatch"]), None)
            why = edit["explanation"]
            if (judgment is None or judgment["explanation"] != edit["previousExplanation"]
                    or not isinstance(why, str) or not 15 <= len(why.strip()) <= 500):
                raise ValueError("Correction does not match its original judgment")
            judgment.update(explanation=why, batch=fingerprint)


def accept_correction(local, correction):
    key = digest(correction)
    with (local/"sync.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        saved = receipts(local, "corrections")
        if key in dict(saved):
            return key
        originals = dict(receipts(local))
        seen = {(e["source"], e["target"], e["category"]) for _, r in saved for e in r["corrections"]}
        for edit in correction["corrections"]:
            identity = edit["source"], edit["target"], edit["category"]
            original = originals.get(edit["originalBatch"], {}).get("sources", {}).get(edit["source"], {})
            expected = [edit["target"], edit["previousExplanation"]]
            if (identity in seen or not isinstance(original.get(edit["category"]), list)
                    or expected not in original[edit["category"]]):
                raise ValueError("Expected an accepted local judgment")
            seen.add(identity)
        if not correction["corrections"]:
            raise ValueError("Empty correction")
        correct(read(local/"galaxy.json")["graph"], [(key, correction)])
        save(local/"editorial"/"corrections"/(key+".json"), correction)
    return key

def accept(local, batch):
    key = digest(batch)
    with (local/"sync.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        batches = receipts(local)
        if key in dict(batches):
            return key
        done = {i for _, b in batches for i in b["sources"]}
        if done.intersection(batch["sources"]):
            raise ValueError("Source was already accepted")
        graph = read(local/"galaxy.json")["graph"]
        apply(graph, [(key, batch)])
        save(local/"editorial"/"accepted"/(key+".json"), batch)
    return key


if __name__ == "__main__":
    if sys.argv[1:] == ["accept"]:
        print(accept(LOCAL, json.load(sys.stdin)))
    elif sys.argv[1:] == ["correct"]:
        print(accept_correction(LOCAL, json.load(sys.stdin)))
    elif sys.argv[1:] == ["remaining"]:
        done = {key for _, b in receipts(LOCAL) for key in b["sources"]}
        for n in read(LOCAL/"galaxy.json")["graph"]["nodes"]:
            if not n["curated"] and n["id"] not in done:
                print(n["id"], n["year"], n["title"], n["creator"], sep="\t")
    else:
        sys.exit("Use remaining, accept < batch.json or correct < correction.json")
