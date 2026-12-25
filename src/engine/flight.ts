import type { Shell } from '../types'

/** Point-mass flight as War Thunder does it. Sources and checks: docs/ballistics.md. Radians in here, degrees in index.ts. */

export const GRAVITY = 9.81
/** The game takes one density per shot, not one per height. */
export const AIR_DENSITY = 1.225
/** What the game uses for a shell whose file states no Cx. */
export const DEFAULT_CX = 0.35
const SPEED_OF_SOUND = 340
const MAX_TIME = 600
/** Fixed, whatever dt is, so that solving and drawing agree to the last digit. */
const BURN_STEPS = 20

/** Drag of rockets and missiles as a share of their Cx, by Mach number. A published fit to missile tables, not the game's own curve. */
const ROCKET_DRAG: [number, number][] = [[0.8, 0.322], [1.2, 0.602], [1.8, 0.478], [2.5, 0.412], [3.5, 0.326]]

export interface State { t: number; x: number; y: number; vx: number; vy: number }

export interface Model {
  v0: number
  /** Drag deceleration is drag * v^2 / mass. */
  drag: number
  mass: number
  massEnd: number
  thrust: number
  burn: number
  topSpeed: number
  gravity: number
  machDrag: boolean
  maxDistance: number
  dt: number
  /** Elevation of greatest range on flat ground, and that range. Filled on first use. */
  flat?: { elevation: number; range: number }
}

/** Linear interpolation in a sorted table, held flat outside it. */
export function lerpTable(table: [number, number][], x: number): number {
  let i = 0
  while (i < table.length && table[i]![0] < x) i++
  if (i === 0) return table[0]![1]
  if (i === table.length) return table[i - 1]![1]
  const [a, p] = table[i - 1]!
  const [b, q] = table[i]!
  return p + ((q - p) * (x - a)) / (b - a)
}

const models = new WeakMap<Shell, Model>()

export function modelOf(s: Shell): Model {
  let m = models.get(s)
  if (m) return m
  const r = s.rocket
  const drag = (AIR_DENSITY * (s.cx ?? DEFAULT_CX) * Math.PI * s.dragCaliber ** 2) / 8
  const v = Math.max(s.v0, r?.endSpeed ?? 0, 20)
  m = {
    v0: s.v0,
    drag,
    mass: s.mass,
    massEnd: r?.massEnd ?? s.mass,
    thrust: r?.thrust ?? 0,
    burn: r?.burnTime ?? 0,
    topSpeed: r?.endSpeed || Infinity,
    gravity: s.guided ? 0 : GRAVITY,
    machDrag: !!r,
    maxDistance: s.maxDistance ?? Infinity,
    // Small against both time scales of the flight: drag, and gravity bending the path.
    dt: Math.min(Math.max(0.1 / ((drag / s.mass) * v + GRAVITY / v), 0.01), 0.2),
  }
  models.set(s, m)
  return m
}

// Acceleration, returned through these two: this is the inner loop of everything, and allocating here costs a third of the time.
let ax = 0
let ay = 0
function accelerate(m: Model, burning: boolean, t: number, vx: number, vy: number, dirX: number, dirY: number): void {
  const v = Math.sqrt(vx * vx + vy * vy)
  const mass = burning ? m.mass + ((m.massEnd - m.mass) * Math.min(t, m.burn)) / m.burn : m.massEnd
  const k = ((m.machDrag ? m.drag * lerpTable(ROCKET_DRAG, v / SPEED_OF_SOUND) : m.drag) * v) / mass
  ax = -k * vx
  ay = -k * vy - m.gravity
  if (burning) {
    // The body has no time to swing round during the short burn, so it pushes where the launcher pointed it.
    ax += (m.thrust / mass) * dirX
    ay += (m.thrust / mass) * dirY
  }
}

/** One RK4 step of length h, from a launcher pointing along (dirX, dirY). */
function step(m: Model, s: State, h: number, dirX: number, dirY: number): State {
  const { t, x, y, vx, vy } = s
  const burning = t < m.burn
  accelerate(m, burning, t, vx, vy, dirX, dirY)
  const a1 = ax, b1 = ay
  accelerate(m, burning, t + h / 2, vx + (a1 * h) / 2, vy + (b1 * h) / 2, dirX, dirY)
  const a2 = ax, b2 = ay
  accelerate(m, burning, t + h / 2, vx + (a2 * h) / 2, vy + (b2 * h) / 2, dirX, dirY)
  const a3 = ax, b3 = ay
  accelerate(m, burning, t + h, vx + a3 * h, vy + b3 * h, dirX, dirY)
  const n = {
    t: t + h,
    x: x + h * vx + (h * h * (a1 + a2 + a3)) / 6,
    y: y + h * vy + (h * h * (b1 + b2 + b3)) / 6,
    vx: vx + (h * (a1 + 2 * a2 + 2 * a3 + ax)) / 6,
    vy: vy + (h * (b1 + 2 * b2 + 2 * b3 + ay)) / 6,
  }
  if (burning) {
    const over = Math.hypot(n.vx, n.vy) / m.topSpeed
    if (over > 1) { n.vx /= over; n.vy /= over }
  }
  return n
}

/**
 * Flies the shell, calling visit(from, to, part) for every step. part(h) is the state h seconds into the step.
 * Stops when visit returns true or the time runs out.
 */
export function fly(m: Model, elevation: number, visit: (from: State, to: State, part: (h: number) => State) => boolean, dt = m.dt): void {
  const [c, s] = [Math.cos(elevation), Math.sin(elevation)]
  let from: State = { t: 0, x: 0, y: 0, vx: m.v0 * c, vy: m.v0 * s }
  while (from.t < MAX_TIME) {
    const here = from
    const h = here.t < m.burn ? m.burn / BURN_STEPS : dt
    const to = step(m, here, h, c, s)
    // Land exactly on burn-out, or rounding leaves a sliver of a step.
    if (Math.abs(m.burn - to.t) < 1e-9) to.t = m.burn
    if (visit(here, to, (q) => step(m, here, q, c, s))) return
    from = to
  }
}

/** Root of f between a and b, which must bracket it. False position with a bisection every third turn, so it cannot stall. Done when |f| < tolerance. */
export function root(f: (x: number) => number, a: number, b: number, fa = f(a), fb = f(b), tolerance = 1e-9): number {
  for (let i = 0; i < 80 && fa !== 0 && Math.abs(b - a) > 1e-13; i++) {
    const x = i % 3 === 2 || !Number.isFinite(fa + fb) ? (a + b) / 2 : b - (fb * (b - a)) / (fb - fa)
    const fx = f(x)
    if (Math.abs(fx) < tolerance) return x
    if (Math.sign(fx) === Math.sign(fb)) fa /= 2
    else { a = b; fa = fb }
    b = x
    fb = fx
  }
  return fa === 0 ? a : b
}

/** Largest f between a and b for a function with one peak. Stops early once good(f) holds. */
export function peak(f: (x: number) => number, a: number, b: number, good: (y: number) => boolean = () => false): { x: number; y: number } {
  const R = (Math.sqrt(5) - 1) / 2
  let [p, q] = [b - R * (b - a), a + R * (b - a)]
  let [fp, fq] = [f(p), f(q)]
  while (b - a > 1e-4 && !good(Math.max(fp, fq))) {
    if (fp > fq) { b = q; q = p; fq = fp; p = b - R * (b - a); fp = f(p) } else { a = p; p = q; fp = fq; q = a + R * (b - a); fq = f(q) }
  }
  return fp > fq ? { x: p, y: fp } : { x: q, y: fq }
}

/** The state at distance X, and how far above dh that is. A round that will not get there has its last heading extended, so miss stays smooth. */
export function pass(m: Model, elevation: number, X: number, dh: number): { at: State; miss: number } {
  let at!: State
  let miss = -Infinity
  const floor = dh - X / 2 - 100
  fly(m, elevation, (from, to, part) => {
    at = to.x < X ? to : part(root((h) => part(h).x - X, 0, to.t - from.t, from.x - X, to.x - X))
    if (to.x < X && (to.vy >= 0 || to.y >= floor)) return false
    miss = at.y - dh + (at.x < X - 1e-6 ? ((X - at.x) * at.vy) / Math.max(at.vx, 1e-6) : 0)
    return true
  })
  return { at, miss }
}

/** Distance at which the round comes down to height dh. Negative when it never climbs that high: then it is the height missing. */
export function reach(m: Model, elevation: number, dh: number): number {
  let x = 0
  fly(m, elevation, (from, to, part) => {
    if (to.vy >= 0 || to.y >= dh) return false
    // Work from the top of the path: the launch point itself is at height 0 and must not count as a landing.
    const h = from.vy > 0 ? root((q) => part(q).vy, 0, to.t - from.t, from.vy, to.vy) : 0
    const top = part(h)
    // A rocket fired from rest sags below the muzzle before it picks up speed. That is not a landing either.
    if (top.y <= dh && to.t < m.burn) return false
    x = top.y < dh ? top.y - dh : part(root((q) => part(q).y - dh, h, to.t - from.t, top.y - dh, to.y - dh)).x
    return true
  })
  return x
}

/** Elevation of greatest range on flat ground, and that range. Ignores maxDistance: it only bounds sight settings. */
export function flatBest(m: Model): { elevation: number; range: number } {
  if (!m.flat) {
    const best = peak((e) => reach(m, e, 0), 0, Math.PI / 2)
    m.flat = { elevation: best.x, range: best.y }
  }
  return m.flat
}
