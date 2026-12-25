/** Pure helpers. Every scene is a function of time, so a frame looks the same whether it is played or sought. */

export type Pt = [number, number]
export interface Caption { /** Progress 0 to 1 at which this line starts */ at: number; text: string }

export const RAD = Math.PI / 180
export const clamp = (v: number, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v)
export const lerp = (a: number, b: number, u: number) => a + (b - a) * u
/** 0 before `a`, 1 after `b`, linear between. */
export const ramp = (t: number, a: number, b: number) => clamp((t - a) / (b - a))
/** Starts and stops with zero speed and zero acceleration, like something heavy. */
export const heavy = (u: number) => u * u * u * (u * (u * 6 - 15) + 10)
export const outCubic = (u: number) => 1 - (1 - u) ** 3

/** Stable noise, 0 to 1. */
export function hash(n: number): number {
  let h = Math.imul(n | 0, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Value over time through keys, coming to rest at each one. */
export function path(keys: [t: number, v: number][]): (t: number) => number {
  return (t) => {
    const first = keys[0]!
    if (t <= first[0]) return first[1]
    for (let i = 1; i < keys.length; i++) {
      const a = keys[i - 1]!, b = keys[i]!
      if (t <= b[0]) return lerp(a[1], b[1], heavy((t - a[0]) / (b[0] - a[0])))
    }
    return keys[keys.length - 1]![1]
  }
}

/** Smooth curve through timed points, for aircraft, ships and driving paths. Heading in degrees, 0 right, 90 down the screen. */
export function course(keys: [t: number, x: number, y: number][]) {
  const n = keys.length
  const slope = (i: number, k: 1 | 2) => {
    const a = keys[Math.max(0, i - 1)]!, b = keys[Math.min(n - 1, i + 1)]!
    return (b[k] - a[k]) / (b[0] - a[0])
  }
  const at = (t: number): Pt => {
    const first = keys[0]!, last = keys[n - 1]!
    if (t <= first[0]) return [first[1] + slope(0, 1) * (t - first[0]), first[2] + slope(0, 2) * (t - first[0])]
    if (t >= last[0]) return [last[1] + slope(n - 1, 1) * (t - last[0]), last[2] + slope(n - 1, 2) * (t - last[0])]
    let i = 1
    while (t > keys[i]![0]) i++
    const a = keys[i - 1]!, b = keys[i]!, d = b[0] - a[0], u = (t - a[0]) / d
    const h1 = 2 * u ** 3 - 3 * u * u + 1, h2 = u ** 3 - 2 * u * u + u, h3 = 1 - h1, h4 = u ** 3 - u * u
    const f = (k: 1 | 2) => h1 * a[k] + h2 * d * slope(i - 1, k) + h3 * b[k] + h4 * d * slope(i, k)
    return [f(1), f(2)]
  }
  const heading = (t: number) => {
    const [x0, y0] = at(t - 0.03), [x1, y1] = at(t + 0.03)
    return Math.atan2(y1 - y0, x1 - x0) / RAD
  }
  return { at, heading }
}

export interface Ride { pitch: (t: number) => number; heave: (t: number) => number }
const STEP = 1 / 240
/**
 * A hull on its suspension. Pulling away lifts the nose, braking drops it, and each kick (firing or being hit) rocks it.
 * `x` is distance driven forwards, in metres. Pitch in degrees, nose up positive. Heave in metres.
 */
export function ride(duration: number, x: (t: number) => number, kicks: { t: number; power: number }[] = []): Ride {
  const n = Math.ceil(duration / STEP) + 1
  const p = new Float32Array(n), h = new Float32Array(n)
  let a = 0, va = 0, y = 0, vy = 0
  for (let i = 1; i < n; i++) {
    const t = i * STEP, d = 0.02
    const acc = (x(t + d) - 2 * x(t) + x(t - d)) / (d * d)
    va += (acc * 7 - a * 95 - va * 7) * STEP
    vy += (-y * 160 - vy * 10) * STEP
    for (const k of kicks) if (k.t > t - STEP && k.t <= t) { va += k.power * 26; vy -= Math.abs(k.power) * 0.55 }
    a = clamp(a + va * STEP, -5, 5)
    y += vy * STEP
    p[i] = a
    h[i] = y
  }
  const read = (f: Float32Array) => (t: number) => {
    const u = clamp(t / STEP, 0, n - 1.001), i = Math.floor(u)
    return lerp(f[i]!, f[Math.min(i + 1, n - 1)]!, u - i)
  }
  return { pitch: read(p), heave: read(h) }
}

/** How far back the barrel is, 0 to 1, `age` seconds after firing. */
export const recoil = (age: number) => (age < 0 || age > 0.75 ? 0 : age < 0.05 ? age / 0.05 : 1 - heavy((age - 0.05) / 0.7))

/** Where a round flying straight along -x at the hull's own height strikes a turned hull (seen from above). Lengths in metres. */
export function strike(angleDeg: number, halfLength: number, halfWidth: number) {
  const a = Math.abs(angleDeg) * RAD
  const side = a < 1e-6 ? Infinity : halfWidth / Math.sin(a), front = halfLength / Math.max(Math.cos(a), 1e-6)
  const onSide = side < front
  /** Degrees between the round's path and a line square to the plate */
  const incidence = onSide ? 90 - Math.abs(angleDeg) : Math.abs(angleDeg)
  return { x: Math.min(side, front), plate: onSide ? ('side' as const) : ('front' as const), incidence, thicker: 1 / Math.max(Math.cos(incidence * RAD), 0.01) }
}

/** Direction of travel after glancing off a plate that lies along `plate`. Unit vectors. */
export function glance(d: Pt, plate: Pt): Pt {
  const k = 2 * (d[0] * plate[0] + d[1] * plate[1])
  return [k * plate[0] - d[0], k * plate[1] - d[1]]
}

export function captionAt(list: Caption[], p: number): Caption | undefined {
  let found: Caption | undefined
  for (const c of list) if (c.at <= p + 1e-9) found = c
  return found
}
