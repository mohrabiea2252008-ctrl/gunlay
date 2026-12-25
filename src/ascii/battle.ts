/**
 * Draws a simulated fight from above. Nothing here decides anything: every position, shot and result comes from the run.
 * The world is turned a quarter: its up is right on the picture, so the player drives in from the left and the wide shape is used.
 */
import type { Cover, Scenario, Side, SimEvent, SimRun, TankState, XY } from '../sim/types'
import { RAD, clamp, hash, lerp, recoil, type Caption, type Pt } from './math'
import type { Scene } from './player'
import { stampOf, type Actor, type Ground, type Stage } from './stage'
import { PLAIN_TOP, topArt, type Top } from './tops'

export { topOf, type Top } from './tops'

export interface BattleScene extends Scene {
  /** Simulation seconds at a progress of 0 to 1, as the player reports it */
  secondsAt: (progress: number) => number
  /** Progress to seek to for a moment in the simulation */
  progressAt: (seconds: number) => number
  /** 1 at real time, up to 4 in quiet stretches */
  speedAt: (progress: number) => number
}

const FASTEST = 4
/** Seconds shown after the last frame, for the smoke to rise */
const TAIL = 2.6
const RESULTS = ['through', 'stopped', 'bounce', 'miss', 'cover'] as const
type Result = (typeof RESULTS)[number]
const isResult = (k: SimEvent['kind']): k is Result => (RESULTS as readonly string[]).includes(k)
const other = (s: Side): Side => (s === 'me' ? 'foe' : 'me')
const SIDES: Side[] = ['foe', 'me']

// ---- Time

export interface Clock { duration: number; simAt: (sceneSeconds: number) => number; sceneAt: (simSeconds: number) => number; rateAt: (simSeconds: number) => number }
/** Real time around everything that matters, faster where both sides only drive or reload. */
export function clock(run: Pick<SimRun, 'events' | 'seconds'>, tail = TAIL): Clock {
  const busy: [number, number][] = [[0, 1.4], [run.seconds - 1.2, run.seconds + tail]]
  for (const e of run.events) {
    if (e.kind === 'decide') continue
    if (e.kind === 'fire') busy.push([e.t - 1, e.t + 1])
    else busy.push([e.t - 0.6, e.t + (e.kind === 'spot' ? 1 : 1.7)])
  }
  const STEP = 0.05, n = Math.max(1, Math.ceil((run.seconds + tail) / STEP)), end = run.seconds + tail, scene = new Float64Array(n + 1), rate = new Float64Array(n + 1).fill(FASTEST)
  // The speed rises over 1.2 s of quiet and falls the same way, so it never lurches.
  for (const [a, b] of busy) for (let i = Math.max(0, Math.floor((a - 1.2) / STEP)); i <= Math.min(n, Math.ceil((b + 1.2) / STEP)); i++) {
    const s = i * STEP, u = clamp(Math.max(a - s, s - b, 0) / 1.2)
    rate[i] = Math.min(rate[i]!, 1 + (FASTEST - 1) * u * u * (3 - 2 * u))
  }
  const h = end / n
  for (let i = 1; i <= n; i++) scene[i] = scene[i - 1]! + (h * 2) / (rate[i - 1]! + rate[i]!)
  const duration = scene[n]!
  const sceneAt = (s: number) => { const u = clamp(s / h, 0, n), i = Math.min(n - 1, Math.floor(u)); return lerp(scene[i]!, scene[i + 1]!, u - i) }
  const simAt = (t: number) => {
    let lo = 0, hi = n
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (scene[m]! <= t) lo = m; else hi = m }
    return clamp((lo + (t - scene[lo]!) / (scene[lo + 1]! - scene[lo]! || 1)) * h, 0, end)
  }
  return { duration, simAt, sceneAt, rateAt: (s) => rate[clamp(Math.round(s / h), 0, n)]! }
}

// ---- State between frames

const turn = (a: number, b: number, u: number) => a + ((((b - a) % 360) + 540) % 360 - 180) * u
export function stateAt(run: Pick<SimRun, 'frames' | 'dt'>, side: Side, s: number): TankState {
  const last = run.frames.length - 1, f = clamp(s / run.dt, 0, last), i = Math.min(Math.floor(f + 1e-9), last), u = clamp(f - i), a = run.frames[i]![side], b = run.frames[Math.min(i + 1, last)]![side]
  return { ...a, at: [lerp(a.at[0], b.at[0], u), lerp(a.at[1], b.at[1], u)], hull: turn(a.hull, b.hull, u), gun: turn(a.gun, b.gun, u), v: lerp(a.v, b.v, u), load: b.load < a.load ? (u < 0.5 ? a.load : b.load) : lerp(a.load, b.load, u) }
}

// ---- Shots

export interface Shot { by: Side; t: number; end: number; to: XY; result: Result | null; pen?: number; need?: number }
/** Pairs each shot with what became of it. A fast round crosses the field between two frames, so its flight is drawn from these. */
export function shots(run: Pick<SimRun, 'events' | 'frames' | 'dt'>): Shot[] {
  const out: Shot[] = [], open: Record<Side, Shot[]> = { me: [], foe: [] }
  const past = (by: Side, t: number): XY => {
    const a = stateAt(run, by, t), b = stateAt(run, other(by), t), d = Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]) + 40
    return [a.at[0] + Math.sin(a.gun * RAD) * d, a.at[1] + Math.cos(a.gun * RAD) * d]
  }
  for (const e of [...run.events].sort((a, b) => a.t - b.t)) {
    if (e.kind === 'fire') { const s: Shot = { by: e.by, t: e.t, end: e.t + 0.5, to: past(e.by, e.t), result: null }; out.push(s); open[e.by].push(s) }
    else if (isResult(e.kind)) {
      const s = open[e.by].shift()
      if (!s) continue
      s.end = e.t; s.result = e.kind; s.pen = e.pen; s.need = e.need
      if (e.at) s.to = e.at
      else if (e.kind === 'through' || e.kind === 'stopped' || e.kind === 'bounce') s.to = stateAt(run, other(e.by), e.t).at
    }
  }
  return out
}

/** The moment that settled it, for a still picture. */
export function decisive(run: Pick<SimRun, 'events' | 'seconds'>): number {
  const out = run.events.find((e) => e.kind === 'out'), hits = run.events.filter((e) => e.kind === 'through')
  const hit = out ? hits.filter((e) => e.t <= out.t + 0.01).at(-1) : hits.at(-1)
  return Math.min((hit ?? out ?? run.events.filter((e) => e.kind === 'fire').at(-1))?.t ?? run.seconds / 2, run.seconds) + 0.3
}

// ---- Camera

export interface View { u: number; v: number; k: number }
/**
 * Follows both tanks. The scale is the lowest one needed in the seconds around each moment, then averaged,
 * so it eases in ahead of time and still never cuts a tank off. Half sizes in page units. `u` is world up, `v` world right.
 */
export function camera(run: Pick<SimRun, 'frames' | 'dt'>, halfW: number, halfH: number, kMax: number): (s: number) => View {
  const n = run.frames.length, w = Math.max(1, Math.round(1.4 / run.dt))
  const slide = (a: Float64Array, r: number) => { // mean over i-r..i+r, ends held
    const out = new Float64Array(n); let sum = 0
    const at = (i: number) => a[clamp(i, 0, n - 1)]!
    for (let i = -r; i <= r; i++) sum += at(i)
    for (let i = 0; i < n; i++) { out[i] = sum / (2 * r + 1); sum += at(i + r + 1) - at(i - r) }
    return out
  }
  const mid = (axis: 0 | 1) => slide(slide(Float64Array.from(run.frames, (f) => (f.me.at[axis] + f.foe.at[axis]) / 2), w), w)
  const u = mid(1), v = mid(0)
  const need = Float64Array.from(run.frames, (f, i) => {
    const du = Math.max(Math.abs(f.me.at[1] - u[i]!), Math.abs(f.foe.at[1] - u[i]!)), dv = Math.max(Math.abs(f.me.at[0] - v[i]!), Math.abs(f.foe.at[0] - v[i]!))
    return Math.log(Math.min(kMax, halfW / Math.max(du, 1e-6), halfH / Math.max(dv, 1e-6)))
  })
  const low = new Float64Array(n)
  for (let i = 0; i < n; i++) { let m = Infinity; for (let j = Math.max(0, i - 2 * w); j <= Math.min(n - 1, i + 2 * w); j++) m = Math.min(m, need[j]!); low[i] = m }
  const k = slide(slide(low, w), w)
  return (s) => { const f = clamp(s / run.dt, 0, n - 1), i = Math.floor(f), j = Math.min(i + 1, n - 1), q = f - i; return { u: lerp(u[i]!, u[j]!, q), v: lerp(v[i]!, v[j]!, q), k: Math.exp(lerp(k[i]!, k[j]!, q)) } }
}

// ---- Ground

const S = {
  wall: stampOf('#', 3), roof: [stampOf('=', 2), stampOf('-', 1)], rock: [stampOf('*', 2), stampOf('o', 2), stampOf('+', 1)], rim: stampOf('%', 3),
  crown: stampOf('&', 3), leaf: [stampOf('o', 2), stampOf('*', 1)], under: stampOf('.', 1), grass: [stampOf('.', 0), stampOf(',', 0), stampOf('`', 0)],
  top: stampOf('=', 3), slope: stampOf('-', 2), foot: stampOf(':', 1),
}
const inside = (p: Pt[], x: number, y: number) => {
  let hit = false
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const a = p[i]!, b = p[j]!; if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit }
  return hit
}
export function groundOf(cover: Cover[]): Ground {
  const list = cover.map((c) => { const p = c.at.map(([x, y]): Pt => [y, x]), us = p.map((q) => q[0]), vs = p.map((q) => q[1]); return { kind: c.kind, p, u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) } })
  return (u, v, du, dv, col, row) => {
    const noise = hash(col * 7919 + row * 104729)
    for (const c of list) {
      if (u < c.u0 || u > c.u1 || v < c.v0 || v > c.v1 || !inside(c.p, u, v)) continue
      const rim = !inside(c.p, u - du, v) || !inside(c.p, u + du, v) || !inside(c.p, u, v - dv) || !inside(c.p, u, v + dv)
      if (c.kind === 'building') return rim ? S.wall : S.roof[row & 1]!
      if (c.kind === 'rock') return rim ? S.rim : S.rock[Math.floor(noise * 3)]!
      if (c.kind === 'ridge') { // a long crest with slopes falling off both ways
        const wide = c.u1 - c.u0 > c.v1 - c.v0, q = wide ? Math.abs((v - c.v0) / (c.v1 - c.v0) - 0.5) : Math.abs((u - c.u0) / (c.u1 - c.u0) - 0.5)
        return q < 0.17 || q * (wide ? c.v1 - c.v0 : c.u1 - c.u0) < (wide ? dv : du) * 0.6 ? S.top : q < 0.34 ? S.slope : S.foot
      }
      let near = 9
      const G = 7.5, gi = Math.floor(u / G), gj = Math.floor(v / G)
      for (let i = gi - 1; i <= gi + 1; i++) for (let j = gj - 1; j <= gj + 1; j++) { const h = i * 337 + j * 7193, r = 2.8 + hash(h + 1) * 1.6; near = Math.min(near, Math.hypot((i + 0.2 + hash(h) * 0.6) * G - u, (j + 0.2 + hash(h + 2) * 0.6) * G - v) / r) }
      return near < 0.42 ? S.crown : near < 1 ? S.leaf[noise < 0.5 ? 0 : 1]! : S.under
    }
    const patch = hash(Math.floor(u / 34) * 71 + Math.floor(v / 26) * 1301)
    return noise < 0.012 + patch * 0.045 ? S.grass[Math.floor(noise * 1e4) % 3]! : 0
  }
}

// ---- Tank tracks

interface Mark { t: number; at: XY; hull: number; run: number }
function tracks(run: SimRun, side: Side): { marks: Mark[]; rolled: Float64Array } {
  const marks: Mark[] = [], rolled = new Float64Array(run.frames.length)
  let far = 0, next = 0
  run.frames.forEach((f, i) => {
    const a = f[side], b = run.frames[Math.max(0, i - 1)]![side], d = Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1])
    while (next <= far + d && d > 0) { const u = (next - far) / d; marks.push({ t: (i - 1 + u) * run.dt, at: [lerp(b.at[0], a.at[0], u), lerp(b.at[1], a.at[1], u)], hull: a.hull, run: marks.length }); next += 1.2 }
    far += d
    rolled[i] = rolled[Math.max(0, i - 1)]! + d * Math.sign(a.v || 1)
  })
  return { marks, rolled }
}

// ---- The scene

const NOTE: Partial<Record<Result, string>> = { through: 'through', stopped: 'stopped', bounce: 'bounced' }

export function battleScene(run: SimRun, scenario: Scenario, names: { me: string; foe: string }, tops: Partial<Record<Side, Top>> = {}): BattleScene {
  if (!run.frames.length) throw new Error('A battle needs at least one frame')
  const time = clock(run), top = { me: tops.me ?? PLAIN_TOP, foe: tops.foe ?? PLAIN_TOP }
  const fired = shots(run), captions: Caption[] = [{ at: 0, text: scenario.line }]
  for (const e of run.events) if (e.kind !== 'decide') captions.push({ at: time.sceneAt(e.t) / time.duration, text: e.text })
  captions.push({ at: time.sceneAt(run.seconds + 0.6) / time.duration, text: run.why })
  captions.sort((a, b) => a.at - b.at)
  return {
    id: `battle-${scenario.id}`, title: `${names.me} against ${names.foe}, ${scenario.title.toLowerCase()}`, duration: time.duration, still: time.sceneAt(decisive(run)) / time.duration, captions,
    secondsAt: (p) => Math.min(time.simAt(clamp(p) * time.duration), run.seconds),
    progressAt: (s) => time.sceneAt(s) / time.duration,
    speedAt: (p) => time.rateAt(time.simAt(clamp(p) * time.duration)),
    setup: () => {
      const ground = groundOf(scenario.cover), art = { me: topArt('me', top.me), foe: topArt('foe', top.foe) }, wake = { me: tracks(run, 'me'), foe: tracks(run, 'foe') }
      const since = (side: Side, key: 'burning' | 'dead') => { const i = run.frames.findIndex((f) => f[side][key]); return i < 0 ? Infinity : i * run.dt }
      const events = (side: Side, kind: SimEvent['kind']) => run.events.find((e) => e.kind === kind && (e.by === side || run.frames[Math.min(run.frames.length - 1, Math.ceil(e.t / run.dt) + 1)]![side].dead))
      const lit = { me: since('me', 'burning'), foe: since('foe', 'burning') }, out = { me: Math.min(since('me', 'dead'), Infinity), foe: Math.min(since('foe', 'dead'), Infinity) }
      for (const side of SIDES) { const e = out[side] < Infinity ? events(side, 'out') : undefined; if (e) out[side] = Math.min(out[side], e.t) }
      const seen = (side: Side, s: number) => { let n = 0; for (let i = 0; i < 5; i++) n += stateAt(run, side, s - i * 0.09).seen ? 1 : 0; return n / 5 }
      // Your name sits on the lower side of your tank, or on the upper one while you are higher in the picture. It swaps slowly.
      const lower = new Float64Array(run.frames.length)
      { let v = run.frames[0]!.me.at[0] >= run.frames[0]!.foe.at[0] - 12 ? 1 : -1, want = v; run.frames.forEach((f, i) => { const d = f.me.at[0] - f.foe.at[0]; if (d > 14) want = 1; else if (d < -14) want = -1; v += clamp(want - v, -0.16, 0.16); lower[i] = v }) }

      let made = '', view: (s: number) => View = () => ({ u: 0, v: 0, k: 1 }), span = 9
      return (st: Stage, t: number) => {
        const s = time.simAt(t), W = st.x1 - st.x0, H = st.y1 - st.y0, sizeKey = `${st.cols}x${st.rows}x${W.toFixed(1)}`
        if (made !== sizeKey) {
          made = sizeKey
          span = Math.max(10, 17 * st.cell[0]) // a tank never gets smaller than this, or it could not be told from a rock
          const long = Math.max(top.me.length, top.foe.length)
          view = camera(run, W / 2 - span * 0.95 - 1, Math.max(H * 0.2, H / 2 - span * 0.5 - st.row * 2.1 - 0.6), Math.max(15, span) / long)
        }
        const cam = view(s), k = cam.k, X = (p: XY): number => 50 + (p[1] - cam.u) * k, Y = (p: XY): number => 21 + (p[0] - cam.v) * k
        const now = { me: stateAt(run, 'me', s), foe: stateAt(run, 'foe', s) }
        const scale = (side: Side) => Math.exp(Math.round(Math.log(Math.max(k, span / Math.max(top[side].length, 4.6))) * 25) / 25)
        const m = { me: scale('me'), foe: scale('foe') }
        const actor = (side: Side, q: TankState, at: number): Actor => {
          const shot = fired.filter((f) => f.by === side && f.t <= at).at(-1)
          return { art: art[side], x: X(q.at), y: Y(q.at), m: m[side], team: side, pose: { rot: q.hull, turret: q.gun, recoil: shot ? recoil(at - shot.t) : 0, roll: wake[side].rolled[clamp(Math.round(at / run.dt), 0, run.frames.length - 1)]! / 4 } }
        }
        /** Points near a tank move out with it when it is drawn larger than the ground around it. */
        const onto = (p: XY, side: Side, at: number): Pt => {
          const c = stateAt(run, side, at).at, dx = p[1] - c[1], dy = p[0] - c[0], ex = Math.hypot(dx, dy) < 9 ? m[side] : k
          return [X(c) + dx * ex, Y(c) + dy * ex]
        }

        st.ground('g', cam.u, cam.v, k, ground)

        for (const side of SIDES) {
          const half = (top[side].width / 2 - 0.3) * m[side], stride = 2 ** Math.max(0, Math.ceil(Math.log2((st.cell[0] * 1.3) / (1.2 * k))))
          for (const q of wake[side].marks) {
            if (q.t > s) break
            if (q.run % stride) continue
            const x = X(q.at), y = Y(q.at), a = q.hull * RAD, nx = -Math.sin(a) * half, ny = Math.cos(a) * half
            st.mote(x + nx, y + ny, ':', 'world', 1); st.mote(x - nx, y - ny, ':', 'world', 1)
          }
        }

        const body = { me: actor('me', now.me, s), foe: actor('foe', now.foe, s) }
        // A thin line along the gun, once that side sees its enemy and the gun has swung on to it.
        for (const side of SIDES) {
          const vis = now[side].dead || now[other(side)].dead ? 0 : seen(other(side), s)
          const bearing = Math.atan2(body[other(side)].y - body[side].y, body[other(side)].x - body[side].x) / RAD
          if (vis < 0.5 || Math.abs(turn(0, now[side].gun - bearing, 1)) > 12) continue
          const [x, y] = st.muzzle(body[side]), d = Math.hypot(body.foe.x - body.me.x, body.foe.y - body.me.y) - span * 0.9, a = now[side].gun * RAD, gap = st.cell[0] * 2.6
          for (let i = 1; i * gap < d; i++) st.mote(x + Math.cos(a) * i * gap, y + Math.sin(a) * i * gap, '.', side, 2)
        }

        for (const side of SIDES) {
          const dead = s >= out[side], hidden = side === 'foe' && !dead && s < out.me ? 1 - seen('foe', s) : 0
          st.actor({ ...body[side], fade: dead ? 0.5 : 1 - hidden * 0.62 })
        }

        // Shots
        for (const f of fired) {
          const age = s - f.t
          if (age < 0 || s - f.end > 2.4) continue
          const q = stateAt(run, f.by, f.t), from = st.muzzle({ ...actor(f.by, q, f.t), pose: { rot: q.hull, turret: q.gun } }), hits = f.result === 'through' || f.result === 'stopped' || f.result === 'bounce'
          const to = hits ? onto(f.to, other(f.by), f.end) : ([X(f.to), Y(f.to)] as Pt), dir = Math.atan2(to[1] - from[1], to[0] - from[0]) / RAD, after = s - f.end
          st.blast(from[0], from[1], q.gun, age, 0.62)
          if (after < 0) shell(st, from, to, age / Math.max(f.end - f.t, 0.01))
          else if (after < 0.22) st.line(from[0], from[1], to[0], to[1], 'smoke', { tone: after < 0.1 ? 1 : 0, every: after < 0.1 ? 1 : 2 }) // the path stays a moment, or a close shot would never be seen
          if (after < 0 || !f.result) continue
          if (f.result === 'through') {
            st.sparks(to[0], to[1], dir + 180, 130, after, 14, 'accent', 7)
            if (after < 1.3) st.mark(to[0], to[1], span * 0.24, after, clamp(after / 0.16))
          } else if (f.result === 'bounce') {
            const plate = now[other(f.by)].hull, off = 2 * plate - dir // glances along the plate it struck
            st.sparks(to[0], to[1], off, 46, after, 15, 'smoke', 12)
          } else if (f.result === 'stopped') st.sparks(to[0], to[1], dir + 180, 150, after, 10, 'smoke', 5)
          else st.dust(to[0], to[1], after, 0.55)
        }

        for (const side of SIDES) {
          const { x, y } = body[side]
          if (s >= lit[side] && s < out[side]) { st.burn(x, y, s - lit[side], 0.42); flames(st, x, y, s, span * 0.16) }
          if (s >= out[side]) { st.boom(x, y, s - out[side], 0.95, 'accent', 2.4); st.burn(x, y, s - out[side] - 0.35, 0.62); flames(st, x, y, s, span * 0.22) }
        }
        st.flushSmoke()

        // A scale, since tanks are drawn larger than the ground at long range, and whether time runs faster than real
        const nice = [10, 20, 50, 100, 200, 500].findLast((v) => v * k <= W * 0.24) ?? 10
        st.label(`${nice} m`, st.x0 + 1.5 + nice * k + st.row * 0.6, st.y0 + st.row * 0.75, { align: 'left', ink: 'world' })
        st.line(st.x0 + 1.5, st.y0 + st.row * 0.75, st.x0 + 1.5 + nice * k, st.y0 + st.row * 0.75, 'world', { c: '-', tone: 3 })
        const rate = time.rateAt(s)
        if (rate >= 1.5) st.label(`>> ${Math.round(rate)}x`, st.x1 - 1.5, st.y0 + st.row * 0.75, { align: 'right', ink: 'world' })

        // Names and reload, never inside a tank
        const low = lower[clamp(Math.round(s / run.dt), 0, run.frames.length - 1)]!
        for (const side of SIDES) {
          const q = now[side], dead = s >= out[side], dirn = side === 'me' ? low : -low, r = span * 0.42 + st.row * 1.25
          const hide = side === 'foe' && !dead && s < out.me && seen('foe', s) < 0.5, x = body[side].x, y = clamp(body[side].y + dirn * r, st.y0 + st.row * 1.1, st.y1 - st.row * 1.2)
          st.label(names[side], x, y - st.row * 0.48, { ink: side, tone: hide ? 1 : 3 })
          if (dead) st.label('knocked out', x, y + st.row * 0.48, { ink: 'accent' })
          else if (q.gunOut) st.label('gun out', x, y + st.row * 0.48, { ink: side })
          else if (hide) st.label('not seen', x, y + st.row * 0.48, { ink: side, tone: 1 })
          else st.bar(q.tracksOut ? 'tracks out' : 'reload', x, y + st.row * 0.48, q.load, { ink: side, align: 'center', cells: 8 })
        }
        for (const f of fired) {
          const after = s - f.end, note = f.result && NOTE[f.result], hit = other(f.by)
          if (!note || after < 0.05 || after > 1.3 || s >= out[hit]) continue
          const dirn = hit === 'me' ? -low : low
          st.label(note, body[hit].x, clamp(body[hit].y + dirn * (span * 0.42 + st.row * 0.9), st.y0 + st.row * 0.6, st.y1 - st.row * 0.7), { ink: f.result === 'through' ? 'accent' : 'smoke' })
        }
      }
    },
  }
}

function shell(st: Stage, a: Pt, b: Pt, u: number) {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / d, dy = (b[1] - a[1]) / d, x = a[0] + dx * d * u, y = a[1] + dy * d * u, back = Math.min(12, d * u)
  st.line(x - dx * back, y - dy * back, x - dx * back * 0.5, y - dy * back * 0.5, 'smoke', { tone: 1, every: 2 })
  st.line(x - dx * back * 0.5, y - dy * back * 0.5, x, y, 'smoke', { tone: 3 })
  st.dot(x, y, '@', 'smoke')
}
function flames(st: Stage, x: number, y: number, s: number, r: number) {
  const beat = Math.floor(s * 9)
  for (let i = 0; i < 9; i++) { const h = hash(i * 41 + beat * 7), a = hash(i * 13 + 5) * 6.28, d = Math.sqrt(hash(i * 3 + 1)) * r; if (h > 0.25) st.dot(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8, h > 0.7 ? '^' : '*', 'accent', h > 0.5 ? 3 : 1) }
}
