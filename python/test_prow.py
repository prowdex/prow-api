"""Offline examples. No credentials or network access required."""

import io
import json
import os
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import Mock, patch

import prow

HERE = Path(__file__).parent
BOT = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa"
REVIEW = "https://app.prowdex.com/bots/new?type=grid-futures&from=" + BOT
FAKE = "fake-offline-credential"


def reply(payload, status=200):
    response = Mock(status=status)
    response.read.return_value = json.dumps(payload).encode()
    return response


class Examples(unittest.TestCase):
    def setUp(self):
        env = patch.dict(os.environ, {"PROW_API_KEY": FAKE})
        env.start()
        self.addCleanup(env.stop)
        transport = patch("prow.http.client.HTTPSConnection")
        self.connect = transport.start()
        self.addCleanup(transport.stop)
        self.conn = self.connect.return_value

    def run_cli(self, command, status=0):
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            code = prow.main(command)
        self.assertNotIn(FAKE, out.getvalue() + err.getvalue())
        self.assertEqual(code, status, err.getvalue())
        return json.loads(out.getvalue()) if out.getvalue() else None

    def test_reads(self):
        self.conn.getresponse.return_value = reply({"data": []})
        for command, path in [
            (["bots"], "/bots?limit=10"),
            (["bot", BOT], "/bots/" + BOT),
            (["orders", BOT], "/bots/" + BOT + "/orders?limit=10"),
            (["fills", BOT], "/bots/" + BOT + "/fills?limit=10"),
            (["markets", "--query", "BTC"], "/markets?limit=10&query=BTC"),
            (["predictions", "--query", "a & b"], "/predictions/markets?limit=10&query=a+%26+b"),
        ]:
            with self.subTest(path=path):
                self.run_cli(command)
                self.connect.assert_called_with("app.prowdex.com", timeout=15)
                method, target, data, headers = self.conn.request.call_args.args
                self.assertEqual((method, target, data), ("GET", "/api/v1" + path, None))
                self.assertEqual(headers["X-API-Key"], FAKE)

    def test_market_lists_use_public_get_routes(self):
        for args, path in [
            (["phoenix", "SO"], "/phoenix/markets?limit=10&query=SO"),
            (["gmtrade", "SOL", "--swap", "true", "--limit", "25"],
             "/gmtrade/markets?limit=25&query=SOL&swap=true"),
            (["--venue", "gmtrade", "--swap", "false"], "/gmtrade/markets?limit=10&swap=false"),
            (["grvt", "BTC"], "/grvt/markets?limit=10&query=BTC"),
            (["--venue", "grvt", "--query", "ETH", "--kind", "spot", "--cursor", "a+b="],
             "/grvt/markets?limit=10&query=ETH&cursor=a%2Bb%3D&kind=spot"),
            (["grvt", "--kind", "perp"], "/grvt/markets?limit=10&kind=perp"),
            (["--venue", "lighter", "--query", "BTC"], "/markets?limit=10&venue=lighter&query=BTC"),
        ]:
            with self.subTest(args=args):
                result = {"data": [], "count": 0, "next_cursor": None, "truncated": False}
                self.conn.getresponse.return_value = reply(result)
                self.assertEqual(self.run_cli(["markets", *args]), result)
                self.conn.request.assert_called_once_with(
                    "GET", "/api/v1" + path, None,
                    {"Accept": "application/json", "X-API-Key": FAKE})
                self.conn.request.reset_mock()

    def test_market_filters_rejected_before_connection(self):
        for args in [
            ["phoenix", "SOL/PERP"], ["phoenix", "--kind", "spot"], ["grvt", "--swap", "true"],
            ["gmtrade", "--limit", "26"], ["grvt", "--cursor", "x" * 121],
            ["grvt", "BTC", "--query", "ETH"], ["gmtrade", "--venue", "aster"],
            ["grvt", "x" * 25], ["aster", "x" * 21], ["--query", FAKE],
        ]:
            with self.subTest(args=args):
                self.run_cli(["markets", *args], 1)
        self.connect.assert_not_called()

    def test_market_symbol_prefix_boundary(self):
        self.conn.getresponse.return_value = reply({"data": []})
        for venue in ("phoenix", "gmtrade", "grvt"):
            with self.subTest(venue=venue):
                self.run_cli(["markets", venue, "X" * 24])
                self.assertEqual(self.conn.request.call_args.args[1],
                                 "/api/v1/" + venue + "/markets?limit=10&query=" + "X" * 24)

    def test_template(self):
        self.conn.getresponse.return_value = reply({"example": {"type": "dca"}})
        config = self.run_cli(["template", "dca", "--venue", "aster", "--market", "BTC"])
        self.assertEqual(config["draft"], {"type": "dca"})
        self.assertEqual(config["market"], "BTC")

    def test_validation_only(self):
        self.conn.getresponse.return_value = reply({"valid": True, "errors": []})
        for strategy in prow.TYPES:
            result = self.run_cli(["config", str(HERE / (strategy + ".json"))])
            self.assertTrue(result["validation"]["valid"])
            self.assertNotIn("confirm_url", result)
        self.assertEqual(self.conn.request.call_count, 2)
        for call in self.conn.request.call_args_list:
            self.assertEqual(call.args[:2], ("POST", "/api/v1/bot-config/validate"))

    def test_draft_requires_both_options(self):
        self.run_cli(["config", "grid.json", "--save-draft"], 1)
        self.run_cli(["config", "grid.json", "--client-id", "trial-001"], 1)
        self.run_cli(["config", "grid.json", "--save-draft", "--client-id", "bad"], 1)
        self.connect.assert_not_called()

    def test_invalid_config_never_saved(self):
        self.conn.getresponse.return_value = reply({"valid": False, "errors": ["stale"]})
        result = self.run_cli(["config", str(HERE / "grid.json"), "--save-draft",
                               "--client-id", "trial-001"], 2)
        self.assertFalse(result["validation"]["valid"])
        self.conn.request.assert_called_once()

    def test_save_validated_config(self):
        self.conn.getresponse.side_effect = [
            reply({"valid": True, "errors": []}),
            reply({"status": "active", "scopes": ["read", "bots:control"]}),
            reply({"status": "draft", "started": False, "bot_id": BOT, "confirm_url": REVIEW,
                   "created": True, "valid": True, "errors": []}),
        ]
        result = self.run_cli(["config", str(HERE / "grid.json"), "--save-draft",
                               "--client-id", "trial-001"])
        self.assertEqual(result["confirm_url"], REVIEW)
        check, access, save = self.conn.request.call_args_list
        self.assertEqual(access.args[:2], ("GET", "/api/v1/key"))
        self.assertEqual(save.args[:2], ("POST", "/api/v1/bots/drafts"))
        self.assertEqual(save.args[2], check.args[2])
        self.assertNotIn("client_id", json.loads(save.args[2]))
        self.assertEqual(save.args[3]["Idempotency-Key"], "trial-001")

    def test_bad_validation_or_scope_prevents_saving(self):
        for validation, access, status in [
            ({"valid": True, "errors": {}}, None, 2),
            ({"valid": True}, None, 2),
            ({"valid": True, "errors": []}, {"status": "active", "scopes": ["read"]}, 1),
            ({"valid": True, "errors": []}, {"status": "active", "scopes": "bots:control"}, 1),
        ]:
            self.conn.getresponse.side_effect = [reply(validation), reply(access)]
            self.run_cli(["config", str(HERE / "grid.json"), "--save-draft",
                          "--client-id", "trial-001"], status)
        self.assertNotIn("/api/v1/bots/drafts", [call.args[1] for call in self.conn.request.call_args_list])

    def test_unexpected_links(self):
        for url in [REVIEW.replace("https:", "http:"), REVIEW.replace(".com", ".com.evil.test"),
                    REVIEW.replace(".com", ".com@evil.test"), REVIEW + "&redirect=evil",
                    REVIEW.replace(BOT, "other"), REVIEW.replace("/bots/new", "/other")]:
            with self.assertRaises(prow.Problem):
                prow.review_url(dict(confirm_url=url, bot_id=BOT, started=False, status="draft"))

    def test_no_redirect_or_error_echo(self):
        self.conn.getresponse.return_value = reply({"error": FAKE}, 307)
        self.run_cli(["bots"], 1)
        self.connect.assert_called_once()
        self.conn.request.assert_called_once()

    def test_no_secret_echo(self):
        self.conn.getresponse.return_value = reply({"untrusted_text": FAKE})
        self.run_cli(["markets"], 1)

    def test_key_stays_out_of_errors_and_queries(self):
        self.run_cli(["--key", FAKE], 1)
        self.run_cli(["predictions", "--query", FAKE], 1)
        self.run_cli(["template", "grid", "--venue", "aster", "--market", FAKE], 1)
        self.connect.assert_not_called()

    def test_invalid_market_rejected_locally(self):
        self.run_cli(["template", "grid", "--venue", "aster", "--market", "B?TC"], 1)
        self.connect.assert_not_called()

    def test_config_ambiguity_and_credentials(self):
        for field in [b'"investment": 100, "investment": 200', b'"api_key": "example"']:
            data = (b'{"market":"BTC","venue":"aster","draft":{"type":"grid",'
                    + field + b'}}')
            with patch.object(Path, "open", return_value=io.BytesIO(data)):
                self.run_cli(["config", "example.json"], 1)
        self.connect.assert_not_called()

    def test_bad_path_and_missing_key(self):
        self.run_cli(["bot", "../orders"], 1)
        os.environ.pop("PROW_API_KEY")
        self.run_cli(["bots"], 1)
        self.connect.assert_not_called()


if __name__ == "__main__":
    unittest.main()
