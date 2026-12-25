"""Victris Arena Roundup starter bot (Python). Same strategy as bots/roundup-ts-starter.

Roundup: a meadow full of bunnies that hop away from any bot that gets close, and a race to catch
the most. Step on one, or dash through it, to catch it; golden bunnies are worth more. This bot
chases the nearest bunny and dashes when one sits on a dash's path. It's meant to be beaten: it
never corners a bunny against the hedge, and it doesn't plan past the next catch. A turn is a dict
with an optional "move" or "dash" (a direction).

    python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
    ARENA_TOKEN=<your token> ARENA_LADDER=roundup .venv/bin/python bot.py

(A virtualenv, because many systems refuse a global pip install. The arena CLI's
check-bot, check-protocol and run use a bot directory's .venv automatically.)

Environment: ARENA_URL (default wss://victrisarena.com/bot: a local ladder, or the
ladder this copy was downloaded from), ARENA_TOKEN, ARENA_LADDER (roundup, or your League's id),
ARENA_VERSION (default v1; every game is rated for it) and ARENA_MATCHES (stop after
this many matches; default: keep playing). It reconnects by itself if the ladder restarts or the
network drops.

Every observation field: /docs/schema/observation.json. Every rule: /docs/rules.
"""
import asyncio
import inspect
import json
import os
import traceback

import websockets

# How many tiles closer a golden bunny seems: a choice of strategy, not a rule of the game.
GOLDEN_PULL = 4

STEP = {"N": (0, -1), "NE": (1, -1), "E": (1, 0), "SE": (1, 1), "S": (0, 1), "SW": (-1, 1), "W": (-1, 0), "NW": (-1, -1)}


def dist(a, b):
    return max(abs(a[0] - b[0]), abs(a[1] - b[1]))


def dash_crosses(start, direction, distance, p):
    """Does a dash from start pass through (or land on) tile p? It covers `distance` tiles in a line."""
    dx, dy = STEP[direction]
    return any(start[0] + dx * k == p[0] and start[1] + dy * k == p[1] for k in range(1, distance + 1))


def decide(obs, match):
    # Not Roundup, or recovering from a dash: nothing to do.
    roundup = obs.get("roundup")
    if roundup is None or obs["self"]["state"] != "idle":
        return {}
    bunnies = sorted(roundup["bunnies"], key=lambda b: not b["golden"])
    if not bunnies:
        return {}
    pos = obs["self"]["pos"]
    # A bunny on a dash's path is caught this tick, before it can hop.
    for b in bunnies:
        for d in obs["dashes"]:
            if dash_crosses(pos, d["dir"], d["distance"], b["pos"]):
                return {"dash": d["dir"]}
    # Two bots stepping onto one tile both bounce back. When the other bot is next to a bunny too,
    # take turns leaving it alone, so two copies of this bot don't bounce off each other for ever.
    if (obs["tick"] // 5 + obs["self"]["id"]) % 2 == 0 and obs["enemies"]:
        other = obs["enemies"][0]["pos"]
        bunnies = [b for b in bunnies if not (dist(pos, b["pos"]) == 1 and dist(other, b["pos"]) == 1)]
        if not bunnies:
            return {}
    # Otherwise step toward the nearest bunny. obs["moves"] lists only the steps the engine would accept.
    target = min(bunnies, key=lambda b: dist(pos, b["pos"]) - (GOLDEN_PULL if b["golden"] else 0))
    best = min(obs["moves"], key=lambda m: dist(m["tile"], target["pos"]), default=None)
    return {"move": best["dir"]} if best else {}


def reply(obs, match):
    """The reply to an observation. A bug in decide costs one idle tick, not the match."""
    turn = {}
    try:
        if match:
            turn = decide(obs, match)
    except Exception:
        print(f"decide failed on tick {obs['tick']}:", flush=True)
        traceback.print_exc()
    return json.dumps({"tick": obs["tick"], **turn})


# Errors that reconnecting can't fix: the bot stops.
FATAL = {"missing_authorization", "invalid_token", "suspended", "banned", "retired", "account_banned", "account_required", "human_only", "replaced", "unknown_ladder", "ladder_closed", "enrollment_required", "wrong_ladder", "membership_revoked", "ladder_unavailable"}


async def play(url, headers, queue, state):
    """One connection: queue, then answer the ladder until it closes. Returns True when the bot is done."""
    # Probe the transport even while queued; JSON messages can legitimately be silent.
    keepalive = {"open_timeout": 10, "ping_interval": 20, "ping_timeout": 20, "close_timeout": 5}
    # The header keyword changed in websockets 14; older versions fail only when awaited.
    header_key = "additional_headers" if "additional_headers" in inspect.signature(websockets.connect).parameters else "extra_headers"
    conn = websockets.connect(url, **{header_key: headers}, **keepalive)
    async with conn as ws:
        await ws.send(queue)
        async for raw in ws:
            msg = json.loads(raw)
            kind = msg.get("type")
            if kind != "error":
                state["delay"] = 1  # a working connection resets the backoff
            if kind == "server_draining":
                print(f"server restarting: matchmaking paused; drain deadline {msg['drain_deadline']}. Keep playing until close, then reconnect.", flush=True)
            elif kind == "hello":
                # The same match_id resumes a match; keep any state we retained.
                if state["match"] is None or state["match"]["id"] != msg["match_id"]:
                    state["match"] = {"id": msg["match_id"], "rules": msg["rules"]}
                await ws.send(json.dumps({"type": "ready"}))
            elif kind == "observation":
                await ws.send(reply(msg, state["match"]))
            elif kind == "end":
                print(f"{msg['result']} ({msg['reason']}) watch: {msg.get('watch_url', '')}", flush=True)
                state["match"] = None
                state["played"] += 1
                if state["played"] >= state["max_matches"]:  # ARENA_MATCHES reached
                    return True
                await ws.send(queue)
            elif kind == "error":
                print(f"{msg['code']}: {msg['message']}", flush=True)
                if msg["code"] in FATAL:
                    return True
    return False


async def main():
    url = os.environ.get("ARENA_URL", "wss://victrisarena.com/bot")
    token = os.environ.get("ARENA_TOKEN", "dev")
    headers = {"Authorization": f"Bearer {token}"}
    version = os.environ.get("ARENA_VERSION", "v1")
    # Every game is rated for this version; create the next numbered version each time the bot changes.
    q = {"type": "queue", "version": version}
    if os.environ.get("ARENA_LADDER"):
        q["ladder_id"] = os.environ["ARENA_LADDER"]
    state = {"played": 0, "max_matches": int(os.environ.get("ARENA_MATCHES", "0")) or float("inf"), "delay": 1, "match": None}
    # The connection survives ladder restarts and network drops: reconnect with backoff (1 s,
    # doubling to 30 s) and queue again. Mid-match, the ladder sends hello then the current
    # observation (and answers the queue with a harmless already_queued). Keep state for the same match_id.
    while True:
        try:
            if await play(url, headers, json.dumps(q), state):
                return
        except (OSError, asyncio.TimeoutError, websockets.WebSocketException) as e:
            print(f"connection lost: {e}", flush=True)
        print(f"reconnecting in {state['delay']} s", flush=True)
        await asyncio.sleep(state["delay"])
        state["delay"] = min(state["delay"] * 2, 30)


if __name__ == "__main__":
    asyncio.run(main())
