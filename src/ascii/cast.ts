/** Actors and scenery shared by the scenes and the duel. */
import { ART, type Art } from './art'
import { RAD, clamp, hash, lerp, ramp, recoil, ride, type Pt } from './math'
import type { Actor, Stage, Team } from './stage'

type Fn = (t: number) => number
const zero: Fn = () => 0

export interface TankSpec {
  art: Art; team: Team; m: number; flip?: boolean
  /** Page position over time */
  x: Fn
  /** Height of the ground at x, page units down the screen */
  ground: Fn
  dur: number
  gun?: Fn
  /** Seconds at which it fires, and at which it is struck */
  fires?: number[]; hits?: number[]
  squeeze?: Fn
}
/** A tank seen from the side: follows the ground, rocks on its suspension and recoils. */
export function sideTank(s: TankSpec): (t: number) => Actor {
  const f = s.flip ? -1 : 1, fires = s.fires ?? []
  const r = ride(s.dur + 1, (t) => (s.x(t) / s.m) * f, [...fires.map((t) => ({ t, power: 1 })), ...(s.hits ?? []).map((t) => ({ t, power: 0.7 }))])
  const reach = 2.4 * s.m
  return (t) => {
    const x = s.x(t), a = s.ground(x - reach), b = s.ground(x + reach)
    return {
      art: s.art, team: s.team, m: s.m, flip: s.flip, x, y: (a + b + s.ground(x) * 2) / 4 - r.heave(t) * s.m,
      pitch: r.pitch(t) + (Math.atan2(a - b, reach * 2) / RAD) * f,
      pose: { gun: s.gun?.(t) ?? 0, recoil: Math.max(0, ...fires.map((k) => recoil(t - k))), roll: (x / s.m) * f, squeeze: s.squeeze?.(t) },
    }
  }
}
/** A tank seen from above. Angles in degrees on the page: 0 right, 90 down. */
export function topTank(s: { art?: Art; team: Team; m: number; at: (t: number) => Pt; rot: Fn; turret?: Fn; fires?: number[]; back?: boolean }): (t: number) => Actor {
  return (t) => {
    const [x, y] = s.at(t), rot = s.rot(t), along = (x * Math.cos(rot * RAD) + y * Math.sin(rot * RAD)) / s.m
    return { art: s.art ?? ART.tankTop, team: s.team, m: s.m, x, y, pose: { rot, turret: s.turret?.(t) ?? rot, roll: along, recoil: Math.max(0, ...(s.fires ?? []).map((k) => recoil(t - k))) } }
  }
}
/** An aircraft from the side, never upside down. */
export function flyer(art: Art, team: Team, m: number, [x, y]: Pt, heading: number, roll = 0): Actor {
  const flip = Math.cos(heading * RAD) < 0
  let rot = flip ? heading - 180 : heading
  rot = ((((rot + 180) % 360) + 360) % 360) - 180
  return { art, team, m, x, y, flip, pose: { rot, roll } }
}
export const fixed = (v: number): Fn => (v ? () => v : zero)
/** Direction from one point to another, degrees on the page. */
export const aim = (a: Pt, b: Pt) => Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD
export const mix = (a: Pt, b: Pt, u: number): Pt => [lerp(a[0], b[0], u), lerp(a[1], b[1], u)]

// ---- Scenery, painted in page units with greys

const grey = (v: number) => `rgb(${[0, 0, 0].fill(Math.round(clamp(v) * 255)).join()})`

/** Ground in profile. */
export function soil(ground: Fn, seed = 1) {
  return (g: CanvasRenderingContext2D, s: Stage) => {
    const l = s.x0 - 2, r = s.x1 + 2, b = s.y1 + 2
    const shape = () => { g.beginPath(); g.moveTo(l, b); for (let x = l; x <= r; x += 0.5) g.lineTo(x, ground(x)); g.lineTo(r, b); g.closePath() }
    const f = g.createLinearGradient(0, 24, 0, 46); f.addColorStop(0, grey(0.5)); f.addColorStop(0.5, grey(0.2)); f.addColorStop(1, grey(0))
    shape(); g.fillStyle = f; g.fill()
    g.save(); shape(); g.clip()
    for (let i = 0; i < 260; i++) {
      const x = lerp(l, r, hash(i * 3 + seed)), d = hash(i * 7 + seed) ** 1.6 * 10
      g.fillStyle = grey(hash(i * 5 + seed) > 0.5 ? 0.55 - d * 0.035 : 0); g.fillRect(x, ground(x) + 0.7 + d, 0.6 + hash(i) * 1.8, 0.7)
    }
    g.restore()
    g.strokeStyle = grey(1); g.lineWidth = 0.42; g.beginPath(); for (let x = l; x <= r; x += 0.5) g.lineTo(x, ground(x) + 0.2); g.stroke()
    // Grass
    for (let i = 0; i < 130; i++) { const x = lerp(l, r, hash(i * 11 + seed)); g.strokeStyle = grey(0.7); g.lineWidth = 0.22; g.beginPath(); g.moveTo(x, ground(x) + 0.1); g.lineTo(x + (hash(i) - 0.5) * 0.8, ground(x) - 0.4 - hash(i * 2) * 0.7); g.stroke() }
  }
}
/** Faint hills behind everything. */
export function far(level: number, seed = 1) {
  return (g: CanvasRenderingContext2D, s: Stage) => {
    g.globalAlpha = 0.3; g.fillStyle = grey(0.05)
    for (let i = 0; i < 5; i++) for (let k = 0; k < 7; k++) { g.beginPath(); g.ellipse(lerp(s.x0, s.x1, hash(i * 7 + seed)) + k * 2.4, 2 + hash(i * 3 + seed) * 11 + (hash(i * 5 + k) - 0.5) * 1.6, 2.6, 0.9, 0, 0, 7); g.fill() }
    g.globalAlpha = 1
    for (const [k, v] of [[0, 0.1], [1, 0.02]] as const) {
      const y = (x: number) => level + k * 5 - 5 * Math.sin(x * 0.045 + seed + k * 2) - 2.4 * Math.sin(x * 0.11 + seed * 2 + k)
      g.beginPath(); g.moveTo(s.x0, s.y1); for (let x = s.x0; x <= s.x1; x++) g.lineTo(x, y(x)); g.lineTo(s.x1, s.y1); g.closePath()
      g.globalAlpha = 0.42 + v; g.fillStyle = grey(0.06); g.fill(); g.globalAlpha = 1
      g.strokeStyle = grey(0.62); g.lineWidth = 0.5; g.beginPath(); for (let x = s.x0; x <= s.x1; x++) g.lineTo(x, y(x)); g.stroke()
    }
  }
}
export function tree(g: CanvasRenderingContext2D, x: number, y: number, h: number, seed = 1) {
  g.fillStyle = grey(0.3); g.fillRect(x - h * 0.04, y - h * 0.4, h * 0.08, h * 0.45)
  for (let i = 0; i < 9; i++) { g.fillStyle = grey(0.2 + hash(seed * 9 + i) * 0.62); g.beginPath(); g.arc(x + (hash(seed + i * 3) - 0.5) * h * 0.5, y - h * (0.42 + hash(seed + i * 5) * 0.5), h * (0.12 + hash(seed + i) * 0.1), 0, 7); g.fill() }
}
/** Bush or tree crown, from the side or from above. */
export function bush(g: CanvasRenderingContext2D, x: number, y: number, r: number, seed = 1) {
  for (let i = 0; i < 12; i++) { const a = hash(seed * 7 + i) * 6.3, d = Math.sqrt(hash(seed * 5 + i * 3)) * r * 0.75; g.fillStyle = grey(0.12 + hash(seed + i * 2) * 0.75); g.beginPath(); g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8, r * (0.25 + hash(seed + i) * 0.2), 0, 7); g.fill() }
}
/** Brick wall with windows, from the side. */
export function house(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  g.fillStyle = grey(0.4); g.fillRect(x, y, w, h)
  g.fillStyle = grey(0.12)
  for (let r = 0; r < h / 1.8; r++) { g.fillRect(x, y + r * 1.8, w, 0.32); for (let c = 0; c < w / 4 + 1; c++) g.fillRect(x + c * 4 + (r % 2) * 2, y + r * 1.8, 0.32, 1.8) }
  for (let c = 0; c < Math.floor(w / 9); c++) { const wx = x + 3 + c * ((w - 4) / Math.floor(w / 9)); g.fillStyle = grey(1); g.fillRect(wx - 0.5, y + 4.5, 5, 6.4); g.fillStyle = grey(0); g.fillRect(wx, y + 5, 4, 5.4); g.fillStyle = grey(0.9); g.fillRect(wx + 1.8, y + 5, 0.4, 5.4) }
  g.fillStyle = grey(1); g.fillRect(x - 0.8, y - 0.8, w + 1.6, 1.3); g.fillRect(x, y, 0.6, h); g.fillRect(x + w - 0.6, y, 0.6, h)
}
/** Open field from above: a scatter of tufts. */
export function field(seed = 1, n = 150) {
  return (g: CanvasRenderingContext2D, s: Stage) => { for (let i = 0; i < n; i++) { g.fillStyle = grey(0.2 + hash(i * 3 + seed) * 0.5); g.globalAlpha = 0.65; g.fillRect(lerp(s.x0, s.x1, hash(i * 7 + seed)), lerp(s.y0, s.y1, hash(i * 13 + seed)), 0.4 + hash(i) * 1.4, 0.5) } g.globalAlpha = 1 }
}
/** Roof seen from above. */
export function roof(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  g.fillStyle = grey(0.34); g.fillRect(x, y, w, h)
  g.fillStyle = grey(0.1); for (let i = 1; i < w / 2.2; i++) g.fillRect(x + i * 2.2, y, 0.4, h)
  g.fillStyle = grey(0.8); g.fillRect(x, y + h / 2 - 0.4, w, 0.8)
  g.strokeStyle = grey(1); g.lineWidth = 0.9; g.strokeRect(x + 0.45, y + 0.45, w - 0.9, h - 0.9)
}
/** Water: short dashes that drift. */
export function sea(s: Stage, t: number) {
  for (let i = 0; i < 150; i++) {
    const x = s.x0 + ((hash(i * 3) * (s.x1 - s.x0) + t * 0.7) % (s.x1 - s.x0)), y = lerp(s.y0, s.y1, hash(i * 7)), n = 1 + Math.floor(hash(i) * 3)
    for (let k = 0; k < n; k++) s.dot(x + k * 0.43, y, hash(i * 5) > 0.6 ? '~' : '-', 'world', 0)
  }
}
export const show = (t: number, a: number, b: number) => t >= a && t < b
export { ramp }
