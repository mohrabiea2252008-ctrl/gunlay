import { create2d } from './canvas2d'
import { createGl, type Light } from './gl'
import { KIND, Pool, SPRITE, type Rgb, type Spawn } from './pool'

export { recoil, type Pose, type Recoil, type RecoilInput } from './recoil'

/**
 * Gun fire, smoke, dust, tracers and strikes on one fixed, full-page, click-through canvas.
 * All positions are CSS px from the top left of the canvas. Angles are degrees, 0 = right, positive = up,
 * the same as `Art.muzzle`. The loop runs only while something is alive.
 */

export interface Point { x: number; y: number }
export interface Box extends Point { w: number; h: number }

export interface FxOptions {
  /** Light air movement in px/s. */
  wind?: Point
  /** Colour of the dust raised under the hull, 0 to 1 each. Dry earth by default. */
  dust?: Rgb
  /** Follows the visitor's system setting when left out. */
  reducedMotion?: boolean
  /** Highest device pixel ratio drawn. Smoke is soft, so 1.5 is plenty. */
  maxDpr?: number
  /** 'canvas' forces the plain fallback. */
  renderer?: 'auto' | 'canvas'
}

export interface MuzzleOptions extends Point {
  angle: number
  /** mm */
  calibre: number
  /** Bounds of the drawn vehicle (not of the transparent picture around it). Its bottom edge is the ground. */
  tank: Box
  /** Rounds in the burst. By default 1, 4 for 15 to 35 mm, 7 below. Set it for a single-shot gun of a small calibre. */
  rounds?: number
  /** Rounds per minute inside the burst. */
  rpm?: number
}

export interface TracerOptions {
  from: Point
  to: Point
  ms: number
  calibre?: number
  /** A missile keeps its motor lit and leaves a smoke trail. */
  kind?: 'shell' | 'missile'
  onArrive?: () => void
}

export type ImpactKind = 'hit' | 'ground' | 'water' | 'ricochet'
export interface ImpactOptions extends Point {
  kind: ImpactKind
  /** About the radius of the cloud in px. */
  size: number
  /** Direction the round was flying. Throws dirt and sparks onwards. */
  angle?: number
}

export interface Fx {
  /** Fires the gun. Returns when each round leaves, in ms from now, for tracers and recoil(). */
  muzzle(o: MuzzleOptions): { shots: number[] }
  /** A missile leaves its tube, lights its motor and flies out of sight. `scale` 1 suits a tank picture 420 px wide. */
  launch(o: Point & { angle: number; scale?: number }): void
  tracer(o: TracerOptions): void
  impact(o: ImpactOptions): void
  /** Call once a frame while the vehicle moves. x and w are its drawn extent, y the ground, dir 1 = moving right, amount 0 to 1. */
  dust(o: Point & { w: number; dir: 1 | -1; amount: number }): void
  /** Call when the canvas changes size. Reads its CSS size. */
  resize(): void
  destroy(): void
}

const CAPACITY = 900
const between = (a: number, b: number) => a + (b - a) * Math.random()
/** Falls off towards both ends, so sprays look thrown instead of evenly spread. */
const spread = (a: number) => (Math.random() + Math.random() + Math.random() - 1.5) * (a / 1.5)
const shade = (c: Rgb, by = 0.1): Rgb => {
  const k = 1 + between(-by, by)
  return [c[0] * k, c[1] * k, c[2] * k]
}

const POWDER: Rgb = [0.68, 0.665, 0.63]
const HOT_POWDER: Rgb = [0.56, 0.525, 0.47]
const MOTOR: Rgb = [0.78, 0.77, 0.74]
const EARTH: Rgb = [0.67, 0.6, 0.5]
const SOOT: Rgb = [0.33, 0.315, 0.295]
const SPRAY: Rgb = [0.86, 0.9, 0.92]

interface TimedLight extends Light { age: number; life: number; peak: number }
interface Flight {
  from: Point; to: Point; start: number; ms: number
  missile: boolean; calibre: number; trail: number; done?: () => void
  /** Leaving the tube: speeds up and shrinks away. Otherwise crosses at an even speed. */
  leaving: boolean; scale: number
}

export function createFx(canvas: HTMLCanvasElement, options: FxOptions = {}): Fx {
  const wind = options.wind ?? { x: 16, y: -5 }
  const dustColor = options.dust ?? EARTH
  const pool = new Pool(CAPACITY)
  const sprites = new Float32Array((CAPACITY + 40) * SPRITE)
  const lights: TimedLight[] = []
  let flights: Flight[] = []
  let frame = 0
  let last = 0
  let lastDust = 0
  let owedDust = 0
  let dead = false

  const wake = () => {
    if (frame || dead) return
    last = performance.now()
    frame = requestAnimationFrame(tick)
  }
  const gl = options.renderer === 'canvas' ? null : createGl(canvas, CAPACITY + 40, wake)
  const renderer = gl ?? create2d(canvas)
  const media = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
  const reduced = () => options.reducedMotion ?? media?.matches ?? false

  const add = (s: Spawn) => pool.spawn(s)
  const light = (x: number, y: number, reach: number, peak: number, life: number, delay = 0) =>
    lights.push({ x, y, reach, power: 0, peak, life, age: -delay })

  function resize() {
    renderer?.resize(canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight, Math.min(devicePixelRatio || 1, options.maxDpr ?? 1.5))
    wake()
  }

  function tick(now: number) {
    frame = 0
    // After a pause (hidden tab, busy page) catch up by at most a quarter second.
    let left = Math.min(0.25, Math.max(0, (now - last) / 1000))
    last = now
    while (left > 0) {
      const dt = Math.min(left, 1 / 30)
      pool.step(dt, now / 1000, wind.x, wind.y)
      left -= dt
      for (let i = lights.length - 1; i >= 0; i--) {
        const l = lights[i]!
        l.age += dt
        l.power = l.age <= 0 ? 0 : l.peak * Math.exp((-3.2 * l.age) / l.life)
        if (l.age > l.life * 1.6) lights.splice(i, 1)
      }
    }
    let count = pool.write(sprites, 0)
    const arrived: (() => void)[] = []
    flights = flights.filter((f) => {
      const t = Math.min(1, Math.max(0, (now - f.start) / f.ms))
      count = fly(f, t, count)
      if (t < 1) return true
      if (f.done) arrived.push(f.done)
      return false
    })
    lights.sort((a, b) => b.power - a.power)
    renderer?.draw(sprites, count, lights)
    if (pool.count || flights.length || lights.length) frame = requestAnimationFrame(tick)
    for (const f of arrived) f()
  }

  function put(n: number, x: number, y: number, rx: number, ry: number, rot: number, opacity: number, kind: number, heat: number, color: Rgb = SOOT): number {
    if ((n + 1) * SPRITE > sprites.length) return n
    sprites.set([x, y, rx, ry, rot, 0, opacity, 0, color[0], color[1], color[2], kind, heat, (n * 0.37) % 1, 0.1, 0], n * SPRITE)
    return n + 1
  }

  /** Draws one round in flight and drops its trail. */
  function fly(f: Flight, t: number, n: number): number {
    const dx = f.to.x - f.from.x
    const dy = f.to.y - f.from.y
    const way = Math.hypot(dx, dy) || 1
    const rot = Math.atan2(dy, dx)
    const s = f.leaving ? 0.16 * t + 0.84 * t * t : t
    const x = f.from.x + dx * s
    const y = f.from.y + dy * s
    const gone = s * way
    const cos = dx / way
    const sin = dy / way
    if (f.missile) {
      const lit = !f.leaving || t > 0.14
      const step = 5 * f.scale
      if (lit) {
        const size = f.scale * (f.leaving ? 1 - 0.55 * s : 0.62)
        const thin = f.leaving ? 1 - 0.75 * s : 0.7
        for (; f.trail < gone - 8 * size; f.trail += step) {
          add({
            x: f.from.x + cos * f.trail + between(-1, 1), y: f.from.y + sin * f.trail + between(-1, 1),
            vx: -cos * between(20, 50) + spread(7), vy: -sin * between(20, 50) + spread(7), drag: 3, wind: 1, swirl: 26, rise: 3,
            r0: 4.5 * size, r1: between(13, 22) * size, grow: 2.6, soft: 0.9, life: between(1.1, 2.3), opacity: 0.42 * thin,
            color: shade(MOTOR, 0.06), heat: 0.55, cool: 34, rot: between(0, 6.3), spin: spread(0.8),
          })
        }
        const flicker = between(0.8, 1.15)
        n = put(n, x - cos * 13 * size, y - sin * 13 * size, 11 * size * flicker, 3.6 * size, rot + Math.PI, 1 - t * 0.5, KIND.flash, 0.95)
        light(x, y, 46 * size, 0.5, 0.03)
      }
      const body = f.scale * (f.leaving ? 1 - 0.55 * s : 0.62)
      if (t < 1) n = put(n, x, y, 7.5 * body, 1.7 * body, rot, f.leaving ? Math.min(1, (1 - t) * 4) : 1, KIND.mark, 0, [0.2, 0.2, 0.19])
      return n
    }
    const cal = Math.min(1.5, Math.max(0.35, (f.calibre / 120) ** 0.5))
    // Length covered in 50 ms, so a slow shell is a dot and a fast one a line.
    const long = Math.min(gone, Math.max(16 * cal, Math.min(110, (way / f.ms) * 50)))
    if (long < 1) return n
    n = put(n, x - cos * long * 0.5, y - sin * long * 0.5, long * 0.5, 4 * cal, rot, 0.95, KIND.streak, 0.95)
    if (f.calibre >= 57) {
      for (; f.trail < gone - long; f.trail += 9) {
        add({
          x: f.from.x + cos * f.trail, y: f.from.y + sin * f.trail, r0: 1.6 * cal, r1: between(4, 6.5) * cal, soft: 1, grow: 3,
          life: between(0.35, 0.7), opacity: 0.2, color: POWDER, wind: 0.6, drag: 3, vx: spread(5), vy: spread(5), rot: between(0, 6.3),
        })
      }
    }
    return n
  }

  /** Reduced motion: one soft light that stays where it is. */
  function stillFlash(x: number, y: number, r: number) {
    add({ kind: KIND.glow, x, y, r0: r, life: 0.32, fadeIn: 0.05, opacity: 0.8, color: [1, 0.95, 0.83] })
    wake()
  }

  function shot(o: MuzzleOptions, delay: number, burst: boolean) {
    const unit = o.tank.w / 420
    const c = o.calibre
    // Everything hangs on one length: how far the gas is thrown. 120 mm = 1.
    const s = (c / 120) ** 0.76 * unit
    const long = 192 * s
    const a = (-o.angle * Math.PI) / 180
    const cos = Math.cos(a)
    const sin = Math.sin(a)
    const big = c >= 50
    const at = (along: number, side: number): Point => ({ x: o.x + cos * along - sin * side, y: o.y + sin * along + cos * side })
    const jet = (dir: number, length: number, wide: number, life: number, heat: number, wait = 0) => {
      const cx = Math.cos(a + dir)
      const cy = Math.sin(a + dir)
      add({
        kind: KIND.flash, x: o.x + (cx * length) / 2, y: o.y + (cy * length) / 2, vx: cx * length * 1.6, vy: cy * length * 1.6,
        r0: length * 0.36, r1: length * 0.54, grow: 55, squash: wide, rot: a + dir, life, delay: delay + wait, heat, cool: 1.5 / life,
      })
    }
    const glow = 0.03 + 0.055 * Math.min(1.25, (c / 120) ** 0.7) // 38 ms for 7.62 mm, 85 ms for 120 mm
    jet(0, long * between(0.8, 0.95), between(0.4, 0.48), glow * 0.85, 1.12)
    jet(spread(0.1), long * between(0.42, 0.52), between(0.5, 0.6), glow * 0.7, 1.2)
    // Pressure front: a hair-thin rim, gone in five frames.
    if (big) add({ kind: KIND.ring, ...at(long * 0.3, 0), r0: long * 0.5, r1: long * 2.4, grow: 13, life: 0.08, delay, opacity: 0.05, color: [0.95, 0.95, 0.92] })
    light(o.x + cos * long * 0.4, o.y + sin * long * 0.4, long * 1.5, big ? 2.2 : 1.4, glow * 1.5, delay)

    // The cloud: fast in the middle, slower at the rim, stopped by the air within a third of a second.
    // The first part of it is still burning and makes the body of the flash.
    const n = big ? Math.round(16 + 26 * Math.min(1.4, s)) : burst ? 6 : 9
    const burning = Math.round(n * 0.42)
    for (let i = 0; i < n; i++) {
      const hot = i < burning
      const k = hot ? 0 : (i - burning) / (n - burning)
      const side = spread(1)
      const along = hot ? (i + Math.random()) / burning : Math.random()
      const drag = between(7, 11)
      const angle = a + side * (hot ? 0.3 : 0.42)
      const from = hot ? at(long * (0.05 + 0.5 * along), side * long * 0.16 * Math.sqrt(along)) : at(long * between(0.02, 0.2), side * long * 0.06)
      const reach = long * (hot ? 0.2 + 0.75 * along : between(0.2, 1.75) * (1 - 0.4 * k)) * (1 - 0.5 * Math.abs(side))
      add({
        ...from, vx: Math.cos(angle) * reach * drag, vy: Math.sin(angle) * reach * drag, drag, wind: between(0.7, 1.3),
        r0: long * (hot ? 0.1 + 0.11 * Math.sin(along * 2.6) : 0.07), r1: long * (big ? between(0.22, 0.46) : between(0.4, 0.75)), soft: big ? between(0, 0.35) : 0.85, grow: hot ? between(8, 12) : between(4, 7),
        rot: hot ? a + spread(0.5) + (i % 2) * Math.PI : between(0, 6.3), spin: hot ? spread(0.5) : side * 2 + spread(0.3), squash: hot ? between(0.62, 0.8) : 1, delay: delay + k * (big ? 0.08 : 0.02),
        life: (big ? between(1.8, 3.2) : between(1.1, 2)) * (0.8 + 0.2 * Math.min(1.2, s)),
        rise: between(5, 17), swirl: big ? 85 : 30, opacity: big ? between(0.32, 0.54) : between(0.24, 0.38), fadeIn: hot ? 0 : 0.025,
        color: shade(Math.random() < 0.4 ? HOT_POWDER : POWDER, 0.08), heat: hot ? between(1.1, 1.4) : 0, cool: between(15, 22) / Math.min(1, (glow / 0.085) ** 0.8),
      })
    }
    if (big) {
      // Smoke keeps seeping from the bore.
      for (let i = 0; i < 9; i++) {
        add({
          ...at(3 * s, 0), vx: cos * between(26, 60) * s, vy: sin * 40 * s, drag: 1.6, wind: 1, r0: 3.5 * s, r1: between(15, 27) * s, grow: 1.6,
          delay: delay + 0.12 + i * 0.1, life: between(1.1, 1.8), rise: 13, swirl: 24, opacity: 0.3 * (1 - i / 11), fadeIn: 0.12, color: shade(POWDER), rot: between(0, 6.3), spin: spread(0.8),
        })
      }
    }

    // Dust: the blast strikes the ground ahead of the hull, and the jolt shakes it loose under the tracks.
    const ground = o.tank.y + o.tank.h * 0.965
    const height = Math.max(20, ground - o.y)
    const force = Math.min(1, (long * 1.15) / height) * (burst ? 0.45 : 1)
    const blown = Math.round(24 * force * Math.min(1.25, c / 95))
    for (let i = 0; i < blown; i++) {
      const side = spread(1.15) + 0.12
      const drag = between(3.6, 6)
      add({
        x: o.x + cos * long * 0.3 + side * long * 0.34, y: ground - between(0, 5) * unit, floor: ground + 3 * unit,
        vx: side * long * between(0.7, 1.3) * drag, vy: -between(20, 170) * s, drag, wind: 0.9, squash: between(0.6, 0.85),
        r0: 11 * s, r1: between(36, 78) * s, soft: between(0.3, 0.7), grow: between(2.6, 4.4), delay: delay + 0.03 + Math.abs(side) * 0.05, life: between(1.2, 2.6),
        rise: between(4, 16), swirl: 40, opacity: between(0.2, 0.36) * force, fadeIn: 0.09, color: shade(dustColor), spin: spread(0.7), rot: spread(0.5),
      })
    }
    if (big) {
      const shaken = Math.round(13 * Math.min(1.3, c / 110))
      for (let i = 0; i < shaken; i++) {
        const u = Math.random()
        add({
          x: o.tank.x + o.tank.w * (0.05 + 0.9 * u), y: ground - between(0, 6) * unit, floor: ground + 3 * unit,
          vx: (u - 0.5) * 120 * s, vy: -between(4, 24) * s, drag: 3, wind: 0.7, squash: between(0.4, 0.6),
          r0: 7 * unit, r1: between(24, 48) * s, soft: 0.7, grow: 3, delay: delay + 0.05 + 0.07 * (1 - u), life: between(0.9, 1.8),
          rise: 3, swirl: 16, opacity: between(0.12, 0.24), fadeIn: 0.1, color: shade(dustColor), rot: spread(0.4), spin: spread(0.4),
        })
      }
    }
  }

  const api: Fx = {
    muzzle(o) {
      const rounds = Math.max(1, Math.round(o.rounds ?? (o.calibre < 15 ? 7 : o.calibre <= 35 ? 4 : 1)))
      const gap = 60000 / (o.rpm ?? (o.calibre < 15 ? 700 : 480))
      const shots = Array.from({ length: rounds }, (_, i) => Math.round(i * gap))
      if (dead) return { shots }
      if (reduced()) {
        stillFlash(o.x, o.y, Math.max(12, 62 * (o.calibre / 120) ** 0.76 * (o.tank.w / 420)))
        return { shots }
      }
      wake()
      for (const ms of shots) shot(o, ms / 1000, rounds > 1)
      return { shots }
    },

    launch({ x, y, angle, scale = 1 }) {
      if (dead) return
      if (reduced()) return stillFlash(x, y, 44 * scale)
      wake()
      const a = (-angle * Math.PI) / 180
      const cos = Math.cos(a)
      const sin = Math.sin(a)
      light(x, y, 90 * scale, 1.4, 0.14)
      add({ kind: KIND.flash, x: x - cos * 14 * scale, y: y - sin * 14 * scale, r0: 14 * scale, r1: 26 * scale, grow: 40, squash: 0.5, rot: a + Math.PI, life: 0.09, heat: 1, cool: 16 })
      // Ejection charge: most of it leaves behind the tube, a little in front.
      for (let i = 0; i < 26; i++) {
        const back = i < 18
        const dir = a + (back ? Math.PI : 0) + spread(back ? 0.45 : 0.7)
        const reach = between(14, back ? 108 : 46) * scale
        const drag = between(5, 8)
        add({
          x: x + (back ? -cos * 16 * scale : 0), y: y + (back ? -sin * 16 * scale : 0), vx: Math.cos(dir) * reach * drag, vy: Math.sin(dir) * reach * drag, drag, wind: 1,
          r0: 6 * scale, r1: between(22, 50) * scale, soft: between(0.1, 0.5), grow: between(3, 6), life: between(1.2, 2.4), delay: (i % 18) * 0.005, rise: between(5, 13), swirl: 45,
          opacity: between(0.3, 0.46), fadeIn: 0.02, color: shade(MOTOR, 0.07), heat: i % 3 === 0 ? 0.75 : 0, cool: 24, rot: between(0, 6.3), spin: spread(1.4),
        })
      }
      const range = 560 * scale
      flights.push({ from: { x, y }, to: { x: x + cos * range, y: y + sin * range }, start: performance.now(), ms: 780, missile: true, calibre: 120, trail: 24 * scale, leaving: true, scale })
    },

    tracer({ from, to, ms, calibre = 120, kind = 'shell', onArrive }) {
      if (dead) return
      const still = reduced()
      flights.push({
        from: still ? to : { ...from }, to: { ...to }, start: performance.now(), ms: Math.max(1, still ? Math.min(ms, 150) : ms),
        missile: kind === 'missile' && !still, calibre, trail: 6, done: onArrive, leaving: false, scale: 1,
      })
      wake()
    },

    impact({ x, y, kind, size, angle }) {
      if (dead) return
      const z = size
      const dark: Rgb = [0.12, 0.105, 0.085]
      if (reduced()) {
        stillFlash(x, y, z * 0.7)
        add({ kind: kind === 'water' ? KIND.ring : KIND.mark, x, y, r0: z * 0.42, life: 1.6, fadeIn: 0.08, opacity: 0.6, color: kind === 'water' ? SPRAY : dark })
        return
      }
      wake()
      const known = angle !== undefined
      const a = known ? (-angle * Math.PI) / 180 : -Math.PI / 2
      const on = known ? 0.45 : 0
      const cloud = (n: number, color: Rgb, o: { reach: number; r: number; life: number; opacity: number; heat?: number; soft?: number; lift?: number }) => {
        for (let i = 0; i < n; i++) {
          const dir = between(0, Math.PI * 2)
          const reach = z * o.reach * between(0.15, 1)
          const drag = between(5, 9)
          add({
            x: x + Math.cos(dir) * z * 0.06, y: y + Math.sin(dir) * z * 0.06, vx: (Math.cos(dir) + Math.cos(a) * on) * reach * drag, vy: (Math.sin(dir) + Math.sin(a) * on) * reach * drag, drag,
            wind: 0.9, r0: z * 0.08, r1: z * o.r * between(0.65, 1.2), grow: between(4, 7), life: o.life * between(0.65, 1.15), delay: Math.random() * 0.03, soft: o.soft ?? between(0, 0.4),
            rise: (o.lift ?? 8) * between(0.5, 1.4), swirl: z * 0.7, opacity: o.opacity * between(0.75, 1.1), fadeIn: 0.025, color: shade(color),
            heat: o.heat && i % 2 === 0 ? o.heat : 0, cool: 24, rot: between(0, 6.3), spin: spread(1.6),
          })
        }
      }
      const sparks = (n: number, toward: number, cone: number, speed: number) => {
        for (let i = 0; i < n; i++) {
          const dir = toward + spread(cone)
          const v = z * speed * between(0.35, 1.2)
          add({ kind: KIND.streak, x, y, vx: Math.cos(dir) * v, vy: Math.sin(dir) * v, drag: 5.5, rise: -z * 3, r0: z * between(0.07, 0.15), squash: 0.16, life: between(0.12, 0.42), heat: between(0.85, 1.05), cool: 2.6, opacity: 1 })
        }
      }
      const pop = (r: number, ms: number) => {
        // A few lumps of burning gas around a white core.
        for (let n = 0; n < 12; n++) {
          const dir = between(0, Math.PI * 2)
          const l = n < 3 ? 0 : z * r * between(0.15, 0.6)
          add({
            x: x + Math.cos(dir) * l * 0.6, y: y + Math.sin(dir) * l * 0.6, vx: Math.cos(dir) * l * 4, vy: Math.sin(dir) * l * 4, drag: 14,
            r0: z * r * (n < 3 ? 0.55 : 0.36), r1: z * r * (n < 3 ? 0.95 : between(0.45, 0.8)), grow: 24, squash: between(0.75, 1), rot: between(0, 6.3), soft: 0.5,
            life: (ms / 1000) * between(1.6, 2.6), opacity: 0.9, color: shade(SOOT), heat: between(1.2, 1.5), cool: 1500 / ms,
          })
        }
        light(x, y, z * 1.4, 2, ms / 700)
      }
      if (kind === 'hit') {
        add({ kind: KIND.mark, x, y, r0: z * 0.3, life: 2.6, opacity: 0.6, color: dark })
        sparks(18, a + Math.PI, Math.PI, 7)
        cloud(16, SOOT, { reach: 0.6, r: 0.42, life: 2.3, opacity: 0.5, heat: 0.95, lift: 12 })
        pop(0.6, 75)
      } else if (kind === 'ground') {
        add({ kind: KIND.mark, x, y, r0: z * 0.36, life: 3, opacity: 0.55, color: dark })
        cloud(18, dustColor, { reach: 0.8, r: 0.44, life: 2.4, opacity: 0.46 })
        cloud(7, SOOT, { reach: 0.35, r: 0.32, life: 1.6, opacity: 0.4, heat: 0.8 })
        pop(0.38, 60)
        // Clods.
        for (let i = 0; i < 16; i++) {
          const dir = a + between(-Math.PI, Math.PI)
          const v = z * between(1.5, 5)
          add({ kind: KIND.mark, x, y, vx: (Math.cos(dir) + Math.cos(a) * on) * v, vy: (Math.sin(dir) + Math.sin(a) * on) * v - z, drag: 3, rise: -z * 4, r0: z * between(0.015, 0.04), life: between(0.3, 0.7), opacity: 0.9, color: dark })
        }
      } else if (kind === 'water') {
        add({ kind: KIND.ring, x, y, r0: z * 0.15, r1: z * 1.05, grow: 2.4, life: 1.5, opacity: 0.55, color: SPRAY })
        add({ kind: KIND.ring, x, y, r0: z * 0.08, r1: z * 0.66, grow: 2.4, life: 1.5, delay: 0.16, opacity: 0.4, color: SPRAY })
        cloud(13, SPRAY, { reach: 0.42, r: 0.34, life: 1.1, opacity: 0.36, soft: 0.6, lift: -8 })
        for (let i = 0; i < 34; i++) {
          // Drops, thrown out and falling back.
          const dir = between(0, Math.PI * 2)
          const v = z * between(1.5, 6)
          add({ x, y, vx: Math.cos(dir) * v, vy: Math.sin(dir) * v - z * 1.2, drag: 5, rise: -z * 4, r0: z * 0.04, r1: z * between(0.05, 0.09), soft: 1, life: between(0.3, 0.75), opacity: between(0.25, 0.6), color: SPRAY })
        }
      } else {
        pop(0.3, 45)
        // Skips off: sparks go on past the plate in a narrow fan.
        sparks(16, known ? a - 0.35 : -0.7, 0.6, 10)
        sparks(5, a + Math.PI, 1.8, 4)
        cloud(5, POWDER, { reach: 0.35, r: 0.24, life: 0.9, opacity: 0.3 })
      }
    },

    dust({ x, y, w, dir, amount }) {
      if (dead || amount <= 0 || reduced()) return
      const now = performance.now()
      const dt = Math.min(0.05, Math.max(0.001, (now - lastDust) / 1000))
      lastDust = now
      wake()
      const u = w / 420
      owedDust += Math.min(1, amount) * 130 * dt
      for (; owedDust >= 1; owedDust--) {
        // Most of it boils up behind the rear sprocket, the rest runs along the track.
        const rear = Math.random() < 0.6
        const back = rear ? between(-0.02, 0.1) : between(0.1, 0.85)
        const px = dir === 1 ? x + w * back : x + w * (1 - back)
        add({
          x: px, y: y - between(0, 9) * u, floor: y + 3 * u, vx: -dir * between(20, 150) * u * (rear ? 1 : 0.4), vy: -between(8, rear ? 62 : 20) * u, drag: 2.6, wind: 0.9,
          squash: between(0.6, 0.85), r0: between(4, 8) * u, r1: between(20, rear ? 60 : 30) * u, soft: between(0.3, 0.7), grow: between(1.6, 3), life: between(0.9, rear ? 2.3 : 1.3), rise: between(3, 12), swirl: 34,
          opacity: between(0.2, rear ? 0.38 : 0.24) * (0.45 + 0.55 * amount), fadeIn: 0.09, color: shade(dustColor), rot: spread(0.6), spin: -dir * between(0.2, 1.2),
        })
      }
    },

    resize,
    destroy() {
      dead = true
      cancelAnimationFrame(frame)
      flights = []
      pool.count = 0
      renderer?.destroy()
    },
  }
  resize()
  return api
}
