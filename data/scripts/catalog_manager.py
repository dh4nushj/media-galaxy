"""One local manager request on stdin. Every operation uses fixed private paths."""
import json
import os
import re
import sys
import uuid

import ai_curator as ai
import catalog_curator as c
import catalog_import
import recommendation_edits as edits


def digest_field(body, key):
    value = body.get(key)
    if not isinstance(value, str) or not re.fullmatch(r"[a-f0-9]{64}", value):
        raise ValueError("Invalid " + key)
    return value


def batch_info(manifest, body):
    batch = digest_field(body, "batch")
    info = manifest["batches"].get(batch)
    if not info or info["status"] == "superseded":
        raise ValueError("Batch is unknown or outdated. Prepare a current request.")
    return batch


def exported_request(batch):
    if not batch:
        return {"batch": None}
    request = c.read(c.directory() / batch / "request.json")
    if c.fingerprint(request) != batch:
        raise ValueError("Frozen request failed its integrity check.")
    prompt = (request["instructions"] + "\nReturn only valid JSON. "
              "Copy the seed and target handles exactly. Each explanation must use at least five words. "
              "Write both categories for every seed. When uncertain give a reason in a string.\n" +
              ai.encode({"seeds": request["seeds"], "cards": request["cards"]}))
    return dict(batch=batch, request=request, prompt=prompt)


def status(cat, manifest, path):
    completed, _ = c.results(cat, manifest)
    pending = []
    for batch, info in manifest["batches"].items():
        if info["status"] in ("pending", "failed"):
            req = c.read(c.directory() / batch / "request.json")
            pending.append(dict(batch=batch, seeds=len(req["seeds"]), model=req["model"]))
    needed = [{k: cat.rows[rid][k] for k in ("id", "title", "creator", "album")}
              for rid in c.roster(cat) if rid not in completed]
    return dict(total=len(cat.rows), completed=len(completed), remaining=len(needed),
                ambiguous=len(cat.ambiguous), pending=pending, needsCuration=needed,
                appleConfigured=bool(os.environ.get("APPLE_MUSIC_DEVELOPER_TOKEN")),
                graphAvailable=path.exists())


def managed_graph(cat, manifest, path, history):
    """Apply saved edits immediately. Explicit builds recompute communities and geometry."""
    atlas = c.read(path)
    revisions = atlas["provenance"].get("userEditRevisions", {})
    changed = [s for s, events in history.items() if revisions.get(s) != c.fingerprint(events)]
    if changed:
        from curated_graph import judgments
        nodes = {n["id"]: n for n in atlas["nodes"]}
        picks, reasons = c.results(cat, manifest)
        for seed in changed:
            if seed not in nodes:
                raise ValueError("Rebuild the galaxy to include the newly edited recording.")
            node = nodes[seed]
            edges, abstentions = judgments(seed, picks, reasons, history, nodes)
            if any(edge["to"] not in nodes for edge in edges):
                raise ValueError("Rebuild the galaxy to include newly curated recordings.")
            node.update(curated=seed in picks, edges=edges, abstentions=abstentions)
            revisions[seed] = c.fingerprint(history[seed])
        atlas["provenance"].update(userEditRevisions=revisions,
                                   completed=sum(n["curated"] for n in nodes.values()))
        c.replace(path, atlas)
    return atlas


def dispatch(action, body):
    if not isinstance(body, dict):
        raise ValueError("Expected a JSON object.")
    with c.locked():
        library = c.directory() / "library.json"
        cat = c.load_catalog() if library.exists() or (ai.PRIVATE / "library.json").exists() else ai.Catalog([])
        if action == "recording-player":
            from recording_preview import resolve
            seed = body.get("seed")
            if not isinstance(seed, str) or seed not in cat.eligible:
                return {"song": None}
            return {"song": resolve(cat.rows[seed], body.get("country"))}
        manifest = c.state()
        before = c.fingerprint(manifest)
        c.recover(cat, manifest)
        if before != c.fingerprint(manifest):
            c.checkpoint(cat, manifest)
        path = ai.private_path(ai.PRIVATE / "curated.json")
        if action == "status":
            return status(cat, manifest, path)
        if action == "preview":
            result = catalog_import.preview(cat, body)
            staged = dict(catalog=cat.digest, additions=result.pop("additions"))
            preview_id = c.fingerprint(staged)
            c.replace(c.directory() / "import-preview.json", staged)
            return dict(result, previewId=preview_id)
        if action == "confirm":
            staged = c.read(c.directory() / "import-preview.json")
            if digest_field(body, "previewId") != c.fingerprint(staged):
                raise ValueError("The preview changed. Preview the import again.")
            if staged["catalog"] != cat.digest:
                if all(cat.rows.get(row["id"]) == row for row in staged["additions"]):
                    return dict(added=0, total=len(cat.rows))
                raise ValueError("The catalog changed. Preview the import again.")
            updated = catalog_import.merge(cat, staged["additions"])
            c.replace(library, {"recordings": list(updated.rows.values())})
            c.recover(updated, manifest)
            c.checkpoint(updated, manifest)
            return dict(added=len(updated.rows)-len(cat.rows), total=len(updated.rows))
        if action == "prepare":
            size, seeds = body.get("size", 12), body.get("seeds")
            if type(size) is not int or not 1 <= size <= 128:
                raise ValueError("Choose a batch size between 1 and 128.")
            if seeds is not None and (not isinstance(seeds, list) or not 1 <= len(seeds) <= 128
                                      or not all(isinstance(seed, str) for seed in seeds)):
                raise ValueError("Select between 1 and 128 recordings.")
            batch = c.prepare(cat, manifest, ai.bounded_text(body.get("model"), 120), size, seeds,
                              revision=uuid.uuid4().hex if seeds else None)
            c.checkpoint(cat, manifest)
            return exported_request(batch)
        if action in {"resume", "validate", "accept"}:
            batch = batch_info(manifest, body)
            if action == "resume":
                return exported_request(batch)
            raw = ai.bounded_text(body.get("raw"), 4_000_000)
            req = exported_request(batch)["request"]
            result = c.validate(cat, req, raw)
            if action == "accept":
                c.accept(cat, manifest, batch, raw)
                c.checkpoint(cat, manifest)
            return {k: len(v) for k, v in result.items()}
        if action == "build":
            from curated_graph import export
            return export(cat, manifest)
        history = edits.load()
        if action == "graph":
            if not path.exists():
                raise ValueError("Build your private galaxy first.")
            atlas = managed_graph(cat, manifest, path, history)
            for node in atlas["nodes"]:
                code = cat.rows.get(node["id"], {}).get("isrc")
                if code:
                    node["isrc"] = code
            return atlas
        if action in {"edits", "edit", "undo"}:
            seed = body.get("seed")
            if not isinstance(seed, str) or seed not in cat.rows:
                raise ValueError("Choose a recording in the catalog.")
            if action == "edits":
                return edits.state(history.get(seed, []))
            atlas = managed_graph(cat, manifest, path, history)
            nodes = {node["id"]: node for node in atlas["nodes"]}
            if seed not in nodes or (action == "edit" and body.get("target") not in nodes):
                raise ValueError("Rebuild the galaxy before editing new recordings.")
            operation = "undo" if action == "undo" else body.get("action")
            if action == "edit" and operation not in ("add", "remove", "restore"):
                raise ValueError("Invalid recommendation edit.")
            return edits.record(history, cat, seed, operation, body,
                                {edge["to"]: edge for edge in nodes[seed]["edges"]})
        raise ValueError("Unknown catalog action.")


if __name__ == "__main__":
    try:
        result = dispatch(sys.argv[1], ai.decode(sys.stdin.buffer.read()))
        print(ai.encode(dict(ok=True, result=result)))
    except (ValueError, KeyError, TypeError, RecursionError) as error:
        print(ai.encode(dict(ok=False, error=str(error)[:500])))
    except FileNotFoundError:
        print(json.dumps(dict(ok=False, error="A private catalog file is missing. Prepare or rebuild it first.")))
