import unittest
from recording_preview import resolve


class Preview(unittest.TestCase):
    def test_release_identity_and_availability(self):
        row = dict(title="Imaginary Song", creator="Invented Band", album="North", appleIds=["123"], isrc="XXABC2600001")
        song = dict(trackName="imaginary song", artistName="Invented Band", collectionName="North",
                    trackId=123, kind="song", trackExplicitness="notExplicit", previewUrl="fixture")
        def match(rows, card=row):
            return resolve(card, "in", lambda _: {"results": rows})
        self.assertEqual(match([song]), "123")
        for patch in [dict(trackId=234), dict(collectionName="North Deluxe"), dict(artistName="Cover Band"),
                      dict(isrc="XXABC2600002"), dict(trackExplicitness="explicit"), dict(previewUrl=None)]:
            self.assertIsNone(match([song | patch]))
        card = row | dict(appleIds=[], isrc="")
        self.assertEqual(match([song], card), "123")
        self.assertIsNone(match([song, song | dict(trackId=124)], card))
        self.assertIsNone(match([song], row | dict(appleIds=[])))
        with self.assertRaises(ValueError):
            resolve(row, "invalid-country", lambda _: self.fail())
