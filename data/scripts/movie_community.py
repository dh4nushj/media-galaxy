"""Item-to-item adjusted cosine on co-raters. Only aggregate evidence leaves this module."""
import sqlite3
from collections import Counter

import numpy as np
from scipy.sparse import csr_matrix

MIN_SHARED = 20
SHRINK = 40
MIN_SCORE = .22


def recommendations(path, external, nodes):
    # Only unique external film identities participate. Series and unresolved matches abstain.
    ids = sorted(n["id"] for n in nodes if n["film"]["format"] == "Film" and n["id"] in external)
    references = Counter(external.values())
    lookup = {external[i]: index for index, i in enumerate(ids) if references[external[i]] == 1}
    if not ids:
        return {}
    # Keep each user's latest rating per film. Their mean includes ratings outside the gallery.
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE r(u INTEGER,m TEXT,v INTEGER,t INTEGER,PRIMARY KEY(u,m)) WITHOUT ROWID")
    def rows():
        with path.open() as stream:
            for line in stream:
                u, m, v, t = line.strip().split("::")
                if 1 <= int(v) <= 10:
                    yield int(u), "tt"+m, int(v), int(t)
    db.executemany("INSERT INTO r VALUES (?,?,?,?) ON CONFLICT(u,m) DO UPDATE SET v=excluded.v,t=excluded.t WHERE excluded.t>=r.t", rows())
    means = dict(db.execute("SELECT u,avg(v) FROM r GROUP BY u HAVING count(*)>=5"))
    user_keys = {u: i for i, u in enumerate(sorted(means))}
    items, users, values = [], [], []
    for u, m, rating in db.execute("SELECT u,m,v FROM r"):
        index = lookup.get(m)
        if index is not None and u in means:
            items.append(index)
            users.append(user_keys[u])
            values.append(rating-means[u])
    db.close()
    shape = (len(ids), len(means))
    centered = csr_matrix((values, (items, users)), shape=shape)
    seen = centered.copy()
    seen.data[:] = 1
    squared = centered.power(2)
    nodes_by_id = {n["id"]: n for n in nodes}
    result = {}
    for start in range(0, len(ids), 96):
        chunk = slice(start, start+96)
        support = (seen[chunk] @ seen.T).toarray()
        cross = (centered[chunk] @ centered.T).toarray()
        norm = np.sqrt((squared[chunk] @ seen.T).toarray() * (seen[chunk] @ squared.T).toarray())
        cosine = np.divide(cross, norm, out=np.zeros_like(cross), where=norm>0).clip(-1, 1)
        score = cosine * support / (support + SHRINK)
        for offset, row in enumerate(score):
            i = start + offset
            existing = {e["to"] for e in nodes_by_id[ids[i]]["edges"]}
            possible = np.flatnonzero((support[offset] >= MIN_SHARED) & (row >= MIN_SCORE))
            best = sorted((j for j in possible if i != j and ids[j] not in existing),
                          key=lambda j: (-row[j], ids[j]))[:6]
            if best:
                result[ids[i]] = [dict(to=ids[j], kind="community", source="MovieTweetings",
                                      weight=round(float(row[j]), 8), shared=int(support[offset,j]),
                                      cosine=round(float(cosine[offset,j]), 8)) for j in best]
    return result
