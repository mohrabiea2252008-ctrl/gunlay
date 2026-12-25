/** Fixed pool of particles in one typed array. Nothing is allocated while it runs. */

export const KIND = { smoke: 0, flash: 1, streak: 2, ring: 3, glow: 4, mark: 5 } as const
export type Kind = (typeof KIND)[keyof typeof KIND]
export type Rgb = readonly [number, number, number]

/** Lengths in CSS px, times in seconds, angles in radians clockwise on screen. */
export interface Spawn {
  kind?: Kind
  x: number
  y: number
  vx?: number
  vy?: number
  /** Radius at birth and the radius it swells to. */
  r0: number
  r1?: number
  /** How fast it swells, 1/s. */
  grow?: number
  /** Height over width. */
  squash?: number
  life: number
  delay?: number
  fadeIn?: number
  /** How fast it takes on the speed of the air, 1/s. */
  drag?: number
  /** Upward pull, px/s². Negative falls. */
  rise?: number
  /** Share of the wind it follows. */
  wind?: number
  /** Swirl strength, px/s². */
  swirl?: number
  /** Lowest point it may sink to. */
  floor?: number
  rot?: number
  spin?: number
  opacity?: number
  color?: Rgb
  /** 1 = white hot, and how fast it cools, 1/s. */
  heat?: number
  cool?: number
  /** 0 = lumpy, 1 = a plain soft wisp. For small or thin smoke. */
  soft?: number
}

const F = 29
const X = 0, Y = 1, VX = 2, VY = 3, R0 = 4, R1 = 5, GROW = 6, SQUASH = 7, AGE = 8, LIFE = 9, FADE = 10, DRAG = 11, RISE = 12
const WIND = 13, SWIRL = 14, FLOOR = 15, ROT = 16, SPIN = 17, OPACITY = 18, RED = 19, GREEN = 20, BLUE = 21, HEAT = 22, COOL = 23
const SEED = 24, TYPE = 25, VARIANT = 26, RAD = 27, SOFT = 28

/** Floats per drawn sprite: x y rx ry, rot variant opacity erosion, r g b kind, heat seed age softness */
export const SPRITE = 16

export class Pool {
  readonly data: Float32Array
  count = 0
  constructor(readonly size: number) {
    this.data = new Float32Array(size * F)
  }

  spawn(s: Spawn): void {
    if (this.count >= this.size) {
      // Full: drop the oldest, which is the faintest.
      this.data.copyWithin(0, F, this.count * F)
      this.count--
    }
    const d = this.data
    const i = this.count++ * F
    d[i + X] = s.x
    d[i + Y] = s.y
    d[i + VX] = s.vx ?? 0
    d[i + VY] = s.vy ?? 0
    d[i + R0] = s.r0
    d[i + R1] = s.r1 ?? s.r0
    d[i + GROW] = s.grow ?? 4
    d[i + SQUASH] = s.squash ?? 1
    d[i + AGE] = -(s.delay ?? 0)
    d[i + LIFE] = s.life
    d[i + FADE] = s.fadeIn ?? 0
    d[i + DRAG] = s.drag ?? 0
    d[i + RISE] = s.rise ?? 0
    d[i + WIND] = s.wind ?? 0
    d[i + SWIRL] = s.swirl ?? 0
    d[i + FLOOR] = s.floor ?? 1e9
    d[i + ROT] = s.rot ?? 0
    d[i + SPIN] = s.spin ?? 0
    d[i + OPACITY] = s.opacity ?? 1
    d[i + RED] = s.color?.[0] ?? 1
    d[i + GREEN] = s.color?.[1] ?? 1
    d[i + BLUE] = s.color?.[2] ?? 1
    d[i + HEAT] = s.heat ?? 0
    d[i + COOL] = s.cool ?? 20
    d[i + SEED] = Math.random()
    d[i + TYPE] = s.kind ?? KIND.smoke
    d[i + VARIANT] = Math.floor(Math.random() * 4)
    d[i + RAD] = s.r0
    d[i + SOFT] = s.soft ?? 0
  }

  step(dt: number, time: number, windX: number, windY: number): void {
    const d = this.data
    let keep = 0
    for (let n = 0; n < this.count; n++) {
      const i = n * F
      const before = d[i + AGE]!
      const age = (d[i + AGE] = before + dt)
      if (age >= d[i + LIFE]!) continue
      if (age > 0) {
        const t = before < 0 ? age : dt // born inside this step
        const x = d[i + X]!
        const y = d[i + Y]!
        const swirl = d[i + SWIRL]! * t
        if (swirl > 0) {
          // Two layers of slow eddies shared by neighbours, so the cloud rolls as one body.
          d[i + VX]! += swirl * (Math.sin(y * 0.031 + time * 1.7) + 0.6 * Math.cos(y * 0.083 - x * 0.02 - time * 2.3))
          d[i + VY]! += swirl * (Math.cos(x * 0.028 - time * 1.4) + 0.6 * Math.sin(x * 0.077 + y * 0.02 + time * 2.1))
        }
        const pull = 1 - Math.exp(-d[i + DRAG]! * t)
        d[i + VX]! += (windX * d[i + WIND]! - d[i + VX]!) * pull
        d[i + VY]! += (windY * d[i + WIND]! - d[i + VY]!) * pull - d[i + RISE]! * t
        d[i + X] = x + d[i + VX]! * t
        d[i + Y] = Math.min(y + d[i + VY]! * t, d[i + FLOOR]!)
        d[i + ROT]! += d[i + SPIN]! * t * Math.exp(-age * 1.2)
        d[i + HEAT]! *= Math.exp(-d[i + COOL]! * t)
        const r1 = d[i + R1]!
        d[i + RAD] = d[i + R0]! + (r1 - d[i + R0]!) * (1 - Math.exp(-d[i + GROW]! * age)) + (r1 > d[i + R0]! ? r1 * 0.26 * age : 0)
      }
      // Stable compaction: the drawing order never changes, so nothing pops.
      if (keep !== n) d.copyWithin(keep * F, i, i + F)
      keep++
    }
    this.count = keep
  }

  /** Writes the sprites back to front: marks, smoke, then fire and sparks. Returns the number written. */
  write(out: Float32Array, at: number): number {
    const d = this.data
    let n = at
    const max = out.length / SPRITE
    for (let layer = 0; layer < 3; layer++) {
      for (let p = 0; p < this.count && n < max; p++) {
        const i = p * F
        const kind = d[i + TYPE]!
        if ((kind === KIND.mark ? 0 : kind === KIND.smoke ? 1 : 2) !== layer) continue
        const age = d[i + AGE]!
        if (age <= 0) continue
        const a = age / d[i + LIFE]!
        const rad = d[i + RAD]!
        const fade = d[i + FADE]!
        let opacity = d[i + OPACITY]! * (fade > 0 ? Math.min(1, age / fade) : 1)
        let erode = 0
        if (kind === KIND.smoke) {
          const late = Math.max(0, (a - 0.35) / 0.65)
          opacity *= 1 - late * late * (3 - 2 * late)
          erode = 0.03 + 0.42 * a ** 1.3
        } else if (kind !== KIND.flash) opacity *= (1 - a) * (kind === KIND.mark ? 1 : 1 - a)
        const o = n++ * SPRITE
        out[o] = d[i + X]!
        out[o + 1] = d[i + Y]!
        out[o + 2] = rad
        out[o + 3] = rad * d[i + SQUASH]!
        // Sparks point where they fly.
        out[o + 4] = kind === KIND.streak ? Math.atan2(d[i + VY]!, d[i + VX]!) : d[i + ROT]!
        out[o + 5] = d[i + VARIANT]!
        out[o + 6] = opacity
        out[o + 7] = erode
        out[o + 8] = d[i + RED]!
        out[o + 9] = d[i + GREEN]!
        out[o + 10] = d[i + BLUE]!
        out[o + 11] = kind
        out[o + 12] = d[i + HEAT]!
        out[o + 13] = d[i + SEED]!
        out[o + 14] = a
        out[o + 15] = d[i + SOFT]!
      }
    }
    return n
  }
}
