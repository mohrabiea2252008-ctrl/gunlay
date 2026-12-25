import type { Cover, Scenario, XY } from './types'

/** Where things are and what they block. Every cover outline is convex and runs anticlockwise. */
export interface Block { cover: Cover; nx: number[]; ny: number[]; c: number[]; mid: XY }
export interface Ground { scenario: Scenario; w: number; h: number; solid: Block[]; trees: Block[]; ridges: Block[]; nodes: XY[]; next: number[][]; far: number[][] }

/** How near a planned route passes to a wall, metres. Wider than half of any hull is long. */
const CLEAR = 4.3
/** Behind a ridge the turret shows over it for this many metres. Further back the slope hides the whole vehicle. */
export const CREST = 12
/** A crew this near the edge of a wood looks out of it. */
const EDGE = 5

function block(cover: Cover): Block {
  const nx: number[] = [], ny: number[] = [], c: number[] = []
  let mx = 0, my = 0
  cover.at.forEach(([x, y], i) => {
    const [x2, y2] = cover.at[(i + 1) % cover.at.length]!
    const l = Math.hypot(x2 - x, y2 - y)
    nx.push((y2 - y) / l)
    ny.push((x - x2) / l)
    c.push((x * (y2 - y) + y * (x - x2)) / l)
    mx += x / cover.at.length
    my += y / cover.at.length
  })
  return { cover, nx, ny, c, mid: [mx, my] }
}

/** Metres outside the outline, negative inside. */
export function outside(b: Block, x: number, y: number): number {
  let d = -Infinity
  for (let i = 0; i < b.c.length; i++) d = Math.max(d, b.nx[i]! * x + b.ny[i]! * y - b.c[i]!)
  return d
}

// Where the last line entered and left, 0 to 1 along it. Returned through these two, because this is the inner loop.
let into = 0
let out = 1
function crosses(b: Block, x0: number, y0: number, x1: number, y1: number, grow = 0): boolean {
  into = 0
  out = 1
  for (let i = 0; i < b.c.length; i++) {
    const d0 = b.nx[i]! * x0 + b.ny[i]! * y0 - b.c[i]! - grow
    const d1 = b.nx[i]! * x1 + b.ny[i]! * y1 - b.c[i]! - grow
    if (d0 > 0) {
      if (d1 > 0) return false
      const f = d0 / (d0 - d1)
      if (f > into) into = f
    } else if (d1 > 0) {
      const f = d0 / (d0 - d1)
      if (f < out) out = f
    }
    if (into > out) return false
  }
  return true
}

/** Metres to the first wall or rock on the way, Infinity when the way is free. */
export function wall(g: Ground, x0: number, y0: number, x1: number, y1: number): number {
  let f = Infinity
  for (const b of g.solid) if (crosses(b, x0, y0, x1, y1) && into < f) f = into
  return f * Math.hypot(x1 - x0, y1 - y0)
}

/** Walls, rocks and woods. */
export function sees(g: Ground, x0: number, y0: number, x1: number, y1: number): boolean {
  for (const b of g.solid) if (crosses(b, x0, y0, x1, y1)) return false
  for (const b of g.trees) if (crosses(b, x0, y0, x1, y1) && outside(b, x0, y0) > EDGE) return false
  return true
}

/** What the ridges hide of a vehicle at 1, seen from 0: 0 nothing, 1 the hull, 2 all of it. */
export function ridged(g: Ground, x0: number, y0: number, x1: number, y1: number): 0 | 1 | 2 {
  let most: 0 | 1 | 2 = 0
  for (const b of g.ridges) {
    if (!crosses(b, x0, y0, x1, y1) || into === 0 || out === 1) continue // standing on it, in the open
    const l = Math.hypot(x1 - x0, y1 - y0)
    const mine = into * l, theirs = (1 - out) * l
    if (theirs <= CREST) most = most || 1
    else if (mine > CREST) return 2
  }
  return most
}

/** Metres from here to a ridge between the two, Infinity without one. A gun that cannot dip cannot fire over a ridge this near. */
export function crestAhead(g: Ground, x0: number, y0: number, x1: number, y1: number): number {
  let d = Infinity
  for (const b of g.ridges) if (crosses(b, x0, y0, x1, y1) && into > 0 && out < 1) d = Math.min(d, into * Math.hypot(x1 - x0, y1 - y0))
  return d
}

export const free = (g: Ground, x: number, y: number, r: number): boolean =>
  x >= r && y >= r && x <= g.w - r && y <= g.h - r && g.solid.every((b) => outside(b, x, y) >= r)

/** The nearest place a circle of this radius fits. */
export function pushOut(g: Ground, x: number, y: number, r: number): XY {
  for (let k = 0; k < 4; k++) {
    let moved = false
    for (const b of g.solid) {
      let d = outside(b, x, y)
      if (d < r) {
        // Out through the nearest side that does not lead off the map.
        let e = -1
        d = -Infinity
        for (let i = 0; i < b.c.length; i++) {
          const s = b.nx[i]! * x + b.ny[i]! * y - b.c[i]!
          const px = x + b.nx[i]! * (r - s), py = y + b.ny[i]! * (r - s)
          if (s > d && px >= r - 0.01 && py >= r - 0.01 && px <= g.w - r + 0.01 && py <= g.h - r + 0.01) { d = s; e = i }
        }
        if (e < 0) continue
        x += b.nx[e]! * (r - d + 1e-4)
        y += b.ny[e]! * (r - d + 1e-4)
        moved = true
      }
    }
    const cx = Math.min(Math.max(x, r), g.w - r), cy = Math.min(Math.max(y, r), g.h - r)
    if (cx === x && cy === y && !moved) break
    x = cx
    y = cy
  }
  return [x, y]
}

function drivable(g: Pick<Ground, 'solid'>, a: XY, b: XY): boolean {
  for (const s of g.solid) {
    // A vehicle already tight against a wall may leave along it.
    const grow = Math.min(CLEAR, outside(s, ...a) - 0.05, outside(s, ...b) - 0.05)
    if (crosses(s, a[0], a[1], b[0], b[1], grow)) return false
  }
  return true
}

const GROUNDS = new Map<Scenario, Ground>()
export function groundOf(scenario: Scenario): Ground {
  const known = GROUNDS.get(scenario)
  if (known) return known
  const blocks = scenario.cover.map(block)
  const solid = blocks.filter((b) => b.cover.blocks.move)
  const [w, h] = scenario.size
  const base = { scenario, w, h, solid, trees: blocks.filter((b) => b.cover.kind === 'trees'), ridges: blocks.filter((b) => b.cover.blocks.hullOnly) }
  const g: Ground = { ...base, nodes: [], next: [], far: [] }
  for (const b of solid) {
    b.cover.at.forEach(([x, y], i) => {
      const j = (i + b.c.length - 1) % b.c.length
      const k = (CLEAR + 0.6) / (1 + b.nx[i]! * b.nx[j]! + b.ny[i]! * b.ny[j]!)
      const p: XY = [x + k * (b.nx[i]! + b.nx[j]!), y + k * (b.ny[i]! + b.ny[j]!)]
      if (free(g, p[0], p[1], CLEAR)) g.nodes.push(p)
    })
  }
  const n = g.nodes.length
  g.far = g.nodes.map((a, i) => g.nodes.map((b, j) => (i === j ? 0 : drivable(g, a, b) ? Math.hypot(a[0] - b[0], a[1] - b[1]) : Infinity)))
  g.next = g.nodes.map(() => g.nodes.map((_, j) => j))
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const d = g.far[i]![k]! + g.far[k]![j]!
    if (d < g.far[i]![j]!) { g.far[i]![j] = d; g.next[i]![j] = g.next[i]![k]! }
  }
  GROUNDS.set(scenario, g)
  return g
}

/** The way there round the buildings and rocks, without the starting point. */
export function route(g: Ground, from: XY, to: XY): XY[] {
  if (drivable(g, from, to)) return [to]
  // Right up against a wall no way looks open. Step away from it first.
  if (!free(g, from[0], from[1], CLEAR)) {
    const off = pushOut(g, from[0], from[1], CLEAR + 0.2)
    if (free(g, off[0], off[1], CLEAR)) return [off, ...route(g, off, to)]
  }
  const reach = (p: XY) => g.nodes.map((n) => (drivable(g, p, n) ? Math.hypot(n[0] - p[0], n[1] - p[1]) : Infinity))
  const a = reach(from), b = reach(to)
  let best = Infinity, i = -1, j = -1
  for (let p = 0; p < a.length; p++) {
    if (a[p] === Infinity) continue
    for (let q = 0; q < b.length; q++) {
      const d = a[p]! + g.far[p]![q]! + b[q]!
      if (d < best) { best = d; i = p; j = q }
    }
  }
  if (i < 0) return [to]
  const path: XY[] = [g.nodes[i]!]
  while (i !== j) { i = g.next[i]![j]!; path.push(g.nodes[i]!) }
  path.push(to)
  return path
}

/** How openly a vehicle stands here for a crew at the eye: 0 out of sight, 1.2 with only the turret showing, 4 in full view. */
function shown(g: Ground, ex: number, ey: number, x: number, y: number): number {
  if (!sees(g, ex, ey, x, y)) return 0
  const r = ridged(g, ex, ey, x, y)
  return r === 2 ? 0 : r === 1 ? 1.2 : 4
}

/**
 * A way round to the side or the rear of an enemy, kept out of its sight as far as the ground allows. A metre in full view counts
 * as five metres in cover, so a long way behind houses beats a short one across a field. Null when no such place can be reached.
 * `next` is where the enemy will likely be by then: that view counts nearly as much.
 */
export function around(g: Ground, from: XY, eye: XY, facing: number, radius: number, next: XY = eye): XY[] | null {
  const s = Math.max(6, Math.sqrt(g.w * g.h) / 44), nx = Math.ceil(g.w / s), ny = Math.ceil(g.h / s), n = nx * ny
  const at = (i: number): XY => [((i % nx) + 0.5) * s, (Math.floor(i / nx) + 0.5) * s]
  const open = new Float32Array(n).fill(-1)
  const cost = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1)
  const both = (x: number, y: number) => Math.max(shown(g, eye[0], eye[1], x, y), next === eye ? 0 : 0.8 * shown(g, next[0], next[1], x, y))
  const look = (i: number) => {
    if (open[i]! >= 0) return open[i]!
    const [x, y] = at(i)
    const v = !free(g, x, y, CLEAR) ? 99 : both(x, y) + (Math.hypot(x - eye[0], y - eye[1]) < 30 ? 8 : 0)
    return (open[i] = v)
  }
  // Smallest first.
  const heap: [number, number][] = []
  const push = (d: number, i: number) => {
    let k = heap.push([d, i]) - 1
    while (k > 0) { const p = (k - 1) >> 1; if (heap[p]![0] <= heap[k]![0]) break; [heap[p], heap[k]] = [heap[k]!, heap[p]!]; k = p }
  }
  const pop = () => {
    const top = heap[0]!, end = heap.pop()!
    if (heap.length) {
      heap[0] = end
      for (let k = 0; ;) { let m = k; for (const q of [2 * k + 1, 2 * k + 2]) if (q < heap.length && heap[q]![0] < heap[m]![0]) m = q; if (m === k) break; [heap[m], heap[k]] = [heap[k]!, heap[m]!]; k = m }
    }
    return top
  }
  for (let i = 0; i < n; i++) {
    const [x, y] = at(i), d = Math.hypot(x - from[0], y - from[1])
    if (d < 1.6 * s && look(i) < 99 && drivable(g, from, [x, y])) { cost[i] = d; push(d, i) }
  }
  let best = Infinity, goal = -1
  while (heap.length) {
    const [d, i] = pop()
    if (d > cost[i]!) continue
    if (d >= best) break
    const [x, y] = at(i), R = Math.hypot(x - eye[0], y - eye[1])
    if (R > 28 && R < 1.4 * radius && shown(g, eye[0], eye[1], x, y) >= 4) {
      // Off the way it faces: 90 degrees is its side, 180 its rear.
      const off = Math.abs(((((Math.atan2(x - eye[0], y - eye[1]) - facing) * 180) / Math.PI + 540) % 360 + 360) % 360 - 180)
      const all = d + 0.4 * Math.abs(R - radius) + (off < 65 ? Infinity : off < 85 ? 40 : 0)
      if (all < best) { best = all; goal = i }
    }
    const cx = i % nx, cy = Math.floor(i / nx)
    for (let ay = -1; ay <= 1; ay++) for (let ax = -1; ax <= 1; ax++) {
      const qx = cx + ax, qy = cy + ay
      if ((!ax && !ay) || qx < 0 || qy < 0 || qx >= nx || qy >= ny) continue
      const j = qy * nx + qx, v = look(j)
      if (v >= 99) continue
      const e = d + s * (ax && ay ? Math.SQRT2 : 1) * (1 + (v + look(i)) / 2)
      if (e < cost[j]!) { cost[j] = e; prev[j] = i; push(e, j) }
    }
  }
  if (goal < 0) return null
  const cells: number[] = []
  for (let i = goal; i >= 0; i = prev[i]!) cells.unshift(i)
  // Pull it straight wherever that shows no more of the vehicle.
  const path: XY[] = []
  for (let i = 0; i < cells.length - 1;) {
    let k = i + 1
    for (let j = cells.length - 1; j > i + 1; j--) {
      const a = at(cells[i]!), b = at(cells[j]!), l = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(2, Math.ceil(l / s))
      if (!drivable(g, a, b)) continue
      let sum = 0
      for (let q = 0; q < m; q++) sum += (l / m) * (1 + both(a[0] + ((b[0] - a[0]) * (q + 0.5)) / m, a[1] + ((b[1] - a[1]) * (q + 0.5)) / m))
      if (sum <= 1.02 * (cost[cells[j]!]! - cost[cells[i]!]!)) { k = j; break }
    }
    path.push(at(cells[k]!))
    i = k
  }
  return path.length ? path : [at(goal)]
}
