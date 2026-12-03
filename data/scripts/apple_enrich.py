"""Cache MusicBrainz recording queries and AcousticBrainz measurements privately."""
import argparse
from collections import Counter
from datetime import datetime, timezone
import json
import math
import os
import re
import time
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import Request, urlopen
from uuid import UUID

from apple_import import PRIVATE, clean, digest, isrc
from music_archive import write_json

FEATURES = ("rhythm.bpm", "rhythm.onset_rate", "rhythm.danceability", "lowlevel.average_loudness",
            "lowlevel.dynamic_complexity", "tonal.chords_changes_rate")
MB = "https://musicbrainz.org/ws/2/recording/"
AB = "https://acousticbrainz.org/api/v1/low-level"


def norm(s):
    return clean(s).casefold()


def match(track, candidates):
    """Never break a recording identity tie by API search score."""
    eligible = {}
    for row in candidates:
        try:
            mbid = str(UUID(row["id"]))
            credits = row["artist-credit"]
            artist = "".join((c.get("name") or c["artist"]["name"]) + c.get("joinphrase","") for c in credits)
            releases = {norm(r["title"]) for r in row.get("releases", [])}
            if norm(track["creator"]) != norm(artist) or norm(track["title"]) != norm(row["title"]):
                continue
            album = bool(track["album"] and norm(track["album"]) in releases)
            if track["isrc"]:
                if track["isrc"] not in {isrc(s) for s in row.get("isrcs", [])}:
                    continue
            elif not album:
                continue
            eligible[mbid] = (album, row)
        except (ValueError, KeyError, TypeError, AttributeError):
            continue
    if len(eligible) > 1:
        backed = {k:v for k,v in eligible.items() if v[0]}
        if backed:
            eligible = backed
    if len(eligible) != 1:
        return {"status":"ambiguous" if eligible else "unresolved"}
    mbid, (album, row) = next(iter(eligible.items()))
    date = row.get("first-release-date","")
    year = int(date[:4]) if isinstance(date,str) and re.fullmatch(r"[1-9][0-9]{3}(?:-[0-9]{2}){0,2}", date) else None
    scores = {}
    for tag in row.get("tags",[]) or []:
        if not isinstance(tag, dict) or not isinstance(tag.get("name"), str):
            continue
        count = str(tag.get("count", ""))
        if count.isdecimal() and int(count)>0:
            scores[norm(tag["name"])] = int(count)
    tags = sorted(scores, key=lambda label: (-scores[label], label))
    try:
        artists = [str(UUID(c["artist"]["id"])) for c in row["artist-credit"]]
    except (KeyError, ValueError, TypeError, AttributeError):
        return {"status":"unresolved"}
    return {"status":"matched", "mbid":mbid, "year":year, "tags":tags,
            "basis":"ISRC + artist + title" if track["isrc"] else "artist + title + album",
            "albumConfirmed":album, "artistIds":artists}


def vector(doc):
    try:
        values = [float(doc[a][b]) for a,b in (k.split(".") for k in FEATURES)]
        if all(math.isfinite(x) and x>=0 for x in values) and values[0]>0:
            return [math.log2(values[0]), *values[1:]]
    except (TypeError, ValueError, KeyError):
        pass
    return None


class Cache:
    def __init__(self, online, contact, limit=None, directory=None):
        self.directory = directory if directory is not None else PRIVATE/"responses"
        self.online = online
        self.contact = contact
        self.limit = limit
        self.next_request = 0.
        self.new = 0
        self.blocked = {}

    def get(self, base, params, *, expect_rows=False):
        url = base + "?" + urlencode(params)
        path = self.directory/(digest(url)+".json")
        if path.exists():
            return json.loads(path.read_bytes())["response"]
        if not self.online or base in self.blocked or (self.limit is not None and self.new >= self.limit):
            return None
        for attempt in range(3):
            time.sleep(max(0, self.next_request - time.monotonic()))
            self.next_request = time.monotonic()+2.5
            request = Request(url, headers={"User-Agent":f"MediaGalaxy/0.3 ({self.contact})","Accept":"application/json"})
            try:
                with urlopen(request, timeout=30) as resp:
                    if resp.headers.get("X-RateLimit-Remaining") == "0":
                        self.next_request = max(self.next_request,time.monotonic()+int(resp.headers.get("X-RateLimit-Reset-In","10")))
                    body = resp.read(16*1024*1024+1)
                if len(body)>16*1024*1024:
                    raise ValueError("Response exceeded size bound")
                doc = json.loads(body)
                valid = isinstance(doc, list) if expect_rows else isinstance(doc, dict) and "error" not in doc
                if not valid or (base==MB and not isinstance(doc.get("recordings"),list)):
                    raise ValueError("Malformed source response")
                write_json(path, {"url":url, "retrieved":datetime.now(timezone.utc).isoformat(), "response":doc})
                self.new+=1
                return doc
            except (HTTPError, URLError, TimeoutError) as err:
                code = getattr(err,"code",0)
                delay = 5*2**attempt
                if isinstance(err,HTTPError):
                    err.close()
                    retry = err.headers.get("Retry-After")
                    if retry:
                        if not retry.isdigit() or int(retry)>90:
                            self.blocked[base] = "retry later"
                            return None
                        delay=max(delay,int(retry))
                if attempt==2 or code and code not in (429,500,502,503,504):
                    self.blocked[base] = f"HTTP {code or 'network'}"
                    return None
                self.next_request = max(self.next_request,time.monotonic()+delay)


def batches(items,size):
    for i in range(0,len(items),size):
        yield items[i:i+size]


def search(cache,query):
    rows=[]
    for offset in range(0,1000,100):
        page=cache.get(MB,dict(query=query,fmt="json",limit=100,offset=offset))
        if page is None:
            return None
        rows.extend(page["recordings"])
        if len(rows)>=int(page["count"]):
            return rows
        if not page["recordings"]:
            break
    return None  # Never accept a match from an incomplete candidate set.


def enrich(tracks,cache):
    selected=sorted(tracks,key=lambda t:t["id"])
    matches={}
    codes=sorted({t["isrc"] for t in selected if t["isrc"]})
    for batch in batches(codes,20):
        rows=search(cache," OR ".join("isrc:"+code for code in batch))
        for t in selected:
            if t["isrc"] in batch:
                matches[t["id"]]=match(t,rows) if rows is not None else {"status":"uncached"}
    # Use metadata fallback only for recordings lacking usable ISRCs.
    def quoted(v):
        return '"'+v.replace('\\','\\\\').replace('"','\\"')+'"'
    for t in selected:
        if not t["isrc"] and t["album"]:
            rows=search(cache," AND ".join(f"{field}:{quoted(t[key])}" for field,key in
                                            [("recording","title"),("artist","creator"),("release","album")]))
            matches[t["id"]]=match(t,rows) if rows is not None else {"status":"uncached"}
    mbids=sorted({m["mbid"] for m in matches.values() if m["status"]=="matched"})
    acoustic={}
    # Hydrate individual submissions (including confirmed misses) from complete
    # cached batches even when newly matched MBIDs change future batch boundaries.
    known = set()
    desired = set(mbids)
    for path in sorted((PRIVATE/"responses").glob("*.json")):
        record = json.loads(path.read_bytes())
        if not record["url"].startswith(AB+"?"):
            continue
        params = parse_qs(urlsplit(record["url"]).query)
        if params.get("features") != [";".join(FEATURES)]:
            continue
        for mbid in desired.intersection(params["recording_ids"][0].split(";")):
            known.add(mbid)
            values = vector(record["response"].get(mbid,{}).get("0",{}))
            if values:
                acoustic[mbid]=values
    for batch in batches(sorted(desired-known),25):
        doc=cache.get(AB,dict(recording_ids=";".join(batch),features=";".join(FEATURES)))
        for mbid in batch:
            values=vector((doc or {}).get(mbid,{}).get("0",{}))
            if values:
                acoustic[mbid]=values
    return matches,acoustic


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--online",action="store_true")
    parser.add_argument("--limit",type=int,help="maximum newly cached responses in this run")
    args=parser.parse_args()
    contact=os.getenv("MUSICBRAINZ_CONTACT","")
    if args.online and not contact:
        parser.error("Set MUSICBRAINZ_CONTACT to your approved maintainer contact URL or email")
    lib=json.loads((PRIVATE/"library.json").read_bytes())
    cache=Cache(args.online,contact,args.limit)
    matches,features=enrich(lib["recordings"],cache)
    write_json(PRIVATE/"enrichment.json", {"inputSha256":lib["inputSha256"], "matches":matches, "features":features})
    print(dict(Counter(m["status"] for m in matches.values())), "acoustic vectors",len(features),"new requests",cache.new, "deferred sources",cache.blocked)


if __name__=="__main__":
    main()
