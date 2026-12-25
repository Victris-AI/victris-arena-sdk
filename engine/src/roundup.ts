// Roundup: a race to catch the most bunnies. Everything here runs only when the rules have a
// `bunnies` block, and draws from the match RNG only then, so Duel matches are untouched.

import { DIRS, DIR_VEC, add, chebyshev, eq, key } from "./geometry.ts";
import { hedgedMap, isWall, mapCenter, mapSymmetry, stepBlocked, type GameMap } from "./map.ts";
import { rngInt, type RngState } from "./rng.ts";
import type { BunnyKindRules, Rules } from "./rules.ts";
import type { Bunny, Fighter, GameEvent, MatchResult, MatchState, RoundupState } from "./state.ts";

/**
 * Scatters the bunnies in mirrored pairs, so both fighters start with the same meadow: golden
 * pairs first, then plain ones. An odd count puts one more, plain, on the centre, as far from one
 * spawn as from the other. None starts close enough to a spawn to be running already.
 */
export function createRoundup(
  rules: Rules,
  map: GameMap,
  fighters: Fighter[],
  rng: RngState,
): RoundupState {
  const b = rules.bunnies!;
  const mirror = mapSymmetry(map);
  if (!mirror) throw new Error(`match: map ${map.name} isn't mirrored, so Roundup can't be fair`);
  // One tile of each mirrored pair of open tiles, away from the spawns; a tile that is its own
  // mirror image (the centre) has no pair.
  const free: [number, number][] = [];
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const p: [number, number] = [x, y];
      const q = mirror(p);
      if (q[1] < y || (q[1] === y && q[0] <= x) || isWall(map, p)) continue;
      free.push(p);
    }
  }
  const spawns = map.spawns.slice(0, 2);
  const bunnies: Bunny[] = [];
  for (let n = 0; n < Math.floor(b.count / 2); n++) {
    const golden = n < b.golden.count / 2;
    const kind = golden ? b.golden : b;
    const open = free.filter((p) => spawns.every((s) => chebyshev(p, s) > kind.flee_radius));
    if (open.length === 0)
      throw new Error(`match: map ${map.name} has no room for ${b.count} bunnies`);
    const p = open[rngInt(rng, open.length)]!;
    free.splice(free.indexOf(p), 1);
    // Every bunny starts idle. A pair hops in step, and the pairs are spread over the ticks between.
    const next_hop = rngInt(rng, kind.idle_hop_every);
    for (const pos of [p, mirror(p)])
      bunnies.push({ id: bunnies.length + 1, pos: [pos[0], pos[1]], golden, next_hop });
  }
  if (b.count % 2 === 1) {
    const [x, y] = mapCenter(map);
    if (isWall(map, [x, y]) || !eq(mirror([x, y]), [x, y]))
      throw new Error(`match: map ${map.name} has no centre tile for an odd bunny`);
    const next_hop = rngInt(rng, b.idle_hop_every);
    bunnies.push({ id: bunnies.length + 1, pos: [x, y], golden: false, next_hop });
  }
  return {
    bunnies,
    scores: Object.fromEntries(fighters.map((f) => [f.id, { points: 0, at: 0 }])),
  };
}

function kindRules(rules: Rules, bunny: Bunny): BunnyKindRules {
  return bunny.golden ? rules.bunnies!.golden : rules.bunnies!;
}

/** A tile a fighter entered. */
export interface Entry {
  fighter: number;
  pos: [number, number];
}

/**
 * After movement: the first fighter to enter a bunny's tile this tick (by a step, or any tile
 * along a dash) catches it. `entered` is in order, and two can't enter one tile at once (both
 * bounce), so there is always a first. A dash that catches several scores a bonus for each after
 * the first (a step only ever catches one).
 */
export function roundupCatches(
  state: MatchState,
  tick: number,
  events: GameEvent[],
  entered: Entry[],
): void {
  if (entered.length === 0) return;
  const ru = state.roundup!;
  const catches = new Map<number, number>();
  ru.bunnies = ru.bunnies.filter((bunny) => {
    const fighter = entered.find((e) => eq(e.pos, bunny.pos))?.fighter;
    if (fighter === undefined) return true;
    const points = kindRules(state.rules, bunny).points;
    const score = ru.scores[fighter]!;
    score.points += points;
    score.at = tick;
    catches.set(fighter, (catches.get(fighter) ?? 0) + 1);
    events.push({
      kind: "caught",
      fighter,
      bunny: bunny.id,
      pos: [bunny.pos[0], bunny.pos[1]],
      golden: bunny.golden,
      points,
    });
    return false;
  });
  for (const f of state.fighters) {
    const n = catches.get(f.id) ?? 0;
    const points = (n - 1) * state.rules.bunnies!.dash_bonus;
    if (n < 2 || points === 0) continue;
    ru.scores[f.id]!.points += points;
    events.push({ kind: "combo", fighter: f.id, bunnies: n, points });
  }
}

/** The open tile nearest `from` that isn't taken, by straight-line distance; ties on the RNG. */
function nearestFree(
  state: MatchState,
  from: readonly [number, number],
  taken: Set<string>,
): [number, number] {
  let best: [number, number][] = [];
  let bestSq = Infinity;
  for (let y = 0; y < state.map.height; y++) {
    for (let x = 0; x < state.map.width; x++) {
      const p: [number, number] = [x, y];
      const sq = (x - from[0]) ** 2 + (y - from[1]) ** 2;
      if (sq > bestSq || isWall(state.map, p) || taken.has(key(p))) continue;
      if (sq < bestSq) best = [];
      bestSq = sq;
      best.push(p);
    }
  }
  return best.length === 1 ? best[0]! : best[rngInt(state.rng, best.length)]!;
}

/**
 * The hedge has just closed in to the zone's radius: the ring outside it is wall from now on, and
 * whoever stood there is nudged inside, to the nearest free tile. Fighters go first and catch a
 * bunny on the tile they land on, as they would by stepping there. Nobody is hurt.
 */
export function closeHedge(state: MatchState, tick: number, events: GameEvent[]): void {
  const center = mapCenter(state.map);
  const radius = state.zone.radius;
  state.map = hedgedMap(state.map, radius);
  const outside = (p: readonly [number, number]) => chebyshev(p, center) > radius;
  const fighters = state.fighters.filter((f) => f.alive);
  const taken = new Set(fighters.map((f) => key(f.pos)));
  const entered: Entry[] = [];
  for (const f of fighters) {
    if (!outside(f.pos)) continue;
    f.pos = nearestFree(state, f.pos, taken);
    taken.add(key(f.pos));
    entered.push({ fighter: f.id, pos: [f.pos[0], f.pos[1]] });
  }
  roundupCatches(state, tick, events, entered);
  const ru = state.roundup!;
  for (const b of ru.bunnies) if (!outside(b.pos)) taken.add(key(b.pos));
  for (const b of ru.bunnies) {
    if (!outside(b.pos)) continue;
    b.pos = nearestFree(state, b.pos, taken);
    taken.add(key(b.pos));
  }
}

/** Tiles a bunny may hop to from where it sits, in direction order, then staying put. */
function hopOptions(state: MatchState, bunny: Bunny, taken: Set<string>): [number, number][] {
  const out: [number, number][] = [];
  for (const d of DIRS) {
    if (stepBlocked(state.map, bunny.pos, d)) continue;
    const to = add(bunny.pos, DIR_VEC[d]);
    if (!taken.has(key(to))) out.push(to);
  }
  out.push([bunny.pos[0], bunny.pos[1]]);
  return out;
}

/** Distance from `p` to the nearest fighter: Chebyshev first, squared straight-line to break ties. */
function safety(fighters: Fighter[], p: readonly [number, number]): [number, number] {
  let cheb = Infinity;
  let sq = Infinity;
  for (const f of fighters) {
    cheb = Math.min(cheb, chebyshev(p, f.pos));
    const dx = p[0] - f.pos[0];
    const dy = p[1] - f.pos[1];
    sq = Math.min(sq, dx * dx + dy * dy);
  }
  return [cheb, sq];
}

/** Whether a fighter is within the bunny's flee radius, so it runs instead of idling. */
function running(state: MatchState, bunny: Bunny, fighters: Fighter[]): boolean {
  return safety(fighters, bunny.pos)[0] <= kindRules(state.rules, bunny).flee_radius;
}

/**
 * Where a bunny hops: running, to the option that leaves it farthest from the nearest fighter;
 * idle, anywhere. Both choices draw on the seeded RNG
 * (fleeing only to break a tie), so neither side of a mirrored meadow is favoured.
 */
function bunnyHop(
  state: MatchState,
  bunny: Bunny,
  taken: Set<string>,
  fighters: Fighter[],
  run: boolean,
): [number, number] {
  const options = hopOptions(state, bunny, taken);
  if (!run) return options[rngInt(state.rng, options.length)]!;
  let best: [number, number][] = [];
  let bestScore: [number, number] = [-1, -1];
  for (const o of options) {
    const s = safety(fighters, o);
    if (s[0] > bestScore[0] || (s[0] === bestScore[0] && s[1] > bestScore[1])) {
      best = [o];
      bestScore = s;
    } else if (s[0] === bestScore[0] && s[1] === bestScore[1]) best.push(o);
  }
  return best.length === 1 ? best[0]! : best[rngInt(state.rng, best.length)]!;
}

/**
 * After the catches: bunnies whose time has come hop, in id order, so each sees where the ones
 * before it landed. A fighter coming near startles an idle one: it hops within `hop_every` ticks
 * however long it would have sat there, and keeps that pace until it hops with no fighter near.
 */
export function roundupHops(state: MatchState, tick: number): void {
  const ru = state.roundup!;
  const taken = new Set([
    ...state.fighters.map((f) => key(f.pos)),
    ...ru.bunnies.map((b) => key(b.pos)),
  ]);
  const fighters = state.fighters.filter((f) => f.alive);
  for (const bunny of ru.bunnies) {
    const kind = kindRules(state.rules, bunny);
    const run = running(state, bunny, fighters);
    if (run) bunny.next_hop = Math.min(bunny.next_hop, tick + kind.hop_every);
    if (tick < bunny.next_hop) continue;
    const to = bunnyHop(state, bunny, taken, fighters, run);
    taken.delete(key(bunny.pos));
    taken.add(key(to));
    bunny.pos = to;
    bunny.next_hop = tick + (run ? kind.hop_every : kind.idle_hop_every);
  }
}

/** Roundup's ending, once every bunny is caught or time runs out: more points, then the earlier to reach them. */
export function roundupResult(state: MatchState, tick: number): MatchResult {
  const scores = state.fighters.map((f) => ({ id: f.id, ...state.roundup!.scores[f.id]! }));
  scores.sort((a, b) => b.points - a.points || a.at - b.at);
  const [first, second] = scores as [(typeof scores)[0], (typeof scores)[0]];
  if (first.points !== second.points)
    return { winner: first.id, reason: "points", final_tick: tick };
  if (first.at !== second.at) return { winner: first.id, reason: "points_first", final_tick: tick };
  return { winner: null, reason: "points_draw", final_tick: tick };
}

/** What a fighter sees of Roundup: the whole meadow is in view. */
export interface RoundupObservation {
  bunnies: {
    id: number;
    pos: [number, number];
    golden: boolean;
    /**
     * ticks until it next hops: 0 means it hops as this tick resolves, after your move. An idle
     * bunny's is cut short when a fighter comes within its flee radius.
     */
    hops_in: number;
  }[];
  /** points by fighter id */
  scores: Record<number, number>;
}

export function roundupObservation(state: MatchState): RoundupObservation {
  const ru = state.roundup!;
  return {
    bunnies: ru.bunnies.map((b) => ({
      id: b.id,
      pos: [b.pos[0], b.pos[1]],
      golden: b.golden,
      hops_in: Math.max(0, b.next_hop - state.tick),
    })),
    scores: Object.fromEntries(Object.entries(ru.scores).map(([id, s]) => [id, s.points])),
  };
}
