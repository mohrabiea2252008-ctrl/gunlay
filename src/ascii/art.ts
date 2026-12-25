/**
 * Original drawings of the vehicles, made from plain shapes in metres and then turned into characters.
 * Because they are drawn and not photographed, the gun can lift and recoil, the wheels can roll and the rotor can turn.
 * Origin: middle of the hull on the ground (side views) or the centre (views from above, aircraft). Facing right, y up.
 */
import { RAD, clamp, type Pt } from './math'

type G = CanvasRenderingContext2D
export interface Pose { /** Gun lift, degrees */ gun?: number; /** Barrel back, 0 to 1 */ recoil?: number; /** Metres rolled */ roll?: number; /** Whole drawing turned, degrees, clockwise on screen */ rot?: number; /** View from above: turret direction relative to the page, degrees */ turret?: number; /** Squeezed length, for a hull seen at an angle */ squeeze?: number }
export type Zone = 'hullFront' | 'hullLower' | 'hullSide' | 'hullRear' | 'turretFront' | 'mantlet' | 'turretSide' | 'turretRear' | 'roof'
export interface Art {
  id: string
  /** Metres shown: left, top, right, bottom, y up */
  box: [number, number, number, number]
  /** Radius that covers the drawing at any rotation. Set for things that turn. */
  radius?: number
  draw: (g: G, pose: Pose) => void
  muzzle?: Pt
  pivot?: Pt
  zones?: Partial<Record<Zone, Pt>>
  /** Half length and half width in metres, for hits seen from above */
  half?: Pt
  picture?: boolean
  /** Bright means important, not lit: never turned over on a light page */
  bold?: boolean
}

const grey = (v: number) => { const n = Math.round(clamp(v) * 255); return `rgb(${n},${n},${n})` }
function poly(g: G, pts: Pt[], v: number, low?: number) {
  if (low === undefined) g.fillStyle = grey(v)
  else {
    const ys = pts.map((p) => p[1]), f = g.createLinearGradient(0, Math.max(...ys), 0, Math.min(...ys))
    f.addColorStop(0, grey(v)); f.addColorStop(1, grey(low)); g.fillStyle = f
  }
  g.beginPath()
  pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])))
  g.closePath(); g.fill()
}
const box = (g: G, x: number, y: number, w: number, h: number, v: number, low?: number) => poly(g, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], v, low)
function disc(g: G, x: number, y: number, r: number, v: number, ry = r) { g.fillStyle = grey(v); g.beginPath(); g.ellipse(x, y, r, ry, 0, 0, 7); g.fill() }
function line(g: G, pts: Pt[], w: number, v: number, dash?: number[], shift = 0) {
  g.strokeStyle = grey(v); g.lineWidth = w; g.lineCap = 'butt'; g.lineJoin = 'round'
  g.setLineDash(dash ?? []); g.lineDashOffset = shift
  g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.stroke(); g.setLineDash([])
}
function wheel(g: G, x: number, y: number, r: number, roll: number, v = 0.72) {
  disc(g, x, y, r, 0.12); disc(g, x, y, r * 0.86, v); disc(g, x, y, r * 0.5, v * 0.45)
  const a = -roll / r
  for (let i = 0; i < 3; i++) line(g, [[x + Math.cos(a + i * 2.094) * r * 0.2, y + Math.sin(a + i * 2.094) * r * 0.2], [x + Math.cos(a + i * 2.094) * r * 0.8, y + Math.sin(a + i * 2.094) * r * 0.8]], r * 0.26, 0.2)
  disc(g, x, y, r * 0.2, 0.95)
}
function track(g: G, pts: Pt[], roll: number, w = 0.17) {
  const loop = [...pts, pts[0]!]
  line(g, loop, w, 0.34)
  line(g, loop, w * 0.75, 0.86, [0.15, 0.17], roll % 0.32)
}
interface Gun { at: Pt; len: number; r: number; brake?: 'double' | 'single'; evac?: [number, number]; sleeve?: boolean; v?: number }
function gun(g: G, d: Gun, pose: Pose) {
  g.save()
  g.translate(d.at[0], d.at[1]); g.rotate((pose.gun ?? 0) * RAD); g.translate(-(pose.recoil ?? 0) * Math.min(0.75, d.len * 0.16), 0)
  const v = d.v ?? 0.86
  poly(g, [[0, d.r * 1.25], [d.len, d.r * 0.85], [d.len, -d.r * 0.85], [0, -d.r * 1.25]], v, v * 0.5)
  if (d.sleeve) for (const u of [0.3, 0.72]) box(g, d.len * u, -d.r * 1.15, 0.09, d.r * 2.3, 0.3)
  if (d.evac) box(g, d.evac[0], -d.r * 1.75, d.evac[1] - d.evac[0], d.r * 3.5, 0.98, 0.5)
  if (d.brake) {
    box(g, d.len - 0.42, -d.r * 2, 0.16, d.r * 4, 1, 0.6)
    if (d.brake === 'double') box(g, d.len - 0.17, -d.r * 2, 0.17, d.r * 4, 1, 0.6)
  }
  g.restore()
}
const reach = (d: Gun): Pt => [d.at[0] + d.len, d.at[1]]
const side = (id: string, box: Art['box'], main: Gun, zones: Art['zones'], draw: Art['draw']): Art => ({ id, box, muzzle: reach(main), pivot: main.at, zones, draw })

// ---- Tanks from the side

const tigerGun: Gun = { at: [1.45, 2.2], len: 3.85, r: 0.1, brake: 'double' }
const tiger = side('tiger', [-3.6, 3.15, 5.5, 0], tigerGun,
  { hullFront: [2.45, 1.6], hullLower: [2.95, 1.05], hullSide: [0.2, 1.5], hullRear: [-3, 1.5], turretFront: [1.3, 2.4], mantlet: [1.6, 2.2], turretSide: [0, 2.3], turretRear: [-1.4, 2.3], roof: [0.4, 2.7] },
  (g, p) => {
    const roll = p.roll ?? 0
    poly(g, [[-2.9, 0.15], [2.6, 0.15], [3.1, 0.8], [2.8, 1.15], [-3.05, 1.15]], 0.1)
    for (let i = 0; i < 4; i++) wheel(g, -1.72 + i * 1.04, 0.52, 0.42, roll, 0.4)
    for (let i = 0; i < 5; i++) wheel(g, -2.24 + i * 1.04, 0.52, 0.42, roll, 0.82)
    wheel(g, 2.72, 0.78, 0.38, roll, 0.75); wheel(g, -2.82, 0.66, 0.32, roll, 0.6)
    track(g, [[-2.4, 0.08], [2.2, 0.08], [2.95, 0.5], [3.12, 0.85], [2.75, 1.17], [-2.9, 1.0], [-3.16, 0.66]], roll)
    // Hull: slab sides and an almost upright driver's plate
    poly(g, [[-3.05, 1.12], [-3.1, 1.86], [2.36, 1.86], [2.46, 1.36], [3.05, 1.28], [3.12, 0.98], [2.75, 1.12]], 0.72, 0.42)
    box(g, -3.05, 1.08, 5.4, 0.09, 0.98)
    line(g, [[-3.05, 1.86], [2.36, 1.86]], 0.07, 1); line(g, [[2.4, 1.86], [2.48, 1.36]], 0.12, 1)
    disc(g, 2.42, 1.62, 0.12, 0.08); box(g, -3.38, 1.05, 0.3, 0.95, 0.5, 0.25)
    line(g, [[-2.2, 1.6], [1.6, 1.6]], 0.05, 0.98)
    // Turret: flat sides, drum cupola, bin at the back
    box(g, -1.98, 1.98, 0.58, 0.52, 0.42, 0.3)
    poly(g, [[-1.4, 1.93], [-1.42, 2.62], [-1.1, 2.72], [1.12, 2.66], [1.3, 2.55], [1.34, 1.93]], 0.92, 0.58)
    box(g, -1.36, 1.86, 2.6, 0.08, 0.1)
    box(g, -0.92, 2.7, 0.72, 0.3, 0.86, 0.4); box(g, -0.86, 2.82, 0.6, 0.06, 0.1); box(g, -0.96, 2.97, 0.8, 0.07, 1)
    line(g, [[-0.35, 1.98], [-0.35, 2.62]], 0.05, 0.3)
    box(g, 0.15, 2.18, 0.3, 0.24, 0.35)
    gun(g, tigerGun, p)
    box(g, 1.24, 1.93, 0.36, 0.66, 1, 0.62); box(g, 1.6, 2.02, 0.26, 0.38, 0.9, 0.5)
  })

const m1Gun: Gun = { at: [2.1, 1.93], len: 3.75, r: 0.09, evac: [1.5, 2.15] }
const abrams = side('abrams', [-4.25, 3.0, 6.05, 0], m1Gun,
  { hullFront: [3.1, 1.36], hullLower: [3.75, 0.95], hullSide: [0, 1.05], hullRear: [-3.9, 1.3], turretFront: [1.9, 1.98], mantlet: [2.3, 1.93], turretSide: [-0.5, 2], turretRear: [-2.9, 2], roof: [0.2, 2.4] },
  (g, p) => {
    const roll = p.roll ?? 0
    poly(g, [[-3.3, 0.15], [3.0, 0.15], [3.7, 0.85], [-3.8, 1.1]], 0.08)
    for (let i = 0; i < 7; i++) wheel(g, -2.42 + i * 0.86, 0.4, 0.34, roll, 0.7)
    wheel(g, 3.35, 0.72, 0.3, roll, 0.6); wheel(g, -3.42, 0.74, 0.32, roll, 0.7)
    track(g, [[-2.7, 0.07], [2.9, 0.07], [3.6, 0.55], [3.62, 0.88], [3.2, 1.04], [-3.4, 1.06], [-3.76, 0.76]], roll)
    // Long skirts over the wheels, long shallow glacis
    for (let i = 0; i < 6; i++) box(g, -2.86 + i * 0.98, 0.66, 0.92, 0.56, 0.66, 0.4)
    poly(g, [[-3.95, 1.1], [-4.0, 1.66], [-1.6, 1.66], [1.5, 1.54], [3.95, 1.24], [3.86, 0.86], [3.5, 1.12], [3.0, 1.22]], 0.74, 0.5)
    line(g, [[1.5, 1.54], [3.95, 1.23]], 0.1, 1); line(g, [[-2.9, 1.24], [3.0, 1.24]], 0.05, 0.12)
    for (let i = 0; i < 4; i++) box(g, -3.96 + i * 0.16, 1.2, 0.07, 0.36, 0.12)
    // Flat, wide turret with a deep wedge at the front and a rack behind
    box(g, -3.72, 1.76, 0.75, 0.42, 0.3); line(g, [[-3.72, 2.18], [-2.95, 2.18]], 0.06, 0.9); line(g, [[-3.72, 1.98], [-2.95, 1.98]], 0.05, 0.85); line(g, [[-3.72, 1.76], [-3.72, 2.18]], 0.06, 0.9)
    poly(g, [[-3.0, 1.74], [-3.0, 2.3], [-0.6, 2.4], [0.95, 2.36], [2.28, 2.0], [2.22, 1.7], [1.5, 1.6], [-1.6, 1.7]], 0.9, 0.56)
    line(g, [[-3.0, 2.3], [-0.6, 2.4], [0.95, 2.36]], 0.07, 1)
    line(g, [[1.02, 2.33], [0.72, 1.66]], 0.06, 0.12); line(g, [[-0.7, 2.36], [-0.9, 1.7]], 0.05, 0.25)
    line(g, [[-2.8, 1.98], [-1.1, 2.02]], 0.05, 0.3)
    box(g, 0.62, 2.38, 0.42, 0.22, 0.95, 0.4)
    box(g, -0.7, 2.4, 0.66, 0.2, 0.5); line(g, [[-0.55, 2.68], [0.55, 2.76]], 0.08, 0.95); line(g, [[-0.35, 2.6], [-0.35, 2.7]], 0.1, 0.7)
    line(g, [[-2.75, 2.3], [-2.95, 3.0]], 0.035, 0.6)
    gun(g, m1Gun, p)
    poly(g, [[1.9, 2.08], [2.5, 2.05], [2.5, 1.8], [1.9, 1.76]], 1, 0.5)
  })

const t80Gun: Gun = { at: [1.5, 1.74], len: 4.65, r: 0.09, evac: [2.25, 2.95], sleeve: true }
const t80 = side('t80', [-4.0, 2.95, 6.35, 0], t80Gun,
  { hullFront: [2.7, 1.15], hullLower: [3.15, 0.75], hullSide: [0, 1.0], hullRear: [-3.4, 1.1], turretFront: [1.3, 1.75], mantlet: [1.65, 1.74], turretSide: [0, 1.8], turretRear: [-1.4, 1.7], roof: [0, 2.2] },
  (g, p) => {
    const roll = p.roll ?? 0
    poly(g, [[-2.9, 0.15], [2.6, 0.15], [3.2, 0.8], [-3.3, 1.0]], 0.08)
    ;[-2.3, -1.45, -0.62, 0.32, 1.2, 2.06].forEach((x) => wheel(g, x, 0.41, 0.35, roll, 0.78))
    wheel(g, 2.98, 0.66, 0.26, roll, 0.6); wheel(g, -3.05, 0.7, 0.3, roll, 0.7)
    track(g, [[-2.5, 0.07], [2.3, 0.07], [3.1, 0.42], [3.25, 0.7], [2.95, 0.94], [-3.1, 1.0], [-3.38, 0.72]], roll)
    // Low hull. Rubber skirts hang short, so the small wheels stay visible.
    poly(g, [[-3.45, 0.95], [-3.5, 1.4], [1.95, 1.36], [3.42, 0.98], [3.1, 0.6], [2.95, 0.94]], 0.66, 0.4)
    line(g, [[1.95, 1.36], [3.42, 0.98]], 0.1, 1); line(g, [[-3.45, 1.38], [1.9, 1.35]], 0.05, 0.95)
    for (let i = 0; i < 3; i++) box(g, 0.55 + i * 0.72, 0.68, 0.64, 0.5, 0.92, 0.5)
    box(g, -3.1, 0.82, 3.55, 0.3, 0.42, 0.3)
    for (const x of [-3.72]) { disc(g, x, 1.4, 0.27, 0.8); disc(g, x, 1.4, 0.13, 0.2) }
    // Low round turret with a wedge of tiles in front
    box(g, -2.12, 1.52, 0.8, 0.42, 0.44, 0.3); line(g, [[-2.3, 2.02], [-1.0, 2.08]], 0.13, 0.75)
    g.fillStyle = grey(0.74); g.beginPath(); g.moveTo(-1.55, 1.42); g.quadraticCurveTo(-1.45, 2.14, -0.2, 2.18); g.quadraticCurveTo(1.1, 2.16, 1.72, 1.62); g.lineTo(1.5, 1.42); g.closePath(); g.fill()
    for (let i = 0; i < 4; i++) poly(g, [[0.28 + i * 0.36, 2.16 - i * 0.13], [0.58 + i * 0.36, 2.08 - i * 0.15], [0.64 + i * 0.3, 1.72 - i * 0.05], [0.34 + i * 0.3, 1.74 - i * 0.05]], 1, 0.55)
    line(g, [[0.4, 1.6], [1.75, 1.52]], 0.09, 0.96)
    for (let i = 0; i < 4; i++) line(g, [[-0.9 + i * 0.24, 1.62], [-0.78 + i * 0.24, 1.86]], 0.1, 0.95)
    box(g, -0.72, 2.14, 0.62, 0.2, 0.62, 0.35); line(g, [[-0.62, 2.42], [0.42, 2.82]], 0.09, 0.98); line(g, [[-0.45, 2.3], [-0.3, 2.5]], 0.12, 0.7)
    gun(g, t80Gun, p)
  })

interface TankSpec {
  id: string; hull: Pt[]; wheels: { x: number[]; y?: number; r: number }; ends: { front: [number, number, number]; rear: [number, number, number] }
  turret?: Pt[]; gun: Gun; zones: NonNullable<Art['zones']>; more?: (g: G, p: Pose) => void; rubber?: boolean; second?: Gun; box: Art['box']
}
/** Every other vehicle is built from the same parts with its own proportions. */
function build(s: TankSpec): Art {
  return side(s.id, s.box, s.gun, s.zones, (g, p) => {
    const roll = p.roll ?? 0, w = s.wheels, y = w.y ?? w.r + 0.07
    if (!s.rubber) {
      const [fx, fy, fr] = s.ends.front, [rx, ry, rr] = s.ends.rear
      poly(g, [[w.x[0]!, 0.15], [w.x[w.x.length - 1]!, 0.15], [fx + fr, fy], [rx - rr, ry]], 0.1)
      w.x.forEach((x) => wheel(g, x, y, w.r, roll))
      wheel(g, fx, fy, fr, roll, 0.6); wheel(g, rx, ry, rr, roll, 0.6)
      track(g, [[w.x[0]!, 0.07], [w.x[w.x.length - 1]!, 0.07], [fx + fr, fy - fr * 0.5], [fx + fr, fy + fr * 0.4], [fx, fy + fr], [rx, ry + rr], [rx - rr, ry]], roll)
    }
    poly(g, s.hull, 0.78, 0.42)
    line(g, [...s.hull, s.hull[0]!], 0.05, 0.92)
    if (s.rubber) w.x.forEach((x) => { disc(g, x, y, w.r * 1.18, 0.05); wheel(g, x, y, w.r, roll, 0.7) })
    if (s.second) gun(g, s.second, p)
    gun(g, s.gun, p)
    if (s.turret) { poly(g, s.turret, 0.94, 0.55); line(g, [...s.turret, s.turret[0]!], 0.05, 1) }
    s.more?.(g, p)
  })
}
const zonesOf = (len: number, hull: number, turret: number, tx: number): NonNullable<Art['zones']> => ({
  hullFront: [len * 0.8, hull], hullLower: [len * 0.95, hull * 0.68], hullSide: [0, hull * 0.85], hullRear: [-len, hull * 0.9],
  turretFront: [tx + 0.85, turret], mantlet: [tx + 1.1, turret - 0.05], turretSide: [tx, turret], turretRear: [tx - 1, turret], roof: [tx, turret + 0.45],
})

const tall = build({ // Short, tall medium with a cast turret, bogies in pairs
  id: 'tall-medium', box: [-3.2, 3.15, 4.2, 0], wheels: { x: [-1.95, -1.42, -0.42, 0.11, 1.12, 1.65], r: 0.27 }, ends: { front: [2.45, 0.85, 0.34], rear: [-2.55, 0.72, 0.3] },
  hull: [[-2.95, 1.05], [-2.85, 1.95], [1.25, 1.95], [2.5, 1.28], [2.85, 0.95], [2.5, 0.62], [2.1, 1.16], [-2.6, 1.1]], gun: { at: [1.1, 2.35], len: 2.85, r: 0.085 },
  turret: [[-1.35, 1.98], [-1.4, 2.5], [-0.6, 2.78], [0.5, 2.78], [1.05, 2.6], [1.2, 2.05]], zones: zonesOf(2.6, 1.55, 2.4, 0),
  more: (g) => { for (const x of [-1.68, -0.15, 1.38]) poly(g, [[x - 0.28, 0.42], [x + 0.28, 0.42], [x + 0.18, 0.98], [x - 0.18, 0.98]], 0.6, 0.3); box(g, -0.5, 2.76, 0.6, 0.16, 0.7); line(g, [[-0.3, 3.0], [0.7, 3.04]], 0.07, 0.9); box(g, 1, 2.14, 0.3, 0.44, 1, 0.6) },
})
const sloped = build({ // Sloped medium with five large wheels
  id: 'sloped-medium', box: [-3.3, 2.9, 5.1, 0], wheels: { x: [-2.0, -1.0, 0, 0.85, 1.75], r: 0.43 }, ends: { front: [2.55, 0.7, 0.3], rear: [-2.7, 0.72, 0.34] },
  hull: [[-3.0, 1.0], [-2.75, 1.45], [-2.3, 1.66], [1.45, 1.66], [2.95, 0.9], [2.6, 0.55], [2.3, 1.0]], gun: { at: [1.35, 2.05], len: 3.55, r: 0.085 },
  turret: [[-0.85, 1.7], [-0.95, 2.3], [-0.5, 2.5], [0.9, 2.46], [1.55, 2.1], [1.5, 1.74]], zones: zonesOf(2.7, 1.35, 2.1, 0.35),
  more: (g) => { box(g, -0.45, 2.48, 0.55, 0.2, 0.75, 0.4); for (const x of [-2.4, -1.1]) disc(g, x, 1.52, 0.17, 0.95, 0.15); box(g, 1.35, 1.86, 0.4, 0.38, 1, 0.55) },
})
const casemate = build({ // No turret: the gun sits in the hull
  id: 'casemate', box: [-3.4, 2.4, 5.1, 0], wheels: { x: [-2.1, -1.35, -0.6, 0.15, 0.9, 1.65], r: 0.33 }, ends: { front: [2.45, 0.72, 0.32], rear: [-2.75, 0.68, 0.3] },
  hull: [[-3.0, 1.0], [-2.9, 1.42], [-1.65, 1.5], [-1.1, 2.12], [0.85, 2.16], [2.85, 1.05], [2.5, 0.62], [2.2, 1.05]], gun: { at: [1.4, 1.62], len: 3.45, r: 0.09, brake: 'double' },
  zones: { ...zonesOf(2.7, 1.45, 1.8, 0.2), mantlet: [1.7, 1.62], turretFront: [1.2, 1.9] },
  more: (g) => { poly(g, [[1.15, 1.95], [2.05, 1.66], [1.95, 1.36], [1.2, 1.4]], 1, 0.6); box(g, -0.65, 2.12, 0.6, 0.17, 0.7); for (let i = 0; i < 4; i++) box(g, -2.5 + i * 0.95, 0.86, 0.88, 0.5, 0.6, 0.38) },
})
const wedge = build({ // Modern tank, arrow-shaped turret front
  id: 'wedge', box: [-4.2, 3.05, 6.1, 0], wheels: { x: [-2.6, -1.75, -0.9, -0.05, 0.85, 1.75, 2.55], r: 0.34 }, ends: { front: [3.3, 0.76, 0.28], rear: [-3.4, 0.78, 0.3] },
  hull: [[-3.85, 1.0], [-3.85, 1.7], [1.2, 1.66], [3.85, 1.2], [3.5, 0.75], [3.1, 0.82], [-3.2, 0.82]], gun: { at: [2.2, 2.08], len: 3.75, r: 0.09, evac: [1.4, 2.05], sleeve: true },
  turret: [[-2.75, 1.74], [-2.75, 2.5], [0.7, 2.56], [2.75, 2.14], [1.6, 1.72]], zones: zonesOf(3.6, 1.4, 2.12, 1),
  more: (g) => { line(g, [[0.7, 2.54], [0.45, 1.76]], 0.07, 0.15); box(g, -0.1, 2.56, 0.4, 0.3, 0.85, 0.4); for (let i = 0; i < 6; i++) line(g, [[-3.0 + i * 1.0, 0.85], [-3.0 + i * 1.0, 1.25]], 0.05, 0.12); line(g, [[-3.1, 1.28], [3.2, 1.28]], 0.05, 0.12) },
})
const ifv = build({ // Tall troop carrier, small turret, thin gun
  id: 'carrier', box: [-3.5, 3.1, 4.0, 0], wheels: { x: [-2.0, -1.2, -0.4, 0.45, 1.25, 1.95], r: 0.31 }, ends: { front: [2.65, 0.8, 0.28], rear: [-2.7, 0.7, 0.27] },
  hull: [[-3.15, 0.95], [-3.15, 2.0], [1.3, 2.0], [3.15, 1.25], [2.95, 0.85]], gun: { at: [0.9, 2.42], len: 2.55, r: 0.05, v: 1 },
  turret: [[-0.6, 2.04], [-0.55, 2.68], [0.5, 2.72], [1.15, 2.4], [1.05, 2.04]], zones: zonesOf(2.8, 1.55, 2.4, 0.2),
  more: (g) => { box(g, -0.45, 2.7, 0.9, 0.24, 0.9, 0.45); for (let i = 0; i < 5; i++) line(g, [[-2.7 + i * 0.95, 1.08], [-2.7 + i * 0.95, 1.85]], 0.05, 0.2) },
})
const spaa = build({ // Radar dish and twin guns
  id: 'anti-air', box: [-3.6, 3.95, 4.0, 0], wheels: { x: [-2.1, -1.3, -0.5, 0.35, 1.2, 2.0], r: 0.32 }, ends: { front: [2.75, 0.74, 0.28], rear: [-2.8, 0.72, 0.28] },
  hull: [[-3.2, 0.95], [-3.2, 1.5], [1.7, 1.55], [3.2, 1.1], [2.8, 0.72]], gun: { at: [0.9, 2.2], len: 2.3, r: 0.06, v: 1 }, second: { at: [0.9, 2.42], len: 2.3, r: 0.06, v: 0.7 },
  turret: [[-1.75, 1.6], [-1.75, 2.6], [0.85, 2.6], [1.25, 1.95], [1.1, 1.6]], zones: zonesOf(2.8, 1.3, 2.1, 0),
  more: (g) => { disc(g, 0.62, 2.28, 0.32, 0.45); line(g, [[-1.5, 2.6], [-1.5, 3.0]], 0.12, 0.6); g.save(); g.translate(-1.5, 3.3); g.rotate(-0.35); disc(g, 0, 0, 0.24, 1, 0.52); disc(g, 0.08, 0, 0.12, 0.35, 0.34); g.restore(); line(g, [[-0.9, 1.7], [-0.9, 2.5]], 0.05, 0.2) },
})
const wheeled = build({ // Eight wheels, no tracks
  id: 'wheeled', box: [-3.8, 3.0, 5.0, 0], rubber: true, wheels: { x: [-2.6, -1.3, 0.75, 2.1], r: 0.5 }, ends: { front: [0, 0, 0], rear: [0, 0, 0] },
  hull: [[-3.4, 0.85], [-3.45, 1.75], [1.7, 1.8], [3.35, 1.3], [3.1, 0.8], [2.4, 0.62], [-3.1, 0.62]], gun: { at: [0.9, 2.2], len: 3.75, r: 0.08, evac: [1.5, 2.0] },
  turret: [[-1.6, 1.84], [-1.6, 2.4], [-0.2, 2.6], [0.6, 2.54], [1.35, 2.1], [1.2, 1.84]], zones: zonesOf(3, 1.35, 2.2, 0.1),
  more: (g) => { box(g, -0.7, 2.54, 0.5, 0.2, 0.8, 0.4) },
})

// ---- Aircraft from the side

const jet: Art = {
  id: 'jet', box: [-7.6, 3.2, 7.8, -1.9], radius: 8.2, muzzle: [4.4, 0.1], pivot: [0, 0],
  draw: (g) => {
    poly(g, [[-6.8, 0.6], [-7.3, 3.0], [-5.6, 3.0], [-2.6, 0.75]], 0.95, 0.6); line(g, [[-6.9, 2.3], [-5.0, 2.3]], 0.12, 0.2)
    poly(g, [[-7.0, 0.5], [-6.9, -0.4], [-3, -0.75], [1.4, -1.35], [2.5, -0.9], [3.2, -0.45], [7.4, 0], [5.2, 0.55], [2.8, 0.85], [-3, 0.85]], 0.86, 0.36)
    poly(g, [[4.5, 0.62], [3.3, 1.35], [1.9, 1.42], [0.2, 0.86]], 0.3); line(g, [[4.5, 0.66], [3.3, 1.38], [1.9, 1.45], [0.2, 0.88]], 0.13, 1)
    poly(g, [[1.1, -1.25], [2.45, -0.85], [2.2, -0.55], [1.2, -0.6]], 0.05)
    poly(g, [[-3.9, 0.02], [1.6, 0.22], [2.0, 0.02], [-3.8, -0.3]], 1); box(g, -3.8, -0.56, 4.4, 0.2, 0.12)
    poly(g, [[-7.4, 0.15], [-5.2, 0.2], [-5.0, -0.02], [-7.3, -0.15]], 0.98)
    line(g, [[-2.6, -1.0], [0.9, -1.0]], 0.2, 0.9); poly(g, [[-2.6, -1.0], [-3, -0.7], [-2.2, -0.9]], 0.9)
    poly(g, [[-7.0, 0.5], [-6.9, -0.4], [-7.5, -0.28], [-7.5, 0.36]], 0.25)
  },
}
const attacker: Art = {
  id: 'attacker', box: [-8.2, 3.2, 8.2, -2.0], radius: 8.6, muzzle: [8.0, -0.35], pivot: [0, 0],
  draw: (g) => {
    poly(g, [[-7.6, 0.6], [-7.9, 3.0], [-6.0, 3.0], [-5.2, 0.6]], 0.96, 0.6)
    poly(g, [[-7.6, 0.5], [-5, -0.35], [2, -0.85], [6.6, -0.75], [7.7, -0.25], [6.6, 0.4], [4.6, 0.7], [-6, 0.8]], 0.82, 0.34)
    g.fillStyle = grey(0.62); g.beginPath(); g.ellipse(-3.2, 1.45, 1.9, 0.72, 0, 0, 7); g.fill(); disc(g, -1.55, 1.45, 0.4, 0.05, 0.62); line(g, [[-4.9, 1.75], [-1.6, 2.1]], 0.14, 1)
    poly(g, [[6.0, 0.5], [5.2, 1.3], [3.8, 1.4], [2.8, 0.75]], 0.25); line(g, [[6.0, 0.55], [5.2, 1.34], [3.8, 1.42], [2.8, 0.78]], 0.13, 1)
    box(g, -1.4, -0.5, 3.4, 0.36, 1); box(g, -1.4, -0.78, 3.2, 0.2, 0.1)
    for (const x of [-0.9, 0.3, 1.5]) { line(g, [[x - 0.7, -1.25], [x + 0.5, -1.25]], 0.24, 0.8) }
    line(g, [[7.2, -0.42], [8.1, -0.42]], 0.18, 1)
  },
}
const heli: Art = {
  id: 'helicopter', box: [-9.4, 3.6, 7.6, -2.2], radius: 9, muzzle: [2.3, -0.7], pivot: [0, 0],
  draw: (g, p) => {
    poly(g, [[-8.6, 0.35], [-8.9, 2.4], [-8.1, 2.4], [-6.9, 0.65], [-1.5, 1.1], [-1.5, -0.35]], 0.7, 0.42)
    const spin = p.roll ?? 0
    line(g, [[-8.5 - Math.cos(spin * 2.1) * 0.95, 1.9 - Math.sin(spin * 2.1) * 0.95], [-8.5 + Math.cos(spin * 2.1) * 0.95, 1.9 + Math.sin(spin * 2.1) * 0.95]], 0.18, 0.9)
    poly(g, [[-2.4, 1.0], [-1.6, 1.65], [0.9, 1.65], [1.6, 1.15], [2.9, 0.95], [4.3, 0.2], [5.4, -0.15], [5.2, -0.7], [3.6, -1.0], [-1.6, -0.95], [-2.8, -0.2]], 0.86, 0.4)
    poly(g, [[1.5, 1.05], [2.8, 0.85], [2.9, 0.25], [1.5, 0.25]], 0.15); poly(g, [[3.0, 0.7], [4.2, 0.12], [4.1, -0.15], [3.05, 0.1]], 0.15)
    box(g, -1.4, 1.0, 2.0, 0.5, 0.55, 0.3); box(g, -0.4, 1.65, 0.3, 0.6, 0.6)
    box(g, -1.3, -0.35, 1.9, 0.2, 1); box(g, -1.1, -0.95, 1.5, 0.46, 0.95, 0.5); box(g, -1.0, -0.72, 1.4, 0.07, 0.1)
    line(g, [[3.0, -1.15], [4.6, -1.3]], 0.14, 0.95); box(g, 2.6, -1.2, 0.7, 0.3, 0.5)
    line(g, [[0.8, -0.95], [1.2, -1.75]], 0.14, 0.6); disc(g, 1.25, -1.8, 0.32, 0.75); line(g, [[-6.3, 0.1], [-6.6, -0.6]], 0.1, 0.6)
    const w = 6.6 * Math.abs(Math.cos(spin)), v = 6.6 * Math.abs(Math.sin(spin))
    line(g, [[-0.25 - w, 2.3], [-0.25 + w, 2.3]], 0.16, 1); line(g, [[-0.25 - v, 2.42], [-0.25 + v, 2.42]], 0.12, 0.6); box(g, -0.6, 2.15, 0.7, 0.3, 0.9)
  },
}

// ---- From above. These turn, so they carry a radius.

function above(id: string, len: number, wid: number, tur: { x: number; l: number; w: number }, barrel: number, brake: boolean): Art {
  const R = Math.max(len, barrel + Math.abs(tur.x)) + 0.4
  return {
    id, box: [-R, R, R, -R], radius: R, half: [len, wid], pivot: [tur.x, 0], muzzle: [tur.x + barrel, 0],
    draw: (g, p) => {
      const roll = p.roll ?? 0
      for (const s of [-1, 1]) {
        box(g, -len, s > 0 ? wid - 0.55 : -wid, len * 2, 0.55, 0.34)
        line(g, [[-len, s * (wid - 0.28)], [len, s * (wid - 0.28)]], 0.5, 0.8, [0.2, 0.24], roll % 0.44)
      }
      box(g, -len + 0.1, -wid + 0.5, len * 2 - 0.2, (wid - 0.5) * 2, 0.5)
      box(g, len - 0.95, -wid + 0.5, 0.75, (wid - 0.5) * 2, 0.74); line(g, [[len - 0.12, -wid + 0.45], [len - 0.12, wid - 0.45]], 0.24, 1); line(g, [[len - 1.0, -wid + 0.5], [len - 1.0, wid - 0.5]], 0.14, 0.08)
      disc(g, len - 1.6, wid * 0.36, 0.3, 0.2); disc(g, len - 1.6, -wid * 0.36, 0.3, 0.2)
      for (let i = 0; i < 4; i++) line(g, [[-len + 0.4 + i * 0.32, -wid + 0.9], [-len + 0.4 + i * 0.32, wid - 0.9]], 0.1, 0.12)
      g.save(); g.translate(tur.x, 0)
      g.rotate(-((p.turret ?? 0) - (p.rot ?? 0)) * RAD)
      const back = -(p.recoil ?? 0) * 0.7
      box(g, tur.l * 0.4 + back, -0.16, barrel - tur.l * 0.4, 0.32, 1); box(g, barrel * 0.62 + back, -0.24, 0.6, 0.48, 0.8)
      if (brake) box(g, barrel - 0.5 + back, -0.32, 0.5, 0.64, 1)
      poly(g, [[-tur.l * 0.55, -tur.w * 0.72], [-tur.l * 0.55, tur.w * 0.72], [tur.l * 0.2, tur.w], [tur.l * 0.5, tur.w * 0.5], [tur.l * 0.5, -tur.w * 0.5], [tur.l * 0.2, -tur.w]], 0.82)
      line(g, [[-tur.l * 0.55, -tur.w * 0.72], [-tur.l * 0.55, tur.w * 0.72], [tur.l * 0.2, tur.w], [tur.l * 0.5, tur.w * 0.5], [tur.l * 0.5, -tur.w * 0.5], [tur.l * 0.2, -tur.w], [-tur.l * 0.55, -tur.w * 0.72]], 0.14, 0.12)
      disc(g, -tur.l * 0.12, tur.w * 0.38, 0.34, 0.2); disc(g, -tur.l * 0.12, tur.w * 0.38, 0.2, 1)
      g.restore()
    },
  }
}
const tankTop = above('tank-top', 3.6, 1.75, { x: 0, l: 3.4, w: 1.35 }, 5.0, true)
const foeTop = above('foe-top', 3.5, 1.75, { x: 0.1, l: 2.9, w: 1.3 }, 5.4, false)

const jetTop: Art = {
  id: 'jet-top', box: [-8, 8, 8, -8], radius: 8, muzzle: [6.5, 0],
  draw: (g) => {
    poly(g, [[-3.8, 0.5], [-3.9, 5.0], [-2.7, 5.0], [2.2, 1.0], [2.2, -1.0], [-2.7, -5.0], [-3.9, -5.0], [-3.8, -0.5]], 0.62)
    line(g, [[-2.7, 5.0], [2.2, 1.0]], 0.3, 1); line(g, [[-2.7, -5.0], [2.2, -1.0]], 0.3, 1)
    for (const s of [-1, 1]) line(g, [[-4.2, s * 5.05], [-1.6, s * 5.05]], 0.34, 0.95)
    poly(g, [[-7.2, 0.6], [-7.4, 2.9], [-6.5, 2.9], [-4.9, 0.7], [-4.9, -0.7], [-6.5, -2.9], [-7.4, -2.9], [-7.2, -0.6]], 0.75)
    poly(g, [[-7.3, 0.65], [2.5, 1.0], [5, 0.6], [7.6, 0], [5, -0.6], [2.5, -1.0], [-7.3, -0.65]], 0.92)
    g.fillStyle = grey(0.1); g.beginPath(); g.ellipse(3.4, 0, 1.4, 0.48, 0, 0, 7); g.fill(); line(g, [[-6.8, 0], [-3.6, 0]], 0.26, 0.15); disc(g, -7.4, 0, 0.4, 0.2)
  },
}
/** Large twin-fin aircraft, for the other side. */
const twinTop: Art = {
  id: 'twin-top', box: [-8.4, 8.4, 8.4, -8.4], radius: 8.4, muzzle: [7, 0],
  draw: (g) => {
    poly(g, [[-3.6, 1], [-4.2, 5.6], [-2.6, 5.6], [3.4, 1.2], [3.4, -1.2], [-2.6, -5.6], [-4.2, -5.6], [-3.6, -1]], 0.55)
    line(g, [[-2.6, 5.6], [3.4, 1.2]], 0.3, 0.95); line(g, [[-2.6, -5.6], [3.4, -1.2]], 0.3, 0.95)
    poly(g, [[-7.4, 1.4], [-8.2, 3.9], [-6.9, 3.9], [-4.6, 1.6], [-4.6, -1.6], [-6.9, -3.9], [-8.2, -3.9], [-7.4, -1.4]], 0.7)
    for (const s of [-1, 1]) { box(g, -7.9, s * 1.05 - 0.55, 8.6, 1.1, 0.82); line(g, [[-7.4, s * 1.8], [-4.8, s * 1.7]], 0.3, 1) }
    poly(g, [[-3, 0.5], [4, 0.75], [8, 0], [4, -0.75], [-3, -0.5]], 1)
    g.fillStyle = grey(0.1); g.beginPath(); g.ellipse(4.2, 0, 1.3, 0.42, 0, 0, 7); g.fill()
  },
}
const rocket: Art = {
  id: 'missile', box: [-2, 2, 2, -2], radius: 2, muzzle: [1.7, 0],
  draw: (g) => { box(g, -1.5, -0.2, 2.6, 0.4, 1); poly(g, [[1.1, 0.2], [1.8, 0], [1.1, -0.2]], 1); poly(g, [[-1.5, -0.8], [-0.7, 0], [-1.5, 0.8]], 0.9) },
}
export const SHIP_GUNS = [6.6, 4.2, -4.4, -6.6]
const ship: Art = {
  id: 'ship-top', box: [-11.5, 11.5, 11.5, -11.5], radius: 11.5, half: [11, 1.5],
  draw: (g, p) => {
    const hull: Pt[] = [[-10.6, 0.8], [-9.5, 1.3], [-2, 1.55], [4, 1.45], [8, 0.95], [11.2, 0], [8, -0.95], [4, -1.45], [-2, -1.55], [-9.5, -1.3], [-10.6, -0.8]]
    poly(g, hull, 0.42); line(g, [...hull, hull[0]!], 0.24, 0.95)
    box(g, -2.7, -0.85, 5.6, 1.7, 0.7); box(g, 1.2, -1.1, 1.3, 2.2, 0.95); disc(g, 0, 0, 0.55, 0.1); disc(g, -1.8, 0, 0.5, 0.1); line(g, [[-0.9, -0.7], [-0.9, 0.7]], 0.2, 0.2)
    for (const x of SHIP_GUNS) {
      g.save(); g.translate(x, 0); g.rotate(-((p.turret ?? 0) - (p.rot ?? 0)) * RAD); const b = -(p.recoil ?? 0) * 0.5
      for (const y of [-0.28, 0.28]) box(g, 0.3 + b, y - 0.1, 1.9, 0.2, 1)
      poly(g, [[-0.75, -0.62], [-0.75, 0.62], [0.6, 0.55], [0.6, -0.55]], 0.92); line(g, [[-0.75, -0.62], [-0.75, 0.62], [0.6, 0.55], [0.6, -0.55], [-0.75, -0.62]], 0.12, 0.15); g.restore()
    }
  },
}

export const ART = { tiger, abrams, t80, tall, sloped, casemate, wedge, carrier: ifv, spaa, wheeled, jet, attacker, heli, tankTop, foeTop, jetTop, twinTop, rocket, ship } satisfies Record<string, Art>
export type ArtName = keyof typeof ART
export const VEHICLE_ART: ArtName[] = ['tiger', 'abrams', 't80', 'tall', 'sloped', 'casemate', 'wedge', 'carrier', 'spaa', 'wheeled']

/** The nearest drawing for any ground vehicle in public/data/vehicles.json. It shows the type, not the exact model. */
export function artFor(v: { id: string; cls?: string; rank?: number }): ArtName {
  const id = v.id.toLowerCase()
  if (/tiger(?!_ii)|_vi_ausf_[eh]/.test(id) && !/sturmtiger|jagd|panzerjager|ausf_b/.test(id)) return 'tiger'
  if (/m1a?\d?_.*abrams|_m1_abrams|_m1a[12]/.test(id)) return 'abrams'
  if (/_t_(64|72|80|84|90)|_type_9\d|ztz_?9\d|al_khalid|bmpt/.test(id)) return 't80'
  if (/b1_|centauro|rooikat|amx_10rc|type_16|puma|sdkfz_234|btr|ztl|ptl|ba_\d|boxer|stryker|m1128|lav_/.test(id)) return 'wheeled'
  if (/leopard_2|strv_12|challenger|leclerc|merkava|ariete|type_10|_k2|vt_?4/.test(id)) return 'wedge'
  if (/bmp|bmd|bradley|marder|_m[23]a|warrior|strf_90|cv_?90|dardo|vcc|type_89|zbd|m113/.test(id)) return 'carrier'
  if (v.cls === 'spaa') return 'spaa'
  if (v.cls === 'td') return 'casemate'
  if (/t_34|t_44|t_5[45]|t_62|type_59|type_69|_is_|panther|_v_ausf|kv_/.test(id)) return 'sloped'
  return (v.rank ?? 1) >= 6 ? 'wedge' : v.cls === 'heavy' ? 'sloped' : 'tall'
}

/** A picture of a vehicle facing right, supplied by the page. `metres` is how long the whole picture should look. */
export function pictureArt(id: string, img: CanvasImageSource, w: number, h: number, shape: { box: [number, number, number, number]; hull: [number, number]; muzzle: Pt }, metres = 9.4): Art {
  const [l, t, r, b] = shape.box, k = metres / ((r - l) * w), mid = (shape.hull[0] + shape.hull[1]) / 2, half = ((shape.hull[1] - shape.hull[0]) * w * k) / 2
  const X = (fx: number) => (fx - mid) * w * k, Y = (fy: number) => (b - fy) * h * k, tall = Y(t)
  return {
    id, picture: true, box: [X(l), tall, X(r), 0], muzzle: [X(shape.muzzle[0]), Y(shape.muzzle[1])],
    zones: {
      hullFront: [half * 0.82, tall * 0.52], hullLower: [half * 0.95, tall * 0.34], hullSide: [0, tall * 0.45], hullRear: [-half * 0.97, tall * 0.5],
      turretFront: [half * 0.4, tall * 0.74], mantlet: [half * 0.5, tall * 0.72], turretSide: [0, tall * 0.76], turretRear: [-half * 0.45, tall * 0.76], roof: [0, tall * 0.95],
    },
    draw: (g) => { g.save(); g.scale(1, -1); g.drawImage(img, X(0), -Y(0), w * k, h * k); g.restore() },
  }
}
