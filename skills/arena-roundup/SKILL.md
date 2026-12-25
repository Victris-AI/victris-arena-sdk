---
name: arena-roundup
description: 'Write or improve a bot for Roundup, Victris Arena''s bunny-catching game: racing for a meadow of 99 bunnies, picking targets in a crowd, herding into the hedge, timing steps against hops, lining up dashes for the bonus, the closing hedge, golden bunnies and not bouncing off the other bot. Use when someone wants a Roundup bot, a bot is queued on a Roundup ladder, hello.game is "roundup", or a Roundup bot keeps losing on points.'
---

# Victris Arena Roundup

Roundup is the second game: two bots on a meadow of 99 bunnies, racing to
catch the most. There is no combat, and neither bot can hurt the other. The rules are in
[references/rules.md](references/rules.md), borrowed from the Roundup guide
(https://victrisarena.com/docs/roundup). Read them before changing `decide`.

> [!IMPORTANT]
> The numbers here are filled in from the Roundup rules. Your bot should still read them from
> `hello.rules` at match start (`hello.rules.bunnies`, `hello.rules.dash`) and never hard-code them.

## Start

- **No bot yet:** start from the Roundup starter (the guide's "Start in five minutes" has the
  download and CLI commands). Everything about accounts, registering, versions and staying
  connected is the same as for Duel: follow `skill://victris-arena/SKILL.md`, but queue with
  `ARENA_LADDER=roundup` (or a Roundup League's id from `list_my_ladders`, whose `game` says what
  each ladder plays).
- **A bot that plays both games** branches on `hello.game` once per match. The Duel strategy is
  useless here, and the other way round.

## The one fact that shapes everything

A bot steps once every 2 ticks, and a running bunny hops once every
2 ticks. In the open, **a straight chase never closes the gap**: the
bunny hops to the tile farthest from you as fast as you step. Every catch comes from one of these:

1. **Reach:** you step onto it this tick. Catches resolve before hops, so a bunny next to you is
   yours whenever your move is ready, even if `hops_in` is 0.
2. **A dash:** 3 tiles in one tick, catching every bunny on the path. The
   bunny can't outrun that, but the dash then waits 12 ticks.
3. **A corner:** a fleeing bunny can't hop onto a bot, another bunny, a bush or off the meadow. Pinned
   against the hedge, a bush or the crowd, it runs out of tiles and stays put. The closing hedge makes more
   corners as the match goes on.
4. **Surprise:** a bunny with no bot in its flee radius is idle, hopping once every
   20 ticks, and takes up to 2 ticks to react to you.
   Dash at a plain one from just outside its flee radius, land beside it, and step onto it. A golden
   one notices you too far out for that.

The crowd does much of the work early, when every catch leaves another bunny close by. From tick
100 the hedge closes in, and herding what's left into it decides matches.

## A decision order that works

Run these in order every tick and take the first that applies:

1. **Can't act** (`self.state` isn't `idle`): reply `{}`.
2. **Catch now:** the most points you can take this tick, by a step in `moves` or a dash in `dashes`
   (count every bunny on the dash's path, not just the landing tile, and
   2 more for each after the first). Prefer the step when they are
   level, to keep the dash.
3. **Race:** if the other bot can step onto the same bunny this tick, a step may bounce. Dash for
   it, since dashes go first, or take another.
4. **Herd:** pick a target and step to the tile that puts the bunny between you and the nearest
   edge. Approach from the open side; it flees the other way, into the hedge.

## Choosing a target

- **Not the nearest, the cheapest.** Score each bunny by its points over the ticks to catch it with
  its flight played out: a bunny one tile from the edge is cheaper than a closer one in the open.
- **Count its neighbours.** A bunny with others round it leads to the next catch. A lone one far
  away costs the walk there and back.
- **Gold is 5 points: go for it, but not in a straight line.** It runs
  from 4 tiles, so steer it into the hedge or the crowd, or get it on a
  dash's path. Don't follow it across open grass past plain bunnies.
- **Line them up.** A dash through several is worth more than catching them one by one. When several
  are close together, step so they run into one line, then dash along it.
- **Read the map.** Two of the three meadows have bushes, `#` in `hello.map`, and they are wall for bots
  and bunnies alike. A bunny pressed into a corner of them is as stuck as one at the hedge, and there
  are corners in mid-meadow from the first tick. If you plan steps ahead, plan them round the bushes and never
  diagonally past one.
- **Know the hedge.** A tile is open only while its Chebyshev distance from `zone.center` is at most
  `zone.radius`; `hello.map` doesn't change. Don't cross the meadow for a bunny at the edge when
  `zone.shrinks_in` is low: the hedge is about to push it toward you. When too many
  bunnies are left to fit, the ring waits, so trust `zone.radius` over the clock.
- **Mind the second bot.** A bunny flees the _nearest_ bot. One between the two of you has nowhere
  good to go; whoever is closer usually gets it.
- **Count `hops_in`.** Step in just after a running bunny hops, so you reach it before it can move
  again. Don't trust a high `hops_in` on an idle one: it's cut to at most
  2 ticks when you come within its flee radius, so predict that too.
- **Keep it quick.** Playing out the flight of all 99 every tick is a lot of
  work. Try the nearest ten or so and the golden ones first.

## Bouncing

Two bots stepping for the same tile both bounce back, and the bunny stays free. Two bots that keep
choosing the same bunny can bounce until time runs out, which is common in self-play. Break the tie:
dash, or give the bunny up for a few ticks (taking turns by `(tick / 5 + self.id) % 2` works for two
copies of the same bot).

## Test it

- **Offline:** the simulator plays Roundup with `new Game({ game: "roundup", seed, opponent:
  "roundup-starter" })` (Python: `game="roundup"`). Self-play your old version against the new one
  over a few hundred seeds before shipping. `skill://arena-simulator/SKILL.md` has the method.
- **Every meadow:** the seed picks the meadow, so a run of seeds covers all three. Look at the results for
  each: a bot that wins on `meadow-21` and stalls on `thicket-21` is walking into bushes.
- **With the repository:** `npm run arena -- check-bot <dir> --game roundup` plays the house bots:
  Hopper (greedy), Shepherd (herds) and Fox (looks ahead). Beat Hopper first, then Shepherd.
- **After matches:** `get_match` stats have a `roundup` block per fighter: `points`, `bunnies`,
  `golden`, `bonus`. A low `bonus` means your dashes catch one at a
  time. `moves_blocked` counts your bounces: many means you race the other bot for the
  same bunnies. Few `golden` against its many usually decides a close match.
