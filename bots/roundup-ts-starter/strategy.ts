// The Roundup starter's strategy: what it does each tick. No imports and no I/O, so the same code
// runs in bot.ts on the ladder and inside the simulator.
//
// Roundup: a meadow full of bunnies that hop away from any bot that gets close, and a race to catch
// the most. Step on one, or dash through it, to catch it; golden bunnies are worth more. This bot
// chases the nearest bunny and dashes when one sits on a dash's path. It's meant to be beaten: it
// never corners a bunny against the hedge, and it doesn't plan past the next catch.

type Dir = "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW";
type Pos = [number, number];

/** The parts of an observation this bot reads. Every field: /docs/schema/observation.json. */
export interface Observation {
  tick: number;
  self: { id: number; pos: Pos; state: string };
  enemies: { pos: Pos }[];
  moves: { dir: Dir; tile: Pos }[];
  dashes: { dir: Dir; tile: Pos; distance: number }[];
  /** sent only in Roundup */
  roundup?: { bunnies: { pos: Pos; golden: boolean }[] };
}

/** One tick's reply: a step or a dash, or neither. An empty turn is idle. */
export interface Turn {
  move?: Dir;
  dash?: Dir;
}

/** What the bot keeps during one match. */
export interface Match {
  id: string;
  rules: unknown;
}

/** How many tiles closer a golden bunny seems: a choice of strategy, not a rule of the game. */
const GOLDEN_PULL = 4;

const STEP: Record<Dir, Pos> = {
  N: [0, -1],
  NE: [1, -1],
  E: [1, 0],
  SE: [1, 1],
  S: [0, 1],
  SW: [-1, 1],
  W: [-1, 0],
  NW: [-1, -1],
};
const dist = (a: Pos, b: Pos) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
const same = (a: Pos, b: Pos) => a[0] === b[0] && a[1] === b[1];

/** Does a dash from `from` pass through (or land on) tile `p`? It covers `distance` tiles in a line. */
function dashCrosses(from: Pos, dir: Dir, distance: number, p: Pos): boolean {
  const [dx, dy] = STEP[dir];
  for (let k = 1; k <= distance; k++)
    if (same([from[0] + dx * k, from[1] + dy * k], p)) return true;
  return false;
}

export function decide(obs: Observation, _match: Match): Turn {
  // Not Roundup, or recovering from a dash: nothing to do.
  if (!obs.roundup || obs.self.state !== "idle") return {};
  const bunnies = [...obs.roundup.bunnies].sort((a, b) => Number(b.golden) - Number(a.golden));
  if (bunnies.length === 0) return {};
  // A bunny on a dash's path is caught this tick, before it can hop.
  for (const b of bunnies)
    for (const d of obs.dashes)
      if (dashCrosses(obs.self.pos, d.dir, d.distance, b.pos)) return { dash: d.dir };
  // Two bots stepping onto one tile both bounce back. When the other bot is next to a bunny too,
  // take turns leaving it alone, so two copies of this bot don't bounce off each other for ever.
  const wait = (Math.floor(obs.tick / 5) + obs.self.id) % 2 === 0;
  const next = (a: Pos, b: Pos) => dist(a, b) === 1;
  const free = bunnies.filter(
    (b) => !(wait && next(obs.self.pos, b.pos) && obs.enemies.some((e) => next(e.pos, b.pos))),
  );
  if (free.length === 0) return {};
  // Otherwise step toward the nearest bunny. `moves` lists only the steps the engine would accept.
  const score = (b: { pos: Pos; golden: boolean }) =>
    dist(obs.self.pos, b.pos) - (b.golden ? GOLDEN_PULL : 0);
  const target = free.reduce((best, b) => (score(b) < score(best) ? b : best));
  let best: { dir: Dir; d: number } | null = null;
  for (const m of obs.moves) {
    const d = dist(m.tile, target.pos);
    if (!best || d < best.d) best = { dir: m.dir, d };
  }
  return best ? { move: best.dir } : {};
}
