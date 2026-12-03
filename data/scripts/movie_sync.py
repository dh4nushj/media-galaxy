"""Local movie catalog transactions. Run 'movie_sync.py sync' to resume the initial cohort."""
import argparse
import fcntl
import hashlib
import json
import base64
import random
import sys
from collections import Counter, defaultdict
from datetime import date, datetime, timezone

import movie_editorial
import movie_sources as source
from movie_sources import BASE, LOCAL, SOURCE, read, save
from movie_community import recommendations

STATE = LOCAL / "membership.json"
GRAPH = LOCAL / "galaxy.json"
PALETTE = ["#78beec", "#ed966e", "#c998f0", "#8fd9be", "#e78daf", "#efd182"]
GENRES = {"science fiction film":"Science fiction", "drama film":"Drama", "thriller film":"Thriller",
          "comedy film":"Comedy", "action film":"Action", "adventure film":"Adventure",
          "fantasy film":"Fantasy", "animated film":"Animation", "superhero film":"Superhero",
          "horror film":"Horror", "crime film":"Crime", "romance film":"Romance"}


def stamp():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def genres(f):
    return list(dict.fromkeys(GENRES.get(g, g.removesuffix(" film").capitalize()) for g in f["genres"]))


def rows(roster, body):
    mode = body.get("mode", "popular")
    if mode not in ("popular", "recent", "search", "rated", "rising"):
        raise ValueError("Unknown discovery mode")
    text = str(body.get("query", "")).casefold().strip()[:160]
    decade = str(body.get("decade", ""))
    if decade and (not decade.isdigit() or len(decade) != 4):
        raise ValueError("Choose a four-digit decade")
    floor = int(body.get("minSites", 5))
    candidates = []
    for f in roster["films"].values():
        if (text and text not in (f["title"]+" "+f.get("originalTitle","")).casefold() or
                decade and int(decade)//10 != f["year"]//10 or f["sites"] < floor or
                body.get("language") and body["language"] not in f["languages"] or
                body.get("genre") and body["genre"] not in genres(f)):
            continue
        if mode == "recent" and (date.today()-date.fromisoformat(f["released"])).days > 730:
            continue
        candidates.append(f)
    counts = roster.get("activity", {})
    def order(f):
        count, mean = counts.get(f["imdb"], [0,0])
        if mode == "recent":
            return (-f["year"], -int(f["released"].replace("-", "")), -f["sites"], f["id"])
        if mode == "rated":
            return (-(mean*count+7*50)/(count+50), -count, f["id"])
        return (-f["sites"], -count, f["id"])
    if mode == "rising":
        gains = roster.get("gains", {})
        return sorted((f for f in candidates if gains.get(f["id"], 0) > 0),
                      key=lambda f: (-gains[f["id"]], -f["sites"], f["id"]))
    if mode == "rated":
        candidates = [f for f in candidates if counts.get(f["imdb"], [0])[0] >= 30]
    return sorted(candidates, key=order)


def distribution(records, count):
    intl = [r for r in records if "English" not in r["languages"]]
    english = [r for r in records if "English" in r["languages"]]
    target = round(count*.22)
    chosen = intl[:target] + english[:count-min(target,len(intl))]
    selected = {f["id"] for f in chosen}
    return chosen + [r for r in records if r["id"] not in selected][:count-len(chosen)]


def make_graph(base, state, external, path):
    groups = {g["name"]: i for i,g in enumerate(base["groups"])}
    nodes = base["nodes"]
    curated = {n["id"] for n in nodes}
    references = Counter(external.values())
    for n in nodes:
        imdb = external.get(n["id"])
        if n["film"]["format"] == "Film" and imdb and references[imdb] == 1:
            n["film"]["imdb"] = imdb
    posters = read(LOCAL / "commons-posters.json", {})
    for key, f in sorted(state.items()):
        if key in curated:
            continue
        tags = genres(f)
        for g in tags:
            if g not in groups:
                groups[g] = len(groups)
                base["groups"].append({"name":g,"color":PALETTE[int(hashlib.sha256(g.encode()).hexdigest()[:6],16)%len(PALETTE)]})
        film = dict(format="Film", credits=f["credits"], countries=f["countries"], languages=f["languages"],
                    rating=f["rating"], ratingRegion=f["region"], imdb=f["imdb"])
        if key in posters:
            poster = posters[key]
            thumbnail = LOCAL/"posters"/(key+".jpg")
            if thumbnail.exists():
                raw = thumbnail.read_bytes()
                if hashlib.sha256(raw).hexdigest() == poster["sha256"]:
                    film["thumbnail"] = base64.b64encode(raw).decode("ascii")
                    film["posterCredit"] = poster["credit"]
                    film["commonsFile"] = poster["file"]
        for field in ("runtime","originalTitle"):
            if field in f:
                film[field] = f[field]
        nodes.append(dict(id=key, title=f["title"], creator=", ".join(f["credits"]), film=film,
                          year=f["year"], tags=tags, group=groups[tags[0]], popularity=None,
                          search=f["title"].casefold(), curated=False, abstentions={}, edges=[]))
    edges = recommendations(path, external | {k:f["imdb"] for k,f in state.items()}, nodes)
    # Keep curated coordinates. Stable 3D genre regions give sparse entries a home.
    # Nudge only imported entries toward the actual rating neighbors when supported.
    positions = {}
    for n in nodes:
        if n["id"] in curated:
            positions[n["id"]] = n["position"]
            continue
        center = random.Random(n["tags"][0])
        rng = random.Random(n["id"])
        positions[n["id"]] = [center.uniform(-62,62) + rng.gauss(0,32) for _ in range(3)]
    for n in nodes:
        new = edges.get(n["id"], [])
        if n["id"] not in curated:
            origin = positions[n["id"]]
            n["position"] = [round(.78*x+.22*sum(positions[e["to"]][a] for e in new)/len(new),4)
                             if new else round(x,4) for a,x in enumerate(origin)]
        n["edges"] = sorted(n["edges"]+new, key=lambda e:(-e["weight"],e["to"]))
    base.update(source="local-cinema")
    base["provenance"].update(dataset="Local movie catalog", license="Wikidata CC0; MovieTweetings MIT; original curation",
                              layout="Curated anchors, genre regions and rating neighbors")
    return base


def active_state():
    return read(STATE, {"films":{}, "version":0, "updated":None, "sourceDate":None})


def dataset():
    roster = read(SOURCE/"roster.json")
    if not roster:
        raise ValueError("Refresh the discovery index first.")
    return roster


def refresh():
    previous = read(SOURCE/"roster.json", {})
    roster = source.refresh()
    source.cache_posters()
    ratings = source.ratings_file()
    # One latest rating per user/title. Aggregate only, used for discovery sorting.
    latest = {}
    with ratings.open() as stream:
        for line in stream:
            u,m,r,t = line.strip().split("::")
            if 1 <= int(r) <= 10 and (int(t),int(r)) > latest.get((u,m), (0,0)):
                latest[u,m] = (int(t),int(r))
    agg = defaultdict(lambda:[0,0])
    for (_,m),(_,r) in latest.items():
        agg["tt"+m][0] += 1
        agg["tt"+m][1] += r
    if previous.get("date") == roster["date"]:
        roster["gains"] = previous.get("gains", {})
    else:
        older = previous.get("films", {})
        roster["gains"] = {k:f["sites"]-older[k]["sites"] for k,f in roster["films"].items() if k in older}
    roster["activity"] = {k:[n,round(total/n,5)] for k,(n,total) in agg.items()}
    save(SOURCE/"roster.json", roster)
    return {"available":len(roster["films"]), "date":roster["date"]}


def perform(action, body):
    state = active_state()
    base = read(BASE)
    seeds = {n["id"] for n in base["nodes"]}
    existing = seeds | state["films"].keys()
    # A new Wikidata item can claim an IMDb ID already assigned to a retained
    # member. Quarantine those proposals until the upstream identity is resolved.
    def eligible(roster):
        owners = defaultdict(set)
        for key, imdb in roster.get("external", {}).items():
            owners[imdb].add(key)
        for records in (state["films"], roster["films"]):
            for key, f in records.items():
                owners[f["imdb"]].add(key)
        return roster | {"films": {k:f for k,f in roster["films"].items() if len(owners[f["imdb"]]) == 1}}
    if action == "movie-status":
        r = eligible(read(SOURCE/"roster.json", {"films":{}, "date":None}))
        return dict(total=len(existing), available=len(r["films"]), date=r["date"], updated=state["updated"],
                    languages=sorted({x for f in r["films"].values() for x in f["languages"]}),
                    genres=sorted({x for f in r["films"].values() for x in genres(f)}))
    if action == "movie-refresh":
        return refresh()
    if action == "movie-graph" and not STATE.exists():
        return base
    roster = eligible(dataset())
    if action == "movie-preview":
        films = rows(roster, body)
        offset = max(0, int(body.get("offset",0)))
        return dict(date=roster["date"], total=len(films), items=[dict(id=f["id"], title=f["title"],year=f["year"],
                    creator=", ".join(f["credits"]), rating=f["region"]+" "+f["rating"], existing=f["id"] in existing)
                    for f in films[offset:offset+40]])
    if action == "sync":
        target = body["target"]
        if body.get("recent"):
            chosen = [f for f in rows(roster, {"mode":"recent"}) if f["id"] not in existing][:max(0,target-len(existing))]
        else:
            chosen = distribution([f for f in rows(roster,{}) if f["id"] not in existing],
                                  max(0,target-len(existing)))
    elif action == "movie-add":
        ids = body.get("ids")
        if (body.get("date") != roster["date"] or not isinstance(ids,list) or not 1 <= len(ids) <= 40
            or any(not isinstance(i,str) or i not in roster["films"] for i in ids)):
            raise ValueError("Preview the current batch and choose up to 40 titles.")
        chosen = [roster["films"][i] for i in ids if i not in existing]
    elif action in ("movie-build","movie-graph"):
        chosen = []
    else:
        raise ValueError("Unknown operation")
    if action in ("sync","movie-add","movie-build"):
        # Preserve membership across ranking changes and refresh known metadata.
        updated = {k:roster["films"].get(k,v) for k,v in state["films"].items()}
        updated.update({f["id"]:f for f in chosen})
        if updated != state["films"] or state["sourceDate"] != roster["date"]:
            state.update(films=updated, updated=stamp(), sourceDate=roster["date"],version=state["version"]+1)
            save(STATE,state)
    artifact = read(GRAPH)
    seed_hash = hashlib.sha256(BASE.read_bytes()).hexdigest()
    batches = movie_editorial.receipts(LOCAL)
    corrections = movie_editorial.receipts(LOCAL, "corrections")
    revision = [key for key, _ in batches + corrections]
    if (artifact and artifact.get("editorial", []) != revision or action == "movie-build" or not artifact or artifact.get("builder") != 2 or
            artifact["version"] != state["version"] or artifact["base"] != seed_hash):
        graph = make_graph(base,state["films"],roster["external"],source.ratings_file())
        movie_editorial.apply(graph, batches)
        movie_editorial.correct(graph, corrections)
        save(GRAPH, {"editorial":revision, "builder":2, "base":seed_hash, "version":state["version"], "graph":graph})
    else:
        graph = artifact["graph"]
    if action == "movie-graph":
        return graph
    return dict(total=len(graph["nodes"]), added=len({f["id"] for f in chosen}), updated=state["updated"])


def dispatch(action, body):
    if not isinstance(body,dict):
        raise ValueError("Expected a request object")
    LOCAL.mkdir(parents=True,exist_ok=True)
    with (LOCAL/"sync.lock").open("a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        try:
            if action=="sync":
                roster = read(SOURCE/"roster.json",{})
                if roster.get("date") != date.today().isoformat() or "activity" not in roster:
                    refresh()
            result = perform(action,body)
            if action not in ("movie-preview","movie-status","movie-graph"):
                save(LOCAL/"last-run.json",dict(action=action,at=stamp(),result=result))
            return result
        except Exception as e:
            save(LOCAL/"last-error.json",dict(action=action,at=stamp(),error=str(e)[:250]))
            raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["sync","movie-status","movie-preview","movie-refresh","movie-add","movie-build","movie-graph"])
    parser.add_argument("--target",type=int,default=4000)
    parser.add_argument("--recent", action="store_true", help="Add eligible recent releases up to the total target")
    args=parser.parse_args()
    try:
        body={"target":max(488,min(5000,args.target)), "recent":args.recent} if args.action=="sync" else json.load(sys.stdin)
        print(json.dumps({"ok":True,"result":dispatch(args.action,body)}, ensure_ascii=False))
    except Exception as e:
        print(json.dumps({"ok":False,"error":str(e)[:250]}))
        if args.action=="sync":
            raise SystemExit(1)
