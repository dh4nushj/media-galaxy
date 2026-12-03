"""Catalog import tests use invented metadata. Provider fixtures remain offline."""
import csv
import io
import json
from unittest import TestCase
from unittest.mock import patch

from ai_curator import Catalog
import catalog_import as ci


def as_csv(entries):
    stream = io.StringIO(newline="")
    writer = csv.DictWriter(stream, fieldnames=["title", "creator", "album", "isrc", "appleId"])
    writer.writeheader()
    writer.writerows(entries)
    return stream.getvalue()


def card(i):
    return dict(title=f"Example track {i}", creator="Example artist", album=f"Example album {i % 3}",
                isrc=f"USAAA24{i:05d}", appleId=str(8000000 + i))


def resource(row, **changes):
    return dict(type="songs", id=row["appleId"],
                attributes=dict(name=row["title"], artistName=row["creator"], albumName=row["album"],
                                isrc=row["isrc"], playParams=dict(id=row["appleId"], kind="song")), **changes)


class ImportTests(TestCase):
    def setUp(self):
        self.cat = Catalog([ci.recording(card(1))])
        self.url = "https://music.apple.com/in/playlist/clouds/pl.u-example?l=en"
        self.path = "/v1/catalog/in/playlists/pl.u-example/tracks"

    def test_apple_pagination_snapshot_and_independent_metadata(self):
        rows = [card(i) for i in range(1, 5)]
        pages = {
            self.path: dict(data=[resource(rows[0]), resource(dict(rows[1], album="Storefront release"))],
                            next=self.path + "?offset=2"),
            self.path + "?offset=2": dict(data=[resource(rows[1]), resource(rows[2]),
                                               None, dict(type="music-videos"), dict(type="songs", id="432")]),
        }
        calls = []
        def fetch(path, deadline, remaining):
            calls.append(path)
            return pages[path], len(json.dumps(pages[path]))
        result = ci.preview(self.cat, dict(kind="url", url=self.url, text=as_csv([rows[1], rows[3]])), fetch)
        self.assertEqual(calls, list(pages))
        self.assertEqual(result["counts"], dict(new=1, existing=1, duplicate=1, skipped=4, conflict=0))
        self.assertEqual(result["additions"], [ci.recording(rows[1])])
        self.assertNotIn("Storefront release", str(result["additions"]))

    def test_storefront_entry_without_playback_parameters(self):
        song = resource(card(2))
        del song["attributes"]["playParams"]
        result = ci.preview(self.cat, dict(kind="url", url=self.url, text=as_csv([card(2)])),
                            lambda *_: (dict(data=[song]), 300))
        self.assertEqual(result["rows"][0]["title"], card(2)["title"])
        self.assertEqual(result["counts"]["skipped"], 1)
        self.assertFalse(result["additions"])

    def test_malformed_pagination_and_incomplete_page_fail_whole_preview(self):
        for next_link in [self.path, self.path + "?offset=foo", "https://music.apple.com/playlist",
                          self.path.replace("/in/", "/us/") + "?offset=1"]:
            with self.subTest(next_link=next_link), self.assertRaises(ValueError):
                ci.preview(self.cat, dict(kind="url", url=self.url),
                           lambda *_: (dict(data=[resource(card(2))], next=next_link), 400))
        with self.assertRaisesRegex(ValueError, "size limit"):
            ci.preview(self.cat, dict(kind="url", url=self.url),
                       lambda *_: (dict(data=[], next=self.path + "?offset=1"), ci.MAX_LOOKUP_BYTES))

    def test_urls_and_credentials(self):
        self.assertEqual(ci.apple_route("https://music.apple.com/gb/album/song/12345?i=432&ls=1"),
                         "/v1/catalog/gb/songs/432")
        self.assertEqual(ci.apple_route("https://music.apple.com/us/song/412"),
                         "/v1/catalog/us/songs/412")
        with patch.dict("os.environ", {}, clear=True), self.assertRaisesRegex(ValueError, "developer token"):
            ci.preview(self.cat, dict(kind="url", url=self.url))
        for url in ["file:/music", "https://music.apple.com:88/in/playlist/pl.xx",
                    "https://music.apple.com/in/album/no-id", "https://music.apple.com/in/album/333?i=4&i=5",
                    "https://music.apple.com/library/playlist/p.example", "https://open.spotify.com/playlist/abc"]:
            with self.subTest(url=url), self.assertRaises(ValueError):
                ci.apple_route(url)

    def test_single_local_song_needs_no_token(self):
        def no_network(*_):
            self.fail("Local song lookup made a provider request.")
        for i, status in [(1, "existing"), (2, "new")]:
            url = "https://music.apple.com/jp/song/" + card(i)["appleId"]
            result = ci.preview(self.cat, dict(kind="url", url=url, text=as_csv([card(2)])), no_network)
            self.assertEqual(result["rows"][0]["status"], status)

    def test_normalization_existing_identity_preserved_and_conflict(self):
        old = ci.recording(card(1))
        alternate = dict(card(1), album="Second release", appleId="9900000")
        repeated = dict(alternate, title="  Example   track 1  ")
        different = dict(card(1), isrc="USAAA2500033")
        same_id_other_artist = dict(card(1), creator="Another artist")
        result = ci.preview(self.cat, dict(kind="csv", text=as_csv([alternate, repeated, different, same_id_other_artist])))
        self.assertEqual(result["counts"], dict(new=0, existing=1, duplicate=1, conflict=2, skipped=0))
        self.assertEqual(ci.merge(self.cat, result["additions"]).rows[old["id"]], old)

    def test_legacy_csv_incomplete_bad_id_and_malformed(self):
        text = "\ufeffTrack name,Artist name,Album,Apple - id,Playlist names\r\n" + (
            '"Ocean, Again",An Artist,First,12345,private name\nMissing,,Next,33,private\nWrong,An Artist,Next,nope,private')
        result = ci.preview(self.cat, dict(kind="csv", text=text))
        self.assertEqual(result["counts"]["new"], 1)
        self.assertEqual(result["counts"]["skipped"], 2)
        self.assertNotIn("private name", str(result))
        for bad in ["title,title\na,b", 'title,artist\n"unclosed,a', "title,artist\na,b,c"]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                ci.preview(self.cat, dict(kind="csv", text=bad))
        result = ci.preview(self.cat, dict(kind="manual", title="New title", creator="New credit"))
        self.assertEqual(result["counts"]["new"], 1)
        result = ci.preview(self.cat, dict(kind="manual", title="Example track 1", creator="Example artist"))
        self.assertEqual(result["counts"]["conflict"], 1)

    def test_apple_desktop_text_and_aliases_preserve_frozen_metadata(self):
        original = ci.recording(dict(title="Tall Glass", creator="Invented Artist", album="Set A"))
        cat = Catalog([original])
        text = ("Name\tArtist\tAlbum\tISRC\tLocation\r"
                "Tall Glass\tInvented Artist\tSet A\tUSAAA2400001\tprivate path\r"
                "Tall Glass\tInvented Artist\tSet B\tUSAAA2400001\tprivate path\r"
                "Tall Glass\tInvented Artist\tSet A\tUSAAA2499999\tprivate path\r")
        result = ci.preview(cat, dict(kind="csv", text=text))
        self.assertEqual([r["status"] for r in result["rows"]], ["existing", "duplicate", "conflict"])
        self.assertNotIn("private path", str(result))
        self.assertFalse(original["isrc"])
        result = ci.preview(cat, dict(kind="manual", title="Tall Glass", creator="Invented Artist",
                                      album="Set B", isrc="USAAA2400001"))
        self.assertEqual(result["counts"]["conflict"], 1)

    def test_large_playlist_paginates_across_seven_hundred_new_songs(self):
        tracks = [card(i) for i in range(701)]
        cat = Catalog([ci.recording(tracks[0])])
        calls = []
        def fetch(path, deadline, remaining):
            offset = int(path.rsplit("=", 1)[1]) if "?" in path else 0
            calls.append(offset)
            page = dict(data=[resource(row) for row in tracks[offset:offset+100]])
            if offset + 100 < len(tracks):
                page["next"] = self.path + "?offset=" + str(offset + 100)
            return page, len(json.dumps(page))
        result = ci.preview(cat, dict(kind="url", url=self.url, text=as_csv(tracks)), fetch)
        self.assertEqual(len(calls), 8)
        self.assertEqual(result["counts"], dict(new=700, existing=1, skipped=0, conflict=0, duplicate=0))

    def test_two_playlists_expand_to_2000_deterministically(self):
        cat = Catalog([ci.recording(card(i)) for i in range(1300)])
        before = dict(cat.rows)
        first = as_csv(card(i) for i in range(1200, 1800))
        second = as_csv(card(i) for i in range(1750, 2000))
        result = ci.preview(cat, dict(kind="csv", text=first))
        updated = ci.merge(cat, result["additions"])
        self.assertEqual(result["counts"]["existing"], 100)
        result = ci.preview(updated, dict(kind="csv", text=second))
        final = ci.merge(updated, result["additions"])
        self.assertEqual(result["counts"]["existing"], 50)
        self.assertEqual(len(final.rows), 2000)
        self.assertTrue(all(final.rows[rid] == row for rid, row in before.items()))
        self.assertEqual(final.digest, Catalog([ci.recording(card(i)) for i in reversed(range(2000))]).digest)
        self.assertFalse(ci.preview(final, dict(kind="csv", text=first))["additions"])

    def test_public_album_uses_independent_cards_and_reports_partial_results(self):
        mbid = "e0000000-0000-4000-8000-000000000001"
        url = "https://music.apple.com/in/album/fixture/210"
        songs = [dict(kind="song", trackId=i, collectionId=210, discNumber=1, trackNumber=i,
                      trackName=f"Fixture {i}", artistName="Singer", collectionName="Store edition",
                      trackTimeMillis=20000, artworkUrl100="never store this") for i in [1, 2]]
        release = dict(id=mbid, title="Independent edition", media=[dict(position=1, tracks=[
            dict(position=i, length=length, title=f"Fixture {i}", **{"artist-credit":[dict(name="Singer")]})
            for i, length in [(1, 19990), (2, 26000)]])])
        def fetch(link):
            if link.startswith("https://itunes.apple.com/lookup?"):
                self.assertIn("country=IN", link)
                if "entity=song" not in link:
                    return dict(results=songs[:1])
                return dict(results=[dict(wrapperType="collection", collectionId=210, trackCount=3), *songs])
            if "/url?" in link:
                return dict(urls=[dict(resource="https://music.apple.com/in/album/210",
                    relations=[{"target-type":"release", "release":{"id":mbid}}])])
            self.assertIn("/release/" + mbid, link)
            return release
        result = ci.preview(self.cat, dict(kind="url", url=url), public_fetch=fetch)
        self.assertIn("2 songs for 3", result["notice"])
        self.assertEqual(result["counts"]["skipped"], 1)
        row, = result["additions"]
        self.assertEqual(row["album"], "Independent edition")
        self.assertEqual(row["metadataSource"]["releaseId"], mbid)
        self.assertNotIn("artwork", str(row))
        for link in ["https://music.apple.com/in/song/1", url+"?i=1"]:
            single = ci.preview(self.cat, dict(kind="url",url=link), public_fetch=fetch)
            self.assertEqual(single["additions"], [row])
        self.assertEqual(ci.preview(ci.merge(self.cat,[row]),dict(kind="url",url=url),public_fetch=fetch)
                         ["counts"]["existing"], 1)

    def test_public_lookup_does_not_accept_store_only_metadata(self):
        song = dict(kind="song", trackId=111, collectionId=222, trackName="Imaginary song",
                    artistName="Invented artist", collectionName="Fiction", trackNumber=1, discNumber=1)
        def fetch(url):
            if "itunes.apple.com" in url:
                return dict(results=[song])
            raise ValueError("Remote service unavailable")
        response = ci.preview(self.cat, dict(kind="url", url="https://music.apple.com/in/song/111"),
                              public_fetch=fetch)
        self.assertEqual(response["counts"]["skipped"], 1)
        self.assertFalse(response["additions"])
        self.assertIn("unavailable", response["notice"])

    def test_truncated_official_playlist_is_not_presented_as_complete(self):
        with self.assertRaisesRegex(ValueError, "1 of 2"):
            ci.preview(self.cat, dict(kind="url", url=self.url), lambda *_: (
                dict(meta=dict(total=2),data=[resource(card(1))]), 100))
