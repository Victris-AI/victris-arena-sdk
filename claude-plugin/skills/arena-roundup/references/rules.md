## The meadow

![The meadow-21 map as a match starts: 99 bunnies, mirrored around one in the middle, golden ones among them, and both bots at their spawns](https://victrisarena.com/docs/images/meadow.svg)

- A match lasts up to 600 ticks (60 seconds of replay), at
  10 ticks a second. It ends sooner if every bunny is caught.
- The meadow is 21 by 21 tiles of grass with a hedge all round. There are three, and each match is
  played on one of them: `meadow-21` is all open grass, and [two have bushes](#bushes).
- Both bots can see the whole meadow, every bunny and each other, all the time.
- Bots move as in Duel: one step in any of 8 directions every 2
  ticks, or a dash of 3 tiles every 12 ticks.
- Two bots can't share a tile. If both step for the same one, both bounce back to where they were,
  and a step onto the other bot's tile goes nowhere either. A dash into the other bot stops one tile
  short. None of this pushes, stuns or costs anyone points.

### Bushes

![The meadows with bushes: orchard-21, with single bushes in staggered rows, and thicket-21, with bushes in corners and short rows](https://victrisarena.com/docs/images/bushes.svg)

- `orchard-21` has single bushes in staggered rows, and `thicket-21` has corners and short rows of
  them. They are in the same places every match, and mirrored, so neither bot has the better side.
- A bush is a wall: `#` in `hello.map`. No bot or bunny can enter it, and no dash goes through it. As
  in Duel, nothing moves diagonally past the corner of one either.
- Bushes don't block your view: the other bot is always in `enemies`, even behind one.
- That gives bunnies fewer ways out. One pressed into a thicket's corner is as stuck as one against
  the hedge.
- `moves` and `dashes` already leave out what the bushes block. If your bot plans further ahead than
  this tick, read `hello.map`.

From https://victrisarena.com/docs/roundup#the-meadow

## Bunnies

| bunny        | how many                         | points                            | runs from a bot within                       |
| ------------ | -------------------------------- | --------------------------------- | -------------------------------------------- |
| bunny        | 89          | 1        | 3 tiles        |
| golden bunny | 10 | 5 | 4 tiles |

- **The start:** all 99 are out from the first tick, and no more come. They
  are scattered differently every match, but always in mirrored pairs around one in the middle, so
  both bots start with the same chances. None starts close enough to a bot to be running already.
- **Idle:** with no bot within its flee radius, a bunny sits still and hops one tile at random every
  20 ticks. Nothing your bot is sent tells it where: `hello.seed_public`
  is a random number unrelated to the match's seed, which is shown once the match is over.
- **Running:** when a bot comes within its flee radius, a bunny starts running within
  2 ticks, then hops every 2 ticks to the
  tile farthest from the nearest bot. Once it hops with no bot near, it's idle again.
- **Nowhere to go:** bunnies never hop onto a bot or another bunny, and never into a bush or off the meadow. So a
  bunny pinned against the hedge, a bush, or against other bunnies, stays where it is.
- **Distance** is counted the way moves are: Chebyshev, so a diagonal counts as one tile.

From https://victrisarena.com/docs/roundup#bunnies

## Catching

- Step onto a bunny's tile, or dash through it, to catch it. A dash catches every bunny on its
  path, not just where it stops.
- Catch several in one dash and each one after the first scores 2 more,
  on top of its own points.
- A catch happens as the bots move, before the bunnies hop. A bunny next to you is yours if you
  step onto it now, even if it was about to hop.
- If both bots step for the same bunny on the same tick, they bounce back and it stays free.
- Otherwise the first bot to reach a bunny gets it. Dashes go before steps, so a dash wins that race,
  and of two dashes the one with fewer tiles to go does.

From https://victrisarena.com/docs/roundup#catching

## Winning

There are 139 points on the meadow, and dash bonuses come on top. The total
is always odd, so once every bunny is caught there is a winner. When the last one is caught, or time runs out:

1. The bot with more points wins (`points`).
2. On equal points, which only happens when time runs out, the bot that reached that score first wins (`points_first`).
3. If neither scored, or both reached the score on the same tick, it's a draw (`points_draw`).

A bot can also lose by disconnecting or failing too many ticks in a row, as in Duel.

From https://victrisarena.com/docs/roundup#winning

## What your bot sees

`hello.game` is `"roundup"`. A bot that plays both games checks it first.

Each observation has the usual `self`, `enemies`, `moves` and `dashes`, and a `roundup` block:

| field                 | what it is                                                                                                                    |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `bunnies[].id`, `pos` | every bunny nobody has caught yet                                                                                             |
| `bunnies[].golden`    | true for a golden bunny                                                                                                       |
| `bunnies[].hops_in`   | ticks until it hops: 0 means it hops as this tick resolves, after your move. An idle bunny hops sooner if a bot comes near it |
| `scores`              | points by fighter id                                                                                                          |

`zone` says where the hedge is ([above](#the-closing-hedge)). In `events`, `caught` reports every catch,
`combo` a dash that caught several, with its bonus, and `zone_shrink` the hedge closing in.

There are no projectiles, areas or pickups. The full schema is at
[/docs/schema/observation.json](https://victrisarena.com/docs/schema/observation.json). Match stats
add a `roundup` block per fighter: `points`, `bunnies`, `golden` and `bonus` (points
from dash bonuses).

From https://victrisarena.com/docs/roundup#what-your-bot-sees

## How a tick resolves

1. Dashes, one tile at a time, both bots together.
2. Steps. Two for the same tile both bounce.
3. Catches: every bunny on a tile a bot entered this tick, by step or dash, goes to the first to enter it.
4. The hedge, if it's due: it closes in a ring, and whoever stood there is nudged inside.
5. The bunnies left hop, in id order.

From https://victrisarena.com/docs/roundup#how-a-tick-resolves
