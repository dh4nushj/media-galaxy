"""Build private observed and hybrid atlases. All exports use a field allowlist."""
from collections import Counter, defaultdict
import hashlib
import json
import math
import os

import networkx as nx
import numpy as np
from scipy.spatial.distance import cdist

from apple_import import PRIVATE
from apple_enrich import norm
from music_archive import CACHE, HASHES, ROOT, identity, rows, write_json
from music_layout import layout

FAMILIES = {
    "Rock": ["rock", "classic rock", "hard rock"],
    "Progressive rock":["prog rock","progressive rock"],
    "Alternative / indie":["alternative rock","indie rock","indie pop"],
    "Metal":["metal","heavy metal","thrash metal","death metal","black metal","metalcore"],
    "Pop":["pop","synth-pop","pop rock"], "Hip-hop":["hip hop","hip-hop","rap","trap"],
    "R&B / Soul":["r&b","soul","rhythm and blues","neo soul"],
    "Jazz":["jazz","jazz fusion","bebop"], "Funk":["funk"], "Disco":["disco"],
    "Electronic / dance":["electronic","electronica","dance","house","techno","trance","edm"],
    "Punk":["punk","punk rock","pop punk"], "Folk":["folk","folk rock"],
    "Psychedelic":["psychedelic rock","psychedelic pop","psychedelia"],
}
COLORS = ["#ffa16e","#b699ff","#73c9df","#98acde","#f693c7","#f6bd69","#de92f3",
          "#8bdfd2","#f3b490","#b7a3ff","#74ccfc","#ff92a6","#d8c693","#e699d5","#a4bdde"]
OBS = "MagnaTagATune comparison votes"
INF = "AcousticBrainz low-level descriptors v1"


def observed(tracks):
    result=defaultdict(list)
    path=CACHE/"clip_info_final.csv"
    if not path.exists():
        return result,"crosswalk unavailable"
    if hashlib.sha256(path.read_bytes()).hexdigest()!=HASHES[path.name]:
        raise ValueError("Unrecognized comparison metadata revision")
    cross=defaultdict(set)
    for row in rows(path):
        cross[tuple(norm(row[k]) for k in ("artist","title","album"))].add(identity(row))
    local=defaultdict(list)
    for t in tracks:
        key=tuple(norm(t[k]) for k in ("creator","title","album"))
        matches=cross.get(key,set())
        if all(key) and len(matches)==1:
            local[next(iter(matches))].append(t["id"])
    ids={m:v[0] for m,v in local.items() if len(v)==1}
    catalog=json.loads((ROOT/"public/data/music-real.json").read_bytes())
    for n in catalog["nodes"]:
        if n["id"] in ids:
            for e in n["edges"]:
                if e["to"] in ids:
                    result[ids[n["id"]]].append({**e,"to":ids[e["to"]],"kind":"observed","source":OBS})
    return result,"unique exact artist/title/album in pinned archive"


def inferred(tracks, matches, features):
    # Withhold duplicated recording matches and tiny or degenerate reference sets.
    counts=Counter(m.get("mbid") for m in matches.values())
    items=[]
    for t in tracks:
        m=matches.get(t["id"],{})
        mbid=m.get("mbid")
        if mbid in features and counts[mbid]==1:
            items.append((t,m,features[mbid]))
    if len(items)<20:
        return {}
    matrix=np.array([v for _,_,v in items],dtype=float)
    if matrix.shape!=(len(items),6) or not np.isfinite(matrix).all():
        raise ValueError("Invalid acoustic input vectors")
    median=np.median(matrix,axis=0)
    iqr=np.quantile(matrix,.75,axis=0)-np.quantile(matrix,.25,axis=0)
    if np.any(iqr < 1e-8):
        return {}
    normalized=(matrix-median)/iqr
    distances=cdist(normalized,normalized)/math.sqrt(matrix.shape[1])
    result=defaultdict(list)
    for i,(t,m,_) in enumerate(items):
        artists=set(m["artistIds"])
        for j in np.argsort(distances[i],kind="stable"):
            distance=float(distances[i,j])
            if distance>.55 or len(result[t["id"]])>=5:
                break
            target,other,_=items[j]
            credits=set(other["artistIds"])
            if not credits or not artists.isdisjoint(credits) or i==j:
                continue
            artists.update(credits)
            result[t["id"]].append({"to":target["id"], "weight":math.exp(-distance),
                                    "kind":"inferred","source":INF,"distance":distance})
    return result


def catalog_positions(n):
    """A serpentine 3D catalog index. Adjacent shelf entries follow alphabetic order."""
    if n==0:
        return np.empty((0,3))
    side=math.ceil(n**(1/3)-1e-10)
    points=[]
    for idx in range(n):
        z,offset=divmod(idx,side*side)
        y,x=divmod(offset,side)
        points.append([x if (y+z)%2==0 else side-1-x, y if z%2==0 else side-1-y,z])
    points=np.array(points,dtype=float)
    points-=points.mean(axis=0)
    return points*(84/max(1,np.linalg.norm(points,axis=1).max()))


def outer_shelves(n):
    """Index isolates on symmetric lattice shelves outside the evidence-backed core."""
    radius = max(3, math.ceil((n / 2.5)**(1/3)))
    while True:
        points = [(x,y,z) for z in range(-radius,radius+1) for y in range(-radius,radius+1)
                  for x in range(-radius,radius+1) if (.62*radius)**2 <= x*x+y*y+z*z <= radius**2]
        if len(points)>=n:
            break
        radius+=1
    # Remove excess cells evenly throughout the alphabetic index.
    points.sort(key=lambda p:(p[2], p[1] if p[2]%2 else -p[1], p[0] if (p[1]+p[2])%2 else -p[0]))
    return np.array([points[(i*len(points))//n] for i in range(n)])*(84/radius)


def balanced(points):
    centered=points-points.mean(axis=0)
    _,scales,axes=np.linalg.svd(centered,full_matrices=False)
    factors=np.sqrt(scales.max()/np.maximum(scales,.01*scales.max()))
    updated=((centered@axes.T)*np.minimum(factors,2))@axes
    return np.round(updated*84/max(1.,np.linalg.norm(updated,axis=1).max()),4)


def geometry(g,keys):
    supported=[i for i in g if g.degree(i)]
    isolates=sorted(nx.isolates(g),key=keys.__getitem__)
    coords=np.zeros((len(g),3))
    trials={}
    if supported:
        mapping={k:i for i,k in enumerate(supported)}
        graph=nx.Graph()
        graph.add_nodes_from(range(len(supported)))
        for a,b,d in g.edges(data=True):
            i,j=mapping[a],mapping[b]
            graph.add_edge(i,j,weight=max(d["weight"],graph.get_edge_data(i,j,{}).get("weight",0)))
        truth=nx.relabel_nodes(g.subgraph(supported),mapping)
        candidates={}
        for method in (["hierarchical","umap"] if len(graph)>=12 else ["hierarchical"]):
            points=layout(graph,method)
            repeat=layout(graph,method)
            for label,xyz,again in [(method,points,repeat),(method+" balanced",balanced(points),balanced(repeat))]:
                candidates[label]=xyz
                trials[label]=spatial(truth,xyz)
                trials[label]["repeatMaxDelta"]=float(np.abs(again-xyz).max())
        method=max(trials,key=lambda k:(min(trials[k]["varianceShares"])>=.16,trials[k]["recall5"]+trials[k]["recall10"]))
        coords[supported]=candidates[method]
    else:
        method="alphabetical shelves"
    if isolates:
        coords[isolates]=catalog_positions(len(isolates))
        if supported:
            coords[supported]*=.50
            coords[isolates]=outer_shelves(len(isolates))
            method+=" + alphabetical shelves"
    return np.round(coords,4),method,trials


def spatial(g,points):
    if not len(points):
        return {"varianceShares":[], "recall5":None,"recall10":None}
    distances=cdist(points,points)
    np.fill_diagonal(distances,np.inf)
    rank=np.argsort(distances,axis=1,kind="stable")
    variance=np.linalg.svd(points-points.mean(axis=0),compute_uv=False)**2
    out={"varianceShares":(variance/variance.sum()).tolist() if variance.sum() else []}
    for k in (5,10):
        scores=[]
        for i in g:
            targets=sorted(g[i],key=lambda j:(-g[i][j]["weight"],j))[:k]
            if targets:
                scores.append(len(set(rank[i,:k]) & set(targets))/len(targets))
        out[f"recall{k}"]=float(np.mean(scores)) if scores else None
    # Median nearest distance to a node in another weak component.
    for component in nx.weakly_connected_components(g):
        idx=list(component)
        distances[np.ix_(idx,idx)]=np.inf
    gaps=distances.min(axis=1)
    out["medianNearestOtherComponent"]=float(np.median(gaps)) if np.isfinite(gaps).all() else None
    return out


def build(tracks,matches,obs,candidates,mode):
    nodes=[]
    idx={t["id"]:i for i,t in enumerate(tracks)}
    g=nx.DiGraph()
    g.add_nodes_from(range(len(tracks)))
    keys=[]
    genres=Counter()
    decades=Counter()
    groups=list(FAMILIES)+["Genre unknown"]
    for i,t in enumerate(tracks):
        m=matches.get(t["id"],{})
        tags=m.get("tags",[])
        families=list(dict.fromkeys(k for tag in tags for k,terms in FAMILIES.items() if tag in terms))
        genres.update(families)
        year=m.get("year")
        if year:
            decades[year//10*10]+=1
        edges={e["to"]:e for e in obs.get(t["id"],[])}
        if mode=="hybrid":
            for e in candidates.get(t["id"],[]):
                edges.setdefault(e["to"],e)
        ranked=sorted(edges.values(),key=lambda e:(-e["weight"],e["to"]))
        for e in ranked:
            g.add_edge(i,idx[e["to"]],**e)
        nodes.append({"id":t["id"],"title":t["title"],"creator":t["creator"],"album":t["album"],
                      "year":year,"group":groups.index(families[0]) if families else len(FAMILIES),
                      "tags":tags,"popularity":None,"search":norm(t["title"]+" "+t["creator"]),"edges":ranked})
        keys.append(tuple(norm(t[k]) for k in ("creator","album","title"))+(t["id"],))
    points,method,trials=geometry(g,keys)
    for n,p in zip(nodes,points):
        n["position"]=p.tolist()
    components=list(nx.weakly_connected_components(g))
    degrees=[g.out_degree(i) for i in g]
    n=len(g)
    scores=defaultdict(list)
    for _,_,edge in g.edges(data=True):
        scores[edge["kind"]].append(edge["weight"])
    stats={"nodes":n,"edges":{k:len(scores[k]) for k in ("observed","inferred")},
           "degreeHistogram":dict(Counter(degrees)),"weakComponents":len(components),
           "strongComponents":nx.number_strongly_connected_components(g),
           "largestWeak":max(map(len,components),default=0),
           "reachableOrderedPairFraction":sum(len(nx.descendants(g,i)) for i in g)/(n*(n-1)) if n>1 else 0,
           "fiveNeighborFraction":sum(d>=5 for d in degrees)/n if n else 0,
           "scoreMinMedianMax":{k:np.quantile(v,[0,.5,1]).tolist() for k,v in scores.items() if v},
           "decades":{d:decades[d] for d in sorted(set(range(1960,2030,10))|set(decades))},
           "genreCoverage":{k:genres[k] for k in FAMILIES},"unknownYear":n-sum(decades.values()),
           "unknownGenre":sum(x["group"]==len(FAMILIES) for x in nodes),
           "geometry":spatial(g,points),"connectedNodeTrials":trials,"layout":method}
    stats["lowerQuartileCoverage"]={}
    for field in ("decades","genreCoverage"):
        counts=stats[field]
        cutoff=float(np.quantile(list(counts.values()),.25))
        stats["lowerQuartileCoverage"][field]={k:v for k,v in counts.items() if v<=cutoff}
    return {"version":1,"medium":"music","source":"apple-private",
            "provenance":{"dataset":"Local Apple library","version":"1","license":"Private preview",
                          "layout":method,"mode":mode,
                          "sources":[{"name":"Apple CSV","fields":["title","creator","album"],"rights":"private"},
                                     {"name":"MusicBrainz","fields":["year","identity"],"license":"CC0-1.0"},
                                     {"name":"MusicBrainz","fields":["tags"],"license":"CC-BY-NC-SA-3.0"},
                                     {"name":"AcousticBrainz","fields":["acoustic distance"],"license":"CC0-1.0"},
                                     {"name":"MagnaTagATune","fields":["comparison votes"],"license":"CC-BY-NC-SA-3.0"}]},
            "groups":[dict(name=k,color=c) for k,c in zip(groups,COLORS)],"nodes":nodes},stats


def main():
    lib=json.loads((PRIVATE/"library.json").read_bytes())
    path=PRIVATE/"enrichment.json"
    info=json.loads(path.read_bytes()) if path.exists() else {}
    if info and info["inputSha256"]!=lib["inputSha256"]:
        raise ValueError("Input changed. Rebuild enrichment from cache first.")
    tracks=lib["recordings"]
    matches=info.get("matches",{})
    features=info.get("features",{})
    obs,status=observed(tracks)
    candidates=inferred(tracks,matches,features)
    status_counts=Counter(matches.get(t["id"],{}).get("status","unresolved") for t in tracks)
    comparable=[]
    for t in tracks:
        observed_targets={e["to"] for e in obs.get(t["id"],[])}
        if observed_targets and candidates.get(t["id"]):
            top={e["to"] for e in candidates[t["id"]][:5]}
            comparable.append(len(top & observed_targets)/len(observed_targets))
    report={"matchStatus":dict(status_counts), "overlapEvaluation":{"anchors":len(comparable),
            "observedRecallInInferredTop5":float(np.mean(comparable)) if comparable else None},"import":lib["statistics"],"observedCrosswalk":status,"matched":sum(m["status"]=="matched" for m in matches.values()),"acousticVectors":len(features)}
    for mode in ("observed","hybrid"):
        catalog,report[mode]=build(tracks,matches,obs,candidates,mode)
        write_json(PRIVATE/(mode+".json"),catalog)
    write_json(PRIVATE/"report.json",report)
    print(json.dumps(report))


if __name__=="__main__":
    for name in ("NUMBA_NUM_THREADS","OMP_NUM_THREADS","OPENBLAS_NUM_THREADS"):
        os.environ[name]="1"
    main()
