"""Is this simulator the one a ladder runs? Rules change only in a release, so comparing the
release and the rules hash with the ladder's GET /api answers it.

Without asking anyone, the simulator also notices when what a ladder already sent you was played
on other rules: a live match's hello (through `Basic`, `ScriptEncoder` or `check_hello`) and the
replays `download_replays` fetches. It warns (`OutdatedSimulatorWarning`) once per rules table, and
once per engine version when a hello names another engine (the engine can change while the rules
stay the same)."""

from __future__ import annotations

import json
import os
import urllib.request
import warnings
from typing import Any

PUBLIC_LADDER = "https://victrisarena.com"


class OutdatedSimulatorWarning(UserWarning):
    """A ladder plays on other rules (or runs another release) than this simulator."""


def ladder_url(server: str | None = None) -> str:
    """The ladder to compare with: `server`, else $ARENA_SERVER, else the public ladder."""
    return (server or os.environ.get("ARENA_SERVER") or PUBLIC_LADDER).rstrip("/")


def check(server: str | None = None, source: str | None = None) -> dict[str, Any]:
    """Compares this simulator with the ladder at `server` (default: $ARENA_SERVER, else the public
    ladder). Returns `current` (True when they match), both sides' versions, and `update`: the
    command that installs the ladder's package."""
    from ._core import Simulator

    ours = Simulator(source=source).versions()
    # A hosted ladder sits behind Cloudflare, which refuses Python's default user agent.
    req = urllib.request.Request(f"{ladder_url(server)}/api", headers={"User-Agent": f"arena-sim/{ours['release']}"})
    with urllib.request.urlopen(req, timeout=15) as res:
        api = json.load(res)
    theirs = api["versions"]
    # Each game both sides know must have the same rules (a ladder from before games lists none).
    games = [g for g in ours.get("games", {}) if g in theirs.get("games", {})]
    current = (
        ours["release"] == theirs.get("release")
        and ours["rules_hash"] == theirs.get("rules_hash")
        and all(ours["games"][g]["rules_hash"] == theirs["games"][g]["rules_hash"] for g in games)
    )
    return {"current": current, "simulator": ours, "ladder": theirs, "update": f"pip install {api['simulator']['python']}"}


def rules_note(r: dict[str, Any]) -> str:
    """Whether an out-of-date simulator (`r`, from `check`) still plays the ladder's game."""
    ours, theirs = r["simulator"], r["ladder"]
    if ours["rules_hash"] == theirs.get("rules_hash"):
        return f"The rules are the same ({ours['rules']}), so matches still play as they do on the ladder."
    return f"The rules changed ({ours['rules']} → {theirs.get('rules')}): matches here no longer play as they do on the ladder."


_ctx: Any = None
# by rules table: whether it is this simulator's game (warned about once)
_seen: dict[str, bool] = {}
# by engine version: whether it is this simulator's engine (warned about once)
_engines: dict[str, bool] = {}

# Limits are the ladder's live operational settings, which it writes into each match's rules: they
# change without a release and don't change the game, so the comparison leaves them out. Each game
# is compared with this simulator's rules for that game (rules.game; none means Duel).
_SAME_GAME = """
function __sameGame(text) {
  var rules = JSON.parse(text), game = rules.game || "duel";
  var shipped = Object.prototype.hasOwnProperty.call(ArenaSim.GAMES, game) ? ArenaSim.GAMES[game].rules : null;
  return JSON.stringify({
    same: shipped !== null && ArenaSim.rulesHash(Object.assign({}, rules, { limits: shipped.limits })) === ArenaSim.rulesHash(shipped),
    release: ArenaSim.RELEASE, ours: shipped ? shipped.version : null, theirs: rules.version, game: game,
  });
}
"""


def _js() -> Any:
    global _ctx
    if _ctx is None:
        from ._core import _load

        _ctx = _load()
        _ctx.eval(_SAME_GAME)
    return _ctx


def same_engine(engine: str, where: str) -> bool:
    """Whether `engine` (a match's engine version) is this simulator's. Warns once per version when it isn't."""
    if engine in _engines:
        return _engines[engine]
    v = json.loads(_js().eval("JSON.stringify({ ours: ArenaSim.ENGINE_VERSION, release: ArenaSim.RELEASE })"))
    _engines[engine] = engine == v["ours"]
    if not _engines[engine]:
        warnings.warn(
            f"{where} on engine {engine}, but arena_sim {v['release']} has engine {v['ours']}: matches here don't "
            "resolve as they do on that ladder, even where the rules are the same. See what changed with python -m "
            "arena_sim changelog, and install the ladder's simulator (GET /api → simulator.python).",
            OutdatedSimulatorWarning,
            stacklevel=3,
        )
    return _engines[engine]


def same_rules(rules: dict[str, Any], where: str) -> bool:
    """Whether `rules` (a match's) are the game this simulator ships, limits aside. Warns once per
    rules table when they aren't; `where` says what was played on them ("This ladder match is played")."""
    key = json.dumps(rules, sort_keys=True)
    if key in _seen:
        return _seen[key]
    r = json.loads(_js().eval(f"__sameGame({json.dumps(key)})"))
    _seen[key] = r["same"]
    if r["ours"] is None:
        warnings.warn(
            f"{where} as {r['game']}, a game arena_sim {r['release']} doesn't ship. Install the ladder's simulator "
            "(GET /api → simulator.python).",
            OutdatedSimulatorWarning,
            stacklevel=3,
        )
    elif not r["same"]:
        version = r["theirs"] if r["theirs"] != r["ours"] else f"{r['theirs']}, though not this release's table of that version"
        warnings.warn(
            f"{where} on rules {version}, but arena_sim {r['release']} ships rules {r['ours']}: what you train "
            "or test with this simulator isn't the game that ladder plays. See what changed with python -m arena_sim "
            "changelog, and install the ladder's simulator (GET /api → simulator.python).",
            OutdatedSimulatorWarning,
            stacklevel=3,
        )
    return r["same"]


def check_hello(hello: dict[str, Any]) -> bool:
    """Whether a live match's `hello` has this simulator's rules (limits aside) and engine; warns once per
    rules table or engine version when it hasn't. Call it when a match starts in a bot with an encoder of your own (`Basic`
    and `ScriptEncoder` do). Matches the simulator itself plays, and replays, are its own game."""
    match = str(hello.get("match_id", ""))
    if match.startswith("sim-") or match == "replay" or "rules" not in hello:
        return True
    engine = hello.get("engine_version")
    same = engine is None or same_engine(str(engine), "This ladder match is played")
    return same_rules(hello["rules"], "This ladder match is played") and same
