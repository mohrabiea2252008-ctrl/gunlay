import type { Vehicle } from '../types'
import type { Spot, SpotPlan, TankStats } from '../types2'
import { bestShot, type DuelData, frontLevel } from './engine'

/** 2 goes through the front, 1 may, 0 does not. At one distance, both ways. */
export interface Band { range: number; mine: 0 | 1 | 2; theirs: 0 | 1 | 2 }
export const RANGES = Array.from({ length: 20 }, (_, i) => (i + 1) * 100)

export const sweep = (me: Vehicle, foe: Vehicle, data: DuelData): Band[] =>
  RANGES.map((range) => ({ range, mine: frontLevel(bestShot(me, foe, range, data), true), theirs: frontLevel(bestShot(foe, me, range, data), false) }))

/** The longest stretch of distances with the best trade: my round through its front, its round not through mine. */
export function window(bands: Band[]): { from: number; to: number; mine: Band['mine']; theirs: Band['theirs']; all: boolean } {
  const worth = (b: Band) => b.mine * 1.5 - b.theirs
  const top = Math.max(...bands.map(worth))
  let best: Band[] = [], run: Band[] = []
  for (const b of bands) {
    run = worth(b) === top && (!run.length || (run[0]!.mine === b.mine && run[0]!.theirs === b.theirs)) ? [...run, b] : worth(b) === top ? [b] : []
    if (run.length > best.length) best = run
  }
  return { from: best[0]!.range, to: best.at(-1)!.range, mine: best[0]!.mine, theirs: best[0]!.theirs, all: best.length === bands.length }
}

/** What the bands add up to: where to fight, in one line and one sentence. `at` is the distance to plan for. */
export function verdict(bands: Band[], approach: string): { title: string; say: string; from: number; to: number } {
  const w = window(bands)
  const far = (test: (b: Band) => boolean) => bands.filter(test).at(-1)?.range
  const hurts = far((b) => b.theirs === 2), risk = far((b) => b.theirs > 0)
  const theirs = hurts === undefined ? (risk === undefined ? 'Its round never gets through your front.' : 'Its round may get through your front, but not every time.')
    : hurts === bands.at(-1)!.range ? 'Its round goes through your front at every distance.' : `Its round goes through your front up to ${hurts} m.`
  // A front that never opens makes distance a question of getting to the side, and that is close work.
  if (!bands.some((b) => b.mine > 0)) return approach === 'avoid'
    ? { title: 'You can’t get through its front', say: theirs, from: 100, to: 500 }
    : { title: 'Only its side opens, so get close', say: theirs, from: 100, to: 500 }
  const mine = w.mine === 2 ? 'Your round goes through its front there' : 'Your round may go through its front there'
  if (w.all) return { title: 'Distance changes little here', say: w.mine === 2 && w.theirs === 2 ? 'Both rounds go through at every distance, so the first hit counts.' : `${mine.replace(' there', '')}. ${theirs}`, from: 100, to: 2000 }
  return {
    title: w.from <= 100 ? `Fight inside ${w.to} m` : w.to >= bands.at(-1)!.range ? `Fight from ${w.from} m or more` : `Fight between ${w.from} and ${w.to} m`,
    say: `${mine}, ${w.theirs === 2 ? 'but its round goes through yours too' : w.theirs === 1 ? 'and its round only may go through yours' : 'and its round stops at yours'}.`, from: w.from, to: w.to,
  }
}

export interface Edge { label: string; me: string; foe: string; better: 'me' | 'foe' | null }
/** The figures that decide a fight, side by side. Under 5 % apart counts as even. */
export function edges(me: Vehicle, foe: Vehicle, stats: Record<string, TankStats | undefined>): Edge[] {
  const [a, b] = [stats[me.id], stats[foe.id]]
  const power = (s?: TankStats) => (s?.powerHp && s.massT ? s.powerHp / s.massT : undefined)
  const dip = (v: Vehicle) => (v.guns[0] ? -v.guns[0].pitch[0] : undefined)
  const row = (label: string, x: number | undefined, y: number | undefined, unit: string, digits = 0, low = false): Edge[] => {
    if (x === undefined || y === undefined) return []
    const even = Math.abs(x - y) <= Math.max(Math.abs(x), Math.abs(y)) * 0.05
    return [{ label, me: `${x.toFixed(digits)}${unit}`, foe: `${y.toFixed(digits)}${unit}`, better: even ? null : x > y !== low ? 'me' : 'foe' }]
  }
  const has = (label: string, x?: boolean, y?: boolean): Edge[] => (x || y ? [{ label, me: x ? 'Yes' : 'No', foe: y ? 'Yes' : 'No', better: !!x === !!y ? null : x ? 'me' : 'foe' }] : [])
  return [
    ...row('Reload, aced crew', a?.reload?.[1], b?.reload?.[1], ' s', 1, true),
    ...row('Turret turn', a?.turretTraverse, b?.turretTraverse, '\u00b0/s'),
    ...row('Gun depression', dip(me), dip(foe), '\u00b0'),
    ...row('Power', power(a), power(b), ' hp/t', 1),
    ...row('Top speed', a?.speed, b?.speed, ' km/h'),
    ...row('Reverse', a?.reverse, b?.reverse, ' km/h'),
    ...has('Stabiliser', !!a?.stabilizer && a.stabilizer !== 'none', !!b?.stabilizer && b.stabilizer !== 'none'),
    ...has('Thermal sight', a?.thermal, b?.thermal),
    ...has('Smoke', a?.smoke, b?.smoke),
  ]
}

const SUITS: Record<string, Spot['kind'][]> = {
  'hull-down': ['hull-down'], flank: ['flank', 'ambush'], 'peek-and-reverse': ['ambush', 'overwatch', 'hull-down'],
  'close-in': ['brawl', 'ambush'], angle: ['brawl', 'ambush'], 'side-scrape': ['brawl', 'ambush'], avoid: ['ambush', 'flank'],
}
/** Real positions that suit this fight: the right kind, shots at the distance that favours me, and a slope my gun can use. One per map. */
export function places(approach: string, at: { from: number; to: number }, dip: number, spots: Spot[], routes: Record<string, SpotPlan>, key: (s: Spot) => string, count = 6): { spot: Spot; plan: SpotPlan }[] {
  const kinds = SUITS[approach] ?? SUITS['peek-and-reverse']!
  const off = (r: number) => (r < at.from ? at.from - r : r > at.to ? r - at.to : 0)
  const fit = spots.flatMap((spot) => {
    const plan = routes[key(spot)]
    if (!plan || !kinds.includes(spot.kind) || (plan.dep !== null && plan.dep > dip)) return []
    // Few places that shoot back and ground to reverse behind make a position worth the drive.
    return [{ spot, plan, cost: off(plan.range) + plan.counter.length * 60 + (plan.back ? 0 : 120) + kinds.indexOf(spot.kind) * 40 }]
  }).sort((a, b) => a.cost - b.cost)
  const seen = new Set<string>()
  return fit.filter((f) => !seen.has(f.spot.map) && seen.add(f.spot.map)).slice(0, count)
}
