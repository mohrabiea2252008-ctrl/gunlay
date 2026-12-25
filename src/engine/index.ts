import type { Shell } from '../types'
import { flatBest, fly, lerpTable, type Model, modelOf, pass, peak, reach, root, type State } from './flight'

export interface Trajectory { points: { t: number; x: number; y: number; v: number }[] }
export interface FireSolution { elevationDeg: number; tof: number; impactV: number; impactAngleDeg: number; apex: number }
export interface Solution {
  /** gun-limit: the shell gets there, but the gun cannot be laid that high or low. low and high then show what it would take. */
  status: 'ok' | 'out-of-range' | 'gun-limit'
  /** With status ok, only arcs the gun can be laid to. */
  /** For a guided round whose data lacks the motor, tof and impactV are NaN: it gets there, but we cannot say when. */
  low?: FireSolution
  high?: FireSolution
  lineOfSightDeg: number
  /** Elevation above the line of sight: of the low arc, or of the high arc when that is the only one. NaN without a solution. */
  holdoverMil: number
  /** Sight distance to dial in. NaN when no setting does it: no solution, or only a high arc. */
  sightRange: number
  /** Furthest this gun can reach at the target's height, m. */
  maxRange: number
}
export interface RangeRow { range: number; elevationDeg: number; mil: number; tof: number; v: number; drop: number; pen?: number }
export interface ShotResult {
  /** blocked: the round was high enough, but ground got in the way first. short also covers a round deleted in the air at its maxDistance. */
  outcome: 'hit' | 'short' | 'over' | 'blocked'
  /** Ends at the impact. */
  trajectory: Trajectory
  impact: { x: number; y: number; t: number; v: number }
  /** Where the round ended minus the target's distance, m. Negative is short, zero is a hit. */
  missAlong: number
  /** Height over the aim point at the target's distance, m. Negative is low. */
  missVertical: number
  /** Add to the sight setting to centre the next shot. NaN when no setting does it, or the gun is on its high arc. */
  sightCorrection: number
  pen?: number
}

const DEG = 180 / Math.PI
/** Milliradians. */
export const MIL: { perDegree: number } = { perDegree: 1000 / DEG }

/** Elevations are solved until the round passes within a thousandth of a millimetre. */
const CLOSE = 1e-6

const speed = (s: State) => Math.hypot(s.vx, s.vy)
const point = (s: State) => ({ t: s.t, x: s.x, y: s.y, v: speed(s) })
/** Fine enough to draw, and for straight lines between points to be within a millimetre of the path. */
const DRAW_DT = 0.02

/** Flies until x reaches maxX, the round falls below minY (default 0, the height of the gun), or the game would delete it. */
export function simulate(shell: Shell, elevationDeg: number, opts: { maxX?: number; minY?: number; dt?: number } = {}): Trajectory {
  const m = modelOf(shell)
  const { maxX = Infinity, minY = 0, dt = DRAW_DT } = opts
  const points = [{ t: 0, x: 0, y: 0, v: m.v0 }]
  const limits: ((s: State) => number)[] = [
    (s) => s.x - maxX,
    (s) => (s.vy < 0 ? minY - s.y : -1),
    (s) => Math.hypot(s.x, s.y) - m.maxDistance,
  ]
  fly(m, elevationDeg / DEG, (from, to, part) => {
    let end = to
    let stop = false
    for (const past of limits) {
      if (past(end) < 0) continue
      end = past(from) >= 0 ? from : part(root((h) => past(part(h)), 0, end.t - from.t))
      stop = true
    }
    if (end !== from) points.push(point(end))
    return stop
  }, dt)
  return { points }
}

/** The flight at one elevation, or nothing if the game would delete the round on the way. */
function arc(m: Model, elevation: number | undefined, X: number, dh: number): FireSolution | undefined {
  if (elevation === undefined) return undefined
  const { at } = pass(m, elevation, X, dh)
  let apex = 0
  let far = 0
  fly(m, elevation, (from, to, part) => {
    const end = to.t > at.t ? at : to
    const top = from.vy > 0 && end.vy < 0 ? part(root((h) => part(h).vy, 0, end.t - from.t)) : end
    apex = Math.max(apex, top.y)
    far = Math.max(far, Math.hypot(top.x, top.y))
    return end === at
  })
  if (far > m.maxDistance + 0.01) return undefined
  return { elevationDeg: elevation * DEG, tof: at.t, impactV: speed(at), impactAngleDeg: -Math.atan2(at.vy, at.vx) * DEG, apex }
}

/** Both elevations that put the round through (X, dh), or nothing if it is beyond the shell. */
function layings(m: Model, X: number, dh: number, highLimit = Math.PI / 2): { low: number; high?: number } | null {
  const los = Math.atan2(dh, X)
  const miss = (e: number) => pass(m, e, X, dh).miss
  let split = (los + Math.PI / 2) / 2 // the best angle without drag, so nearly always good enough
  let top = miss(split)
  if (top < 0) {
    split = peak((e) => reach(m, e, dh), los, Math.PI / 2, (x) => x >= X).x
    top = miss(split)
  }
  if (top < 0) return null
  const low = root(miss, los, split, undefined, top, CLOSE)
  if (highLimit <= split || miss(highLimit) > 0) return { low }
  return { low, high: root(miss, split, Math.PI / 2, top, undefined, CLOSE) }
}

/** Sight distance whose holdover is h. Odd in h, so a gun laid under the target still gets a usable correction. */
function sightOf(m: Model, h: number): number {
  if (h === 0) return 0
  if (h < 0) return -sightOf(m, -h)
  if (h > 0.3 && h > flatBest(m).elevation) return NaN // 0.3 only saves the search for ordinary shots
  const x = reach(m, h, 0)
  return x < 0 ? NaN : x
}

export function elevationForSight(shell: Shell, sightRange: number, lineOfSightDeg: number): number {
  const m = modelOf(shell)
  if (shell.guided || sightRange === 0) return lineOfSightDeg
  const R = Math.abs(sightRange)
  const best = flatBest(m)
  const h = R >= best.range ? best.elevation : root((e) => pass(m, e, R, 0).miss, 0, best.elevation, undefined, undefined, CLOSE)
  return lineOfSightDeg + Math.sign(sightRange) * h * DEG
}

function furthest(m: Model, dh: number, lo: number, hi: number): number {
  const cap = m.maxDistance > Math.abs(dh) ? Math.sqrt(m.maxDistance ** 2 - dh ** 2) : 0
  if (Number.isFinite(cap) && pass(m, Math.min(Math.max(Math.PI / 5, lo), hi), cap, dh).miss >= 0) return cap
  const far = (e: number) => reach(m, e, dh)
  // The best angle may be the end of the gun's travel, which the search only approaches.
  return Math.min(cap, Math.max(0, far(lo), far(hi), peak(far, lo, hi).y))
}

export function solve(shell: Shell, q: { range: number; dh: number; pitch?: [number, number] }): Solution {
  const m = modelOf(shell)
  const { range, dh } = q
  const [lo, hi] = (q.pitch ?? [-90, 90]).map((d) => d / DEG) as [number, number]
  const los = Math.atan2(dh, range)
  const within = (e: number | undefined): e is number => e !== undefined && e >= lo - 1e-9 && e <= hi + 1e-9
  const slant = Math.hypot(range, dh)
  const none = { lineOfSightDeg: los * DEG, holdoverMil: NaN, sightRange: NaN }

  if (shell.guided) {
    const maxRange = Number.isFinite(m.maxDistance) ? Math.sqrt(Math.max(m.maxDistance ** 2 - dh ** 2, 0)) : Infinity
    if (slant > m.maxDistance) return { ...none, status: 'out-of-range', maxRange }
    return { status: within(los) ? 'ok' : 'gun-limit', low: { ...arc(m, los, range, dh)!, ...(pass(m, los, range, dh).at.x < range - 1 ? { tof: NaN, impactV: NaN } : {}) }, lineOfSightDeg: los * DEG, holdoverMil: 0, sightRange: range, maxRange }
  }
  if (range < 1) {
    // Muzzle on the target: the bore line is the answer.
    const low = { elevationDeg: los * DEG, tof: slant / Math.max(m.v0, 1), impactV: m.v0, impactAngleDeg: -los * DEG, apex: Math.max(dh, 0) }
    return { status: 'ok', low, lineOfSightDeg: los * DEG, holdoverMil: 0, sightRange: range, maxRange: furthest(m, dh, lo, hi) }
  }

  const maxRange = furthest(m, dh, lo, hi)
  const e = slant > m.maxDistance ? null : layings(m, range, dh, hi)
  if (!e) return { ...none, status: 'out-of-range', maxRange }
  const ok = within(e.low) || within(e.high)
  const low = !ok || within(e.low) ? arc(m, e.low, range, dh) : undefined
  const high = !ok || within(e.high) ? arc(m, e.high, range, dh) : undefined
  if (!low && !high) return { ...none, status: 'out-of-range', maxRange }
  const holdover = (low ? e.low : e.high!) - los
  return {
    status: ok ? 'ok' : 'gun-limit',
    low,
    high,
    lineOfSightDeg: los * DEG,
    holdoverMil: holdover * 1000,
    sightRange: low ? sightOf(m, holdover) : NaN,
    maxRange,
  }
}

/** Flat ground, from one step out to maxRange or the end of the shell's reach. */
export function rangeTable(shell: Shell, maxRange: number, step: number): RangeRow[] {
  const m = modelOf(shell)
  const best = flatBest(m)
  const rows: RangeRow[] = []
  let e = 0
  for (let range = step; range <= Math.min(maxRange, m.maxDistance); range += step) {
    if (!shell.guided) {
      if (range >= best.range) break
      e = root((x) => pass(m, x, range, 0).miss, 0, best.elevation, undefined, undefined, CLOSE)
    }
    const { at } = pass(m, e, range, -1)
    if (at.x < range - 1) break
    rows.push({ range, elevationDeg: e * DEG, mil: e * 1000, tof: at.t, v: speed(at), drop: range * Math.tan(e), pen: penAt(shell, range) })
  }
  return rows
}

/** The target is a plane targetHeight tall, centred on dh. Without terrain the ground runs straight from the gun to its foot. */
export function fire(shell: Shell, q: { gunElevationDeg: number; range: number; dh: number; targetHeight: number; terrain?: (x: number) => number }): ShotResult {
  const m = modelOf(shell)
  const { range, dh } = q
  const half = q.targetHeight / 2 + 1e-3
  const ground = q.terrain ?? ((x: number) => (x < range ? (dh * x) / range : dh) - half)
  const elevation = q.gunElevationDeg / DEG
  const los = Math.atan2(dh, range)

  const points = [{ t: 0, x: 0, y: 0, v: m.v0 }]
  /** Height at the target's distance, as if there were no ground. */
  let height: number | undefined
  let landed: (typeof points)[number] | undefined
  let hit = false
  /** Deleted in the air at maxDistance. */
  let expired = false
  fly(m, elevation, (from, to) => {
    const [a, b] = [point(from), point(to)]
    const between = (f: number) => ({ t: a.t + f * (b.t - a.t), x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y), v: a.v + f * (b.v - a.v) })
    if (!landed) {
      const past = (f: number) => Math.hypot(between(f).x, between(f).y) - m.maxDistance
      const life = past(1) > 0 ? root(past, 0, 1, undefined, undefined, 1e-4) : 1 // the part of this step it lives to fly
      const n = Math.ceil((life * Math.hypot(b.x - a.x, b.y - a.y)) / 2) // look at the ground every 2 m
      for (let i = 1; i <= n && !landed; i++) {
        const under = (f: number) => ground(between(f).x) - between(f).y
        const [f, g] = [((i - 1) / n) * life, (i / n) * life]
        if (!(under(g) >= 0)) continue // also when the ground is unknown there
        landed = between(under(f) < 0 ? root(under, f, g, undefined, undefined, 1e-4) : f)
      }
      if (!landed && life < 1) {
        landed = between(life)
        expired = true
      }
      points.push(landed ?? b)
    }
    if (height === undefined && b.x >= range) {
      const at = between(b.x > a.x ? (range - a.x) / (b.x - a.x) : 1)
      height = at.y
      // The last 3 m of ground are the target's own footing.
      if (Math.abs(at.y - dh) <= half && (!landed || landed.x > range - (expired ? 0.01 : 3))) {
        landed = { ...at, x: range }
        hit = true
        while (points.length && points.at(-1)!.x >= range) points.pop()
        points.push(landed)
      }
    }
    return !!landed && (height !== undefined || b.y < Math.min(dh, landed.y) - 300)
  }, DRAW_DT)

  const impact = landed ?? points.at(-1)!
  const missVertical = (height ?? impact.y) - dh
  const outcome = hit ? 'hit' : missVertical < -half || height === undefined || (expired && impact.x < range) ? 'short' : impact.x < range ? 'blocked' : 'over'
  const need = shell.guided ? 0 : range < 1 ? range : Math.hypot(range, dh) > m.maxDistance ? NaN : sightOf(m, (layings(m, range, dh, 0)?.low ?? NaN) - los)
  return {
    outcome,
    trajectory: { points },
    impact,
    missAlong: impact.x - range,
    missVertical,
    sightCorrection: shell.guided ? 0 : need - sightOf(m, elevation - los),
    pen: penAt(shell, Math.hypot(impact.x, impact.y)),
  }
}

/** Penetration at 0 degrees from the shell's table. Undefined past its end, unless the table is flat or a single value (shaped charges). */
export function penAt(shell: Shell, range: number): number | undefined {
  const table = shell.pen
  if (!table?.length) return undefined
  const last = table.at(-1)!
  if (range > last[0] && (table.at(-2) ?? last)[1] !== last[1]) return undefined
  return lerpTable(table, range)
}
