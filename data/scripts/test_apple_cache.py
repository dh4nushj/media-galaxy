"""Invented source responses, injected network, temporary cache."""
from io import BytesIO
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from apple_enrich import Cache, MB


class Response(BytesIO):
    headers = {}


class PrivateCacheTests(unittest.TestCase):
    def test_resume_and_budget(self):
        with tempfile.TemporaryDirectory() as tmp, patch("apple_enrich.PRIVATE",Path(tmp)), patch("apple_enrich.time.sleep"), patch("apple_enrich.urlopen") as get:
            get.side_effect = [HTTPError(MB,503,"busy",{},None), Response(b'{"count":0,"recordings":[]}')]
            cache = Cache(True,"example.invalid",limit=1)
            expected = cache.get(MB,{"query":"invented"})
            self.assertEqual(expected["count"],0)
            self.assertIsNone(cache.get(MB,{"query":"second"}))
            offline = Cache(False,"")
            self.assertEqual(offline.get(MB,{"query":"invented"}),expected)
            self.assertEqual(get.call_count,2)

    def test_defers_service_on_long_retry_after(self):
        with tempfile.TemporaryDirectory() as tmp, patch("apple_enrich.PRIVATE",Path(tmp)), patch("apple_enrich.time.sleep"), patch("apple_enrich.urlopen") as get:
            get.side_effect = HTTPError(MB,429,"limited",{"Retry-After":"600"},None)
            cache=Cache(True,"example.invalid")
            self.assertIsNone(cache.get(MB,{}))
            self.assertIsNone(cache.get(MB,{"query":"next"}))
            get.assert_called_once()
