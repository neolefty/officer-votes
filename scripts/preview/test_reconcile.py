"""Tests for the preview reconciler. Run: python3 -m unittest discover -s scripts/preview"""

import json
import re
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import reconcile
from reconcile import Config, write_caddy_block


class GateTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)

    def config(self, key: str) -> Config:
        path = self.dir / "demo.json"
        path.write_text(json.dumps({
            "project": "demo",
            "repo": "example/demo",
            "host_template": "{project}-pr-{pr}.preview.example.test",
            "port_base": 15000,
            "internal_port": 8080,
            "preview_key": key,
            "caddy_dir": str(self.dir),
            "state_dir": str(self.dir),
        }))
        return Config(str(path))

    def test_cookie_must_match_exactly(self):
        cfg = self.config("0123abcd")
        write_caddy_block(cfg, 7)
        block = cfg.caddy_file(7).read_text()
        pattern = re.search(r"header_regexp Cookie `(.*)`", block).group(1)

        for cookie in ("pp=0123abcd", "a=1; pp=0123abcd", "pp=0123abcd; b=2",
                       "a=1; pp=0123abcd; b=2", "pp=other; pp=0123abcd"):
            self.assertRegex(cookie, pattern)
        for cookie in ("", "pp=", "pp=other", "xpp=0123abcd", "a=1; xpp=0123abcd",
                       "pp=0123abcdextra", "a=pp=0123abcd"):
            self.assertNotRegex(cookie, pattern)

    def test_redirect_stays_on_the_preview_host(self):
        cfg = self.config("0123abcd")
        write_caddy_block(cfg, 7)
        self.assertIn("redir * https://demo-pr-7.preview.example.test{path}\n",
                      cfg.caddy_file(7).read_text())

    def test_rejects_keys_that_would_need_escaping(self):
        self.config("aZ09_-")
        for key in ("", "a b", "a&b", "a.b", "a;b", "a`b", "a{b}", "abc\n", "__é__"):
            with self.subTest(key=key), self.assertRaises(ValueError):
                self.config(key)

    def test_failed_clone_is_retried_on_the_next_run(self):
        cfg = self.config("0123abcd")
        with (mock.patch.object(reconcile, "open_prs",
                                return_value={7: {"sha": "a" * 40, "branch": "b"}}),
              mock.patch.object(reconcile, "running_previews", return_value={}),
              mock.patch.object(reconcile, "try_run", return_value=None),
              mock.patch.object(reconcile, "upsert_comment") as comment,
              self.assertRaises(SystemExit)):
            reconcile.reconcile(cfg)
        comment.assert_not_called()
        self.assertFalse((self.dir / "state.json").exists())


if __name__ == "__main__":
    unittest.main()
