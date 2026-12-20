"""Small Prow command line examples. The only write is an unstarted draft."""

import argparse
import http.client
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit

HOST = "app.prowdex.com"
BASE = "/api/v1"
BOT_ID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
MARKET = re.compile(r"[A-Za-z0-9@:._/-]{1,30}")
CLIENT_ID = re.compile(r"[A-Za-z0-9_-]{8,80}")
VENUES = ("hyperliquid", "aster")
MARKET_PATHS = {"phoenix": "/phoenix/markets", "gmtrade": "/gmtrade/markets",
                "grvt": "/grvt/markets"}
MARKET_VENUES = VENUES + ("lighter",) + tuple(MARKET_PATHS)
TYPES = ("grid", "dca")


class Problem(Exception):
    """Only fixed, non-sensitive messages may be displayed."""


def demand(condition, message):
    if not condition:
        raise Problem(message)


def request(path, *, query=None, body=None, client_id=None):
    """Use a new HTTPS connection to the fixed API host. Never follow redirects."""
    key = os.environ.get("PROW_API_KEY", "")
    demand(re.fullmatch(r"[!-~]+", key), "Set PROW_API_KEY to a valid API key.")
    headers = {"Accept": "application/json", "X-API-Key": key}
    data = None
    if body is not None:
        demand(path in ("/bot-config/validate", "/bots/drafts"), "Unsupported write.")
        data = json.dumps(body, allow_nan=False, sort_keys=True).encode()
        demand(key.encode() not in data, "Keep PROW_API_KEY out of settings.")
        headers["Content-Type"] = "application/json"
    if path == "/bots/drafts":
        demand(data and CLIENT_ID.fullmatch(client_id or ""), "A client ID is required.")
        headers["Idempotency-Key"] = client_id
    target = BASE + path
    if query:
        target += "?" + urlencode(query)
    connection = http.client.HTTPSConnection(HOST, timeout=15)
    try:
        connection.request("GET" if data is None else "POST", target, data, headers)
        response = connection.getresponse()
        demand(200 <= response.status < 300, f"API returned HTTP {response.status}.")
        raw = response.read(2_000_001)
        demand(len(raw) <= 2_000_000, "Response too large.")
        result = json.loads(raw)
        demand(isinstance(result, dict), "Expected a JSON object.")
        demand(key not in json.dumps(result, ensure_ascii=False), "Sensitive response withheld.")
        return result
    finally:
        connection.close()


def config_object(pairs):
    """Reject ambiguous settings and accidental credentials before any request."""
    result = {}
    for name, value in pairs:
        demand(name not in result, "Duplicate field in config.")
        normalized = re.sub("[^a-z]", "", name.lower())
        demand(normalized not in {"key", "apikey", "prowapikey", "privatekey", "secret",
                                  "token", "authorization", "password", "seedphrase"},
               "Remove credential fields from the config.")
        result[name] = value
    return result


def load_config(filename):
    with Path(filename).open("rb") as source:
        raw = source.read(65537)
    demand(len(raw) <= 65536, "Config exceeds 64 KiB.")
    config = json.loads(raw, object_pairs_hook=config_object)
    fields = {"venue", "kind", "market", "draft", "account_id"}
    demand(isinstance(config, dict) and config.keys() <= fields, "Unexpected config fields.")
    demand(config.get("venue") in VENUES, "Choose hyperliquid or aster.")
    demand(config.get("kind", "perp") in ("perp", "spot"), "Choose perp or spot.")
    demand(MARKET.fullmatch(config.get("market", "")), "Invalid market.")
    if "account_id" in config:
        demand(BOT_ID.fullmatch(config["account_id"]), "Invalid account_id.")
    draft = config.get("draft")
    demand(isinstance(draft, dict) and draft.get("type") in TYPES, "Choose grid or dca.")
    return config


def review_url(result):
    demand(result.get("status") == "draft" and result.get("started") is False,
           "Could not verify an unstarted draft.")
    link = result.get("confirm_url")
    demand(isinstance(link, str) and re.fullmatch(r"[!-~]+", link), "Invalid review URL.")
    url = urlsplit(link)
    demand(url.scheme == "https" and url.netloc == HOST and url.path == "/bots/new"
           and not url.fragment and "\\" not in link, "Unexpected review URL.")
    fields = parse_qs(url.query, strict_parsing=True, keep_blank_values=True)
    bot = result.get("bot_id")
    demand(isinstance(bot, str) and BOT_ID.fullmatch(bot) and fields.get("from") == [bot]
           and fields.keys() <= {"type", "from"}, "Unexpected draft reference.")
    if "type" in fields:
        demand(len(fields["type"]) == 1 and re.fullmatch(r"[a-z0-9-]+", fields["type"][0]),
               "Unexpected draft type.")
    return link


def parse_args(argv):
    # argparse may echo invalid arguments. An accidentally pasted key must also
    # stay out of query strings and template output.
    argv = sys.argv[1:] if argv is None else argv
    key = os.environ.get("PROW_API_KEY")
    demand(not key or all(key not in arg for arg in argv), "Keep PROW_API_KEY out of arguments.")
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    commands = parser.add_subparsers(dest="action", required=True)
    for name in ("bots", "bot", "orders", "fills", "markets", "predictions", "template", "config"):
        cmd = commands.add_parser(name, allow_abbrev=False)
        if name in ("bot", "orders", "fills"):
            cmd.add_argument("bot_id")
        if name in ("bots", "orders", "fills", "markets", "predictions"):
            cap = {"bots": 20, "predictions": 25}.get(name, 50)
            cmd.add_argument("--limit", type=int, default=10, choices=range(1, cap + 1), metavar="N")
            cmd.add_argument("--cursor")
        if name == "bots":
            cmd.add_argument("--status", choices=["running", "history"])
        if name in ("markets", "predictions"):
            cmd.add_argument("--query")
        if name == "markets":
            cmd.add_argument("source", nargs="?", choices=MARKET_VENUES, metavar="VENUE",
                             help=", ".join(MARKET_VENUES))
            cmd.add_argument("symbol", nargs="?", metavar="PREFIX", help="Symbol prefix, e.g. BTC")
            cmd.add_argument("--venue", choices=MARKET_VENUES)
            cmd.add_argument("--kind", choices=("spot", "perp"), help="GRVT instrument type")
            cmd.add_argument("--swap", choices=("true", "false"), help="GMTrade direct swap support")
        if name == "template":
            cmd.add_argument("strategy", choices=TYPES)
            cmd.add_argument("--venue", required=True, choices=VENUES)
            cmd.add_argument("--market", required=True)
            cmd.add_argument("--kind", choices=("perp", "spot"), default="perp")
        if name == "config":
            cmd.add_argument("filename")
            cmd.add_argument("--save-draft", action="store_true")
            cmd.add_argument("--client-id")
    return parser.parse_args(argv)


def markets(args):
    demand(not (args.source and args.venue), "Specify the venue only once.")
    demand(args.symbol is None or args.query is None, "Specify the symbol prefix only once.")
    venue = args.source or args.venue
    symbol = args.symbol if args.symbol is not None else args.query
    path = MARKET_PATHS.get(venue, "/markets")
    query = {"limit": args.limit}
    if path == "/markets" and venue:
        query["venue"] = venue
    if symbol is not None:
        pattern = r"[A-Za-z0-9]{1,20}" if path == "/markets" else r"[A-Za-z0-9]{1,24}"
        demand(re.fullmatch(pattern, symbol), "Invalid market query.")
        query["query"] = symbol
    if args.cursor is not None:
        demand(len(args.cursor) <= 120, "Cursor exceeds 120 characters.")
        query["cursor"] = args.cursor
    if venue == "gmtrade":
        demand(args.limit <= 25, "GMTrade returns up to 25 pools per page.")
    if args.swap is not None:
        demand(venue == "gmtrade", "--swap is only available for GMTrade.")
        query["swap"] = args.swap
    if args.kind is not None:
        demand(venue == "grvt", "--kind is only available for GRVT.")
        query["kind"] = args.kind
    return request(path, query=query)


def execute(args):
    action = args.action
    if action == "markets":
        return markets(args), 0
    if action == "config":
        if args.save_draft:
            demand(CLIENT_ID.fullmatch(args.client_id or ""),
                   "Saving requires --client-id with 8 to 80 letters, digits, underscores or hyphens.")
        else:
            demand(args.client_id is None, "--client-id is only for --save-draft.")
        config = load_config(args.filename)
        checked = request("/bot-config/validate", body=config)
        report = {"validation": checked}
        if checked.get("valid") is not True or checked.get("errors") != []:
            return report, 2
        if args.save_draft:
            access = request("/key")
            scopes = access.get("scopes")
            demand(access.get("status") == "active" and isinstance(scopes, list)
                   and "bots:control" in scopes, "Saving requires an active bots:control key.")
            result = request("/bots/drafts", body=config, client_id=args.client_id)
            demand(result.get("valid") is True and result.get("errors") == []
                   and isinstance(result.get("created"), bool), "Check the draft status in Prow.")
            report["created"] = result["created"]
            report["confirm_url"] = review_url(result)
        return report, 0
    if action == "template":
        demand(MARKET.fullmatch(args.market), "Invalid market.")
        context = {"venue": args.venue, "kind": args.kind, "market": args.market}
        result = request("/bot-types/" + args.strategy, query=context)
        draft = result.get("example")
        demand(isinstance(draft, dict) and draft.get("type") == args.strategy,
               "No matching example available.")
        return {**context, "draft": draft}, 0

    query = {k: v for k, v in vars(args).items()
             if k not in ("action", "bot_id") and v is not None}
    demand(len(query.get("cursor", "")) <= 120, "Cursor exceeds 120 characters.")
    if action in ("bot", "orders", "fills"):
        demand(BOT_ID.fullmatch(args.bot_id), "Expected a lowercase bot UUID.")
        path = "/bots/" + args.bot_id
        if action != "bot":
            path += "/" + action
    else:
        path = {"predictions": "/predictions/markets", "bots": "/bots"}[action]
        if "query" in query:
            demand(len(args.query) <= 60, "Prediction query exceeds 60 characters.")
    return request(path, query=query), 0


def main(argv=None):
    try:
        result, status = execute(parse_args(argv))
        print(json.dumps(result, allow_nan=False, indent=2))
        return status
    except Problem as exc:
        print(exc, file=sys.stderr)
    except (ValueError, TypeError, RecursionError, OSError, http.client.HTTPException):
        print("Check the input file, API response and network connection.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
