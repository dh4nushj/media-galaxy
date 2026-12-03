"""Offline HTTP and restart checks using invented data only."""
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import URLError

from music_archive import fetch, load_archive


class CacheTests(unittest.TestCase):
    def test_retry_then_resume_only_missing_tables(self):
        content = b"fictional test table"
        digest = hashlib.sha256(content).hexdigest()
        with tempfile.TemporaryDirectory() as tmp, patch("music_archive.HASHES", {"one": digest, "two": digest}), patch("music_archive.time.sleep"), patch("music_archive.urlopen") as get:
            cache = Path(tmp)
            (cache / "one").write_bytes(content)
            get.side_effect = [URLError("unavailable"), io.BytesIO(content)]
            fetch(cache)
            fetch(cache)
            self.assertEqual(get.call_count, 2)
            for call in get.call_args_list:
                self.assertTrue(call.args[0].full_url.endswith("/two"))
            self.assertEqual((cache / "two").read_bytes(), content)

    def test_checksum_failure_never_installs_the_response(self):
        with tempfile.TemporaryDirectory() as tmp, patch("music_archive.HASHES", {"one": "invalid"}), patch("music_archive.time.sleep"), patch("music_archive.urlopen", return_value=io.BytesIO(b"changed")):
            cache = Path(tmp)
            with self.assertRaisesRegex(ValueError, "Unexpected contents"):
                fetch(cache)
            self.assertFalse((cache / "one").exists())

    def test_normalized_checkpoint_is_bound_to_output_and_recipe(self):
        invented = {"nodes": [], "stats": {"comparisonRows": 0}}
        with tempfile.TemporaryDirectory() as tmp, patch("music_archive.fetch"), patch("music_archive.normalize", return_value=invented) as normalize:
            cache = Path(tmp)
            self.assertEqual(load_archive(cache), invented)
            self.assertEqual(load_archive(cache), invented)
            normalize.assert_called_once()
            (cache / "normalized.json").write_text(json.dumps({"changed": True}))
            self.assertEqual(load_archive(cache), invented)
            self.assertEqual(normalize.call_count, 2)
