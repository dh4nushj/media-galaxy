"""Local directed overrides. Replay the per-recording history over each generation of AI picks."""
from copy import deepcopy
from datetime import datetime, timezone
import uuid

import ai_curator as ai
import catalog_curator as c


def load():
    path = ai.private_path(c.directory() / "user-edits.json")
    return c.read(path)["history"] if path.exists() else {}


def effective(events):
    stack = []
    for event in events:
        if event["action"] == "undo":
            stack.pop()
        else:
            stack.append(event)
    removed, additions, hidden = set(), {}, {}
    for event in stack:
        target = event["target"]
        if event["action"] == "remove":
            removed.add(target)
            hidden[target] = event.get("judgments", [])
        elif event["action"] == "restore":
            removed.discard(target)
            for judgment in hidden.get(target, []):
                # Keep a personal restoration available if a later AI refresh drops the pair.
                key = target, judgment["category"]
                additions.setdefault(key, dict(event, fallback=True, prior=judgment,
                                               explanation="You restored this earlier recommendation."))
        else:
            additions[target, event["category"]] = event
    return removed, additions, bool(stack)


def state(events):
    removed, _, can_undo = effective(events)
    return dict(removed=sorted(removed), canUndo=can_undo, revision=c.fingerprint(events))


def record(history, cat, seed, operation, data, visible):
    events = history.get(seed, [])
    old = state(events)
    if old["revision"] != data.get("revision"):
        raise ValueError("These edits changed. Reopen the editor to see the latest version.")
    event = dict(action=operation, author="user", created=datetime.now(timezone.utc).isoformat(),
                 id=uuid.uuid4().hex)
    if operation == "undo":
        if not old["canUndo"]:
            raise ValueError("There are no edits to undo.")
    else:
        target = data.get("target")
        if target not in cat.rows or target == seed:
            raise ValueError("Choose a different recording in the catalog.")
        event["target"] = target
        if operation == "add":
            category = data.get("category")
            if category not in ai.CATEGORIES or target in old["removed"]:
                raise ValueError("Choose a category or restore the removed connection first.")
            explanation = data.get("explanation", "")
            if not isinstance(explanation, str) or len(explanation) > 500:
                raise ValueError("Keep the explanation within 500 characters.")
            event.update(category=category, explanation=explanation.strip())
        elif operation == "remove" and target in visible and target not in old["removed"]:
            event["judgments"] = visible[target]["judgments"]
        elif operation == "restore" and target in old["removed"]:
            pass
        else:
            raise ValueError("The selected connection is unavailable for this operation.")
    history[seed] = [*events, event]
    c.replace(c.directory() / "user-edits.json", dict(version=1, history=history))
    return state(history[seed])


def apply(edges, reasons, curated, events, ids):
    if not events:
        return edges, reasons
    removed, additions, _ = effective(events)
    targets = {edge["to"]: deepcopy(edge) for edge in edges if edge["to"] not in removed}
    for (target, category), event in additions.items():
        if target in removed or target not in ids:
            continue
        edge = targets.setdefault(target, dict(to=target, kind="curated", judgments=[]))
        prior = next((j for j in edge["judgments"] if j["category"] == category), None)
        if prior and event.get("fallback"):
            continue
        judgment = dict(category=category, rank=prior["rank"] if prior else float("inf"),
                        author="user", model="You", batch=c.fingerprint(event),
                        explanation=event["explanation"] or "Added to your recommendations.")
        if prior:
            edge["judgments"].remove(prior)
        edge["judgments"].append(judgment)
    reasons = dict(reasons)
    for category in ai.CATEGORIES:
        judgments = sorted((j for edge in targets.values() for j in edge["judgments"]
                            if j["category"] == category), key=lambda j: j["rank"])
        for rank, j in enumerate(judgments, 1):
            j["rank"] = rank
        if judgments:
            reasons.pop(category, None)
        elif curated and category not in reasons:
            reasons[category] = "You removed the recommendations in this category."
    for edge in targets.values():
        edge["weight"] = 1 / (1 + min(j["rank"] for j in edge["judgments"]))
    return sorted(targets.values(), key=lambda e: (-e["weight"], e["to"])), reasons
