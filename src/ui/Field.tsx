import { type RefObject, useEffect, useMemo, useRef } from 'react'
import { camera, clock, shots, stateAt, type Top } from '../ascii/battle'
import type { Scenario, Side, SimRun } from '../sim/types'
import { machine } from './machine'
import { reducedMotion } from './motion'
import { terrainOf } from './terrain'

const RAD = Math.PI / 180
export interface Reel { play: () => void; pause: () => void; seek: (seconds: number) => void }
interface Props {
  run: SimRun; scenario: Scenario; names: Record<Side, string>; tops: Record<Side, Top>; label: string
  reel: RefObject<Reel | null>; onTime: (seconds: number) => void; onPlaying: (on: boolean) => void
}

const PAINT: Record<Side, { hue: number; chroma: number }> = { me: { hue: 235, chroma: 0.045 }, foe: { hue: 48, chroma: 0.075 } }
const other = (s: Side): Side => (s === 'me' ? 'foe' : 'me')
/** The same number between 0 and 1 for the same two seeds, so a moment looks alike each time it is shown. */
const pick = (a: number, b: number) => { const q = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return q - Math.floor(q) }
const SAID = { through: 'Through', stopped: 'Stopped', bounce: 'Bounced', miss: 'Missed', cover: 'Hit cover' }

/** A simulated fight seen from above. The world is turned a quarter, so you drive in from the left. */
export function Field({ run, scenario, names, tops, label, reel, onTime, onPlaying }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const time = useMemo(() => clock(run), [run])
  const fired = useMemo(() => shots(run), [run])
  const land = useMemo(() => terrainOf(scenario), [scenario])
  // Metres driven up to each frame, to turn the tracks, and the moments worth marking.
  const way = useMemo(() => {
    const sum = (side: Side) => { let d = 0; return run.frames.map((f, i) => { const p = run.frames[Math.max(0, i - 1)]![side].at; d += Math.hypot(f[side].at[0] - p[0], f[side].at[1] - p[1]) * (f[side].v < 0 ? -1 : 1); return d }) }
    return { me: sum('me'), foe: sum('foe') }
  }, [run])
  const spotted = useMemo(() => run.events.filter((e) => e.kind === 'spot'), [run])
  const ends = useMemo(() => { const e = run.events.findLast((q) => q.kind === 'out'); return e ? { t: e.t, side: run.winner ? other(run.winner) : null } : null }, [run])
  useEffect(() => {
    const el = canvas.current!, g = el.getContext('2d')!
    const css = getComputedStyle(el), ink = (name: string) => css.getPropertyValue(name).trim()
    const C = { me: ink('--me'), foe: ink('--foe'), text: ink('--text'), good: ink('--good') }
    let W = 0, H = 0, view: ReturnType<typeof camera> = () => ({ u: 0, v: 0, k: 1 })
    let t = reducedMotion() ? time.duration : 0, playing = !reducedMotion(), seen = false, raf = 0, last = 0, told = -1
    const puff = (x: number, y: number, r: number, fill: string) => { g.beginPath(); g.arc(x, y, Math.max(r, 0), 0, 7); g.fillStyle = fill; g.fill() }

    const draw = () => {
      if (!W) return
      const dpr = el.width / W, s = Math.min(time.simAt(t), run.seconds + 2.6), { u, v, k } = view(s)
      const jolt = ends && s > ends.t && !reducedMotion() ? 5 * Math.exp(-(s - ends.t) * 6) * Math.sin((s - ends.t) * 50) : 0
      // Metres along x are the world's up, metres down y are the world's right.
      const least = W < 520 ? 36 : 46, px = 1 / k, both = { me: stateAt(run, 'me', s), foe: stateAt(run, 'foe', s) }, SIDES = ['foe', 'me'] as const
      const big = { me: Math.max(1, least / (tops.me.length * k)), foe: Math.max(1, least / (tops.foe.length * k)) }
      const n = Math.min(Math.floor(s / run.dt), run.frames.length - 1), size = Math.max(1, 0.7 * big.me)
      g.setTransform(dpr * k, 0, 0, dpr * k, dpr * (W / 2 - u * k + jolt), dpr * (H / 2 - v * k))
      land.ground(g, k)

      // Marks of the tracks in the ground.
      g.lineJoin = 'round'
      for (const side of SIDES) {
        const off = tops[side].width * 0.42 * big[side], q = both[side]
        g.beginPath()
        for (const e of [-off, off]) {
          for (let i = 0; i <= n; i += 4) { const f = run.frames[i]![side], a = f.hull * RAD, x = f.at[1] - Math.sin(a) * e, y = f.at[0] + Math.cos(a) * e; if (i) g.lineTo(x, y); else g.moveTo(x, y) }
          g.lineTo(q.at[1] - Math.sin(q.hull * RAD) * e, q.at[0] + Math.cos(q.hull * RAD) * e)
        }
        g.strokeStyle = 'oklch(0.22 0.022 100 / 0.36)'; g.lineWidth = tops[side].width * 0.2 * big[side]; g.stroke()
        // The way it came, in its own colour, so the plan can be read at a glance.
        g.beginPath(); for (let i = 0; i <= n; i += 4) { const [a, b] = run.frames[i]![side].at; if (i) g.lineTo(b, a); else g.moveTo(b, a) }
        g.lineTo(q.at[1], q.at[0]); g.strokeStyle = C[side]; g.globalAlpha = 0.38; g.lineWidth = 1.5 * px; g.stroke(); g.globalAlpha = 1
      }

      // Who has whom in sight.
      if (!both.me.dead && !both.foe.dead) for (const side of SIDES) if (both[other(side)].seen) {
        const a = both[side].at, b = both[other(side)].at, d = Math.hypot(b[1] - a[1], b[0] - a[0]) || 1, sx = (-(b[0] - a[0]) / d) * 2.5 * px * (side === 'me' ? 1 : -1), sy = ((b[1] - a[1]) / d) * 2.5 * px * (side === 'me' ? 1 : -1)
        g.beginPath(); g.moveTo(a[1] + sx, a[0] + sy); g.lineTo(b[1] + sx, b[0] + sy); g.setLineDash([7 * px, 7 * px]); g.strokeStyle = C[side]; g.globalAlpha = 0.42; g.lineWidth = 1.25 * px; g.stroke(); g.setLineDash([]); g.globalAlpha = 1
      }

      // Dust behind anything that drives quickly.
      for (const side of SIDES) for (let i = Math.max(0, n - 22); i < n; i += 2) {
        const j = i - (i % 2), f = run.frames[j]![side], pace = Math.abs(f.v)
        if (pace < 3) continue
        const age = (s - j * run.dt) / 2.2, back = tops[side].length * 0.5 * big[side] * Math.sign(f.v), a = f.hull * RAD, side2 = (pick(j, 3) - 0.5) * tops[side].width * big[side]
        if (age < 0 || age > 1) continue
        puff(f.at[1] - Math.cos(a) * back - Math.sin(a) * side2, f.at[0] - Math.sin(a) * back + Math.cos(a) * side2, (0.8 + age * 2.6) * size, `oklch(0.6 0.035 90 / ${(1 - age) * 0.13 * Math.min(pace / 8, 1)})`)
      }

      const tank = (side: Side, alpha: number) => {
        const q = both[side], shot = fired.findLast((f) => f.by === side && f.t <= s), since = shot ? s - shot.t : 9
        g.save(); g.translate(q.at[1], q.at[0]); g.globalAlpha = alpha
        machine(g, q, tops[side], { ...PAINT[side], roll: way[side][n]!, kick: since < 0.08 ? since / 0.08 : Math.max(0, 1 - (since - 0.08) / 0.5), scale: big[side] })
        g.restore()
      }
      for (const side of SIDES) tank(side, 1)
      land.crowns(g, k)
      // Under trees a tank still shows faintly, or nobody could follow the fight.
      for (const side of SIDES) if (land.wooded(both[side].at)) tank(side, 0.55)

      fired.forEach((q, id) => {
        if (s < q.t || s > q.end + 3.2) return
        const a = stateAt(run, q.by, q.t), dir = a.gun * RAD, reach = Math.max(tops[q.by].barrel, 2) * big[q.by]
        const from = [a.at[1] + Math.cos(dir) * reach, a.at[0] + Math.sin(dir) * reach] as const, to = [q.to[1], q.to[0]] as const
        const dx = to[0] - from[0], dy = to[1] - from[1], len = Math.hypot(dx, dy) || 1, age = s - q.t, fly = Math.max(q.end - q.t, 0.12), p = Math.min(age / fly, 1), since = age - fly
        // Smoke at the muzzle, thrown forward and then drifting off.
        if (age < 2.4) for (let i = 0; i < 7; i++) {
          const w = age / 2.4, out = (1 - Math.exp(-age * 5)) * (2 + pick(id, i) * 5) * size, turn = dir + (pick(id, i + 20) - 0.5) * 1.1
          puff(from[0] + Math.cos(turn) * out + age * 0.8 * size, from[1] + Math.sin(turn) * out - age * 0.5 * size, (0.7 + w * 2.6) * size, `oklch(0.82 0.012 90 / ${(1 - w) * 0.24})`)
        }
        if (age < 0.12) {
          g.save(); g.translate(...from); g.rotate(dir); const f = size * (1.3 - age * 4)
          for (const [l, w, c] of [[6.5, 1.7, 'oklch(0.78 0.17 60 / 0.85)'], [4, 0.9, 'oklch(0.97 0.08 95)']] as const) { g.beginPath(); g.moveTo(-0.3, 0); g.quadraticCurveTo(l * 0.35 * f, -w * f, l * f, 0); g.quadraticCurveTo(l * 0.35 * f, w * f, -0.3, 0); g.fillStyle = c; g.fill() }
          g.restore()
        }
        // The line of the shot stays for a moment, the round itself is the bright streak.
        g.globalAlpha = 0.55 * Math.max(0, 1 - Math.max(since, 0) / 1.1); g.strokeStyle = C[q.by]; g.lineWidth = 1.5 * px
        g.beginPath(); g.moveTo(...from); g.lineTo(from[0] + dx * p, from[1] + dy * p); g.stroke(); g.globalAlpha = 1
        if (p < 1) { const e = Math.min((len * p), 34 * px); g.lineCap = 'round'; g.strokeStyle = 'oklch(0.96 0.09 90)'; g.lineWidth = 3 * px; g.beginPath(); g.moveTo(from[0] + dx * p, from[1] + dy * p); g.lineTo(from[0] + dx * p - (dx / len) * e, from[1] + dy * p - (dy / len) * e); g.stroke(); g.lineCap = 'butt'; return }
        const metal = q.result === 'through' || q.result === 'stopped' || q.result === 'bounce', on = Math.atan2(dy, dx)
        if (metal && since < 0.5) {
          g.lineCap = 'round'
          for (let i = 0; i < 13; i++) {
            const w = since / 0.5, turn = on + Math.PI + (pick(id, i + 40) - 0.5) * (q.result === 'bounce' ? 3 : 2.2), r = (1 - (1 - w) ** 2) * (3 + pick(id, i + 60) * 7) * size, e = r * 0.7
            g.beginPath(); g.moveTo(to[0] + Math.cos(turn) * e, to[1] + Math.sin(turn) * e); g.lineTo(to[0] + Math.cos(turn) * r, to[1] + Math.sin(turn) * r); g.strokeStyle = `oklch(${0.95 - w * 0.2} 0.14 ${85 - w * 35} / ${1 - w})`; g.lineWidth = 1.75 * px; g.stroke()
          }
          g.lineCap = 'butt'
          if (since < 0.14) puff(...to, (q.result === 'through' ? 3 : 1.7) * size * (1 - since * 3), 'oklch(0.95 0.1 90 / 0.9)')
        }
        if (q.result === 'bounce' && since < 0.35) { const turn = on + (pick(id, 5) < 0.5 ? -0.8 : 0.8), r = since * 130 * size; g.beginPath(); g.moveTo(to[0] + Math.cos(turn) * r * 0.6, to[1] + Math.sin(turn) * r * 0.6); g.lineTo(to[0] + Math.cos(turn) * r, to[1] + Math.sin(turn) * r); g.strokeStyle = `oklch(0.95 0.09 90 / ${1 - since / 0.35})`; g.lineWidth = 2 * px; g.stroke() }
        const dirt = !metal, life = dirt ? 1.8 : 2.4
        if (since < life && q.result !== 'bounce') for (let i = 0; i < 8; i++) {
          const w = since / life, turn = pick(id, i + 80) * 6.28, r = (1 - Math.exp(-since * 4)) * (1 + pick(id, i + 90) * 3.4) * size
          puff(to[0] + Math.cos(turn) * r + since * 0.7 * size, to[1] + Math.sin(turn) * r - since * 0.5 * size, (0.8 + w * 2.2) * size, dirt ? `oklch(0.46 0.04 85 / ${(1 - w) * 0.34})` : `oklch(0.26 0.01 80 / ${(1 - w) * 0.3})`)
        }
      })

      // Fire and the smoke over a wreck. The wind blows to the upper right.
      for (const side of SIDES) {
        const q = both[side], [y, x] = q.at, r = size * 1.15
        if (!q.burning && !q.dead) continue
        const lost = q.dead && ends ? s - ends.t : 0
        if (q.dead && lost >= 0 && lost < 0.55) { const w = lost / 0.55; puff(x, y, (2 + w * 9) * r, `oklch(${0.9 - w * 0.35} 0.16 ${80 - w * 35} / ${(1 - w) * 0.8})`); g.beginPath(); g.arc(x, y, (3 + w * 17) * r, 0, 7); g.strokeStyle = `oklch(0.92 0.05 90 / ${(1 - w) * 0.5})`; g.lineWidth = 1.5 * px; g.stroke() }
        for (let i = 0; i < 16; i++) {
          const w = (s * 0.42 + i / 16) % 1, sway = Math.sin(i * 2.4 + s) * 0.8
          if (q.dead && lost < w * 2.4) continue
          puff(x + (w * 11 + sway) * r, y - (w * 9 - sway) * r, (1 + w * 4) * r, `oklch(${0.17 + w * 0.12} 0.006 70 / ${(1 - w) * (q.dead ? 0.46 : 0.28)})`)
        }
        g.globalCompositeOperation = 'lighter'
        puff(x, y, (3.6 + Math.sin(s * 17) * 0.4) * r, 'oklch(0.6 0.16 50 / 0.16)')
        for (let i = 0; i < 26; i++) { const w = (s * (1.3 + pick(i, 4)) + pick(i, 7)) % 1, a = pick(i, 9) * 6.28, d = pick(i, 11) * 1.5; puff(x + (Math.cos(a) * d + w * 2) * r, y + (Math.sin(a) * d - w * 2.1) * r, (1 - w) * (0.35 + pick(i, 13) * 0.55) * r, `oklch(${0.74 - w * 0.24} 0.17 ${68 - w * 34} / ${0.62 * (1 - w * 0.6)})`) }
        g.globalCompositeOperation = 'source-over'
      }

      // Words and gauges stay one size on the screen.
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.lineJoin = 'round'
      const X = (x: number) => W / 2 + (x - u) * k, Y = (y: number) => H / 2 + (y - v) * k
      const write = (text: string, x: number, y: number, fill: string, font = "600 14px 'Archivo Variable', sans-serif") => { g.font = font; g.strokeStyle = 'oklch(0.17 0.014 110 / 0.82)'; g.lineWidth = 4; g.strokeText(text, x, y); g.fillStyle = fill; g.fillText(text, x, y) }
      const soft = "500 13px 'Archivo Variable', sans-serif"

      for (const e of spotted) {
        const w = (s - e.t) / 0.9, b = both[other(e.by)]
        if (w < 0 || w > 1) continue
        const r = 46 - 18 * (1 - (1 - w) ** 3), x = X(b.at[1]), y = Y(b.at[0]); g.strokeStyle = C[e.by]; g.globalAlpha = 1 - w * w; g.lineWidth = 2
        for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(x, y, r, i * 1.5708 + 0.45, i * 1.5708 + 1.12); g.stroke() }
        g.globalAlpha = 1
      }

      const dirs = { me: 1, foe: 1 } as Record<Side, number>
      dirs.me = both.me.at[0] < both.foe.at[0] ? -1 : 1; dirs.foe = -dirs.me
      g.textAlign = 'center'
      const taken: number[] = []
      for (const side of SIDES) {
        const q = both[side], x = X(q.at[1]), y = Y(q.at[0]), lift = Math.max(tops[side].length * k * 0.5, least / 2) * 1.06 + 10
        const status = q.dead ? 'Knocked out' : q.doing
        g.font = soft; const half = Math.max(g.measureText(status).width, 60) / 2; g.font = "600 14px 'Archivo Variable', sans-serif"
        const wide = Math.max(half, g.measureText(names[side]).width / 2), tx = Math.min(Math.max(x, wide + 12), W - wide - 12)
        const ty = Math.min(Math.max(dirs[side] < 0 ? y - lift - 30 : y + lift + 12, 24), H - 42)
        taken.push(ty + 12, y); write(names[side], tx, ty, C[side]); write(status, tx, ty + 17, C.text, soft)
        if (q.dead) continue
        // Reload above, one mark for each of the crew below.
        const bw = 60, by = ty + 25
        g.fillStyle = 'oklch(0.17 0.014 110 / 0.8)'; g.fillRect(tx - bw / 2 - 2, by - 2, bw + 4, 12)
        g.fillStyle = q.gunOut ? 'oklch(0.5 0.01 90)' : C[side]; g.globalAlpha = 0.28; g.fillRect(tx - bw / 2, by, bw, 3); g.globalAlpha = 1; g.fillRect(tx - bw / 2, by, bw * q.load, 3)
        const each = (bw + 2) / q.crewMax
        for (let i = 0; i < q.crewMax; i++) { g.globalAlpha = i < q.crew ? 0.9 : 0.22; g.fillStyle = C.text; g.fillRect(tx - bw / 2 + i * each, by + 5, each - 2, 3) }
        g.globalAlpha = 1
      }

      // What became of each shot, on the side away from the name.
      for (const q of fired) {
        const w = (s - q.end) / 1.9, on = other(q.by)
        if (w < 0 || w > 1 || !q.result) continue
        const hit = q.result === 'through' || q.result === 'stopped' || q.result === 'bounce', x = X(q.to[1]), y = Y(q.to[0])
        const text = hit && q.pen && q.need ? `${SAID[q.result]} ${Math.round(q.pen)} / ${q.need > 1999 ? '2000+' : Math.round(q.need)} mm` : SAID[q.result]
        g.globalAlpha = Math.min(1, (1 - w) * 3); g.font = "600 14px 'Archivo Variable', sans-serif"; const half = g.measureText(text).width / 2 + 10
        write(text, Math.min(Math.max(x, half), W - half), Math.min(Math.max(y - dirs[on] * (34 + w * 8) + 5, 20), H - 12), q.result === 'through' ? C.good : C.text); g.globalAlpha = 1
      }

      if (s >= run.seconds - 0.05) {
        // Wherever the picture is emptiest.
        const free = (y: number) => Math.min(...taken.map((q) => Math.abs(q - y))), y = [48, H / 2, H - 44].reduce((a, b) => (free(b) > free(a) + 8 ? b : a))
        g.globalAlpha = Math.min(1, (s - run.seconds + 0.05) / 0.4); write(run.winner ? `${names[run.winner]} wins` : 'Nobody wins', W / 2, y, run.winner ? C[run.winner] : C.text, `650 ${W < 520 ? 20 : 26}px 'Archivo Variable', sans-serif`); g.globalAlpha = 1
      }
      const bar = k > 4 ? 20 : k > 1.6 ? 50 : 200, pace = time.rateAt(Math.min(s, run.seconds))
      g.textAlign = 'left'; g.fillStyle = C.text; g.fillRect(16, H - 18, bar * k, 2); write(`${bar} m`, 16 + bar * k + 8, H - 13, C.text, soft)
      if (playing && pace > 1.4) { g.textAlign = 'right'; write(`${Math.round(pace)}\u00d7 speed`, W - 16, H - 13, C.text, soft) }
    }
    const tell = () => { const s = Math.min(time.simAt(t), run.seconds), q = Math.round(s * 10); if (q !== told) { told = q; onTime(s) } }
    const tick = (now: number) => {
      raf = 0
      if (!playing || !seen) return
      t = Math.min(t + Math.min((now - (last || now)) / 1000, 0.1), time.duration); last = now
      draw(); tell()
      if (t >= time.duration) { playing = false; onPlaying(false) } else raf = requestAnimationFrame(tick)
    }
    const wake = () => { last = 0; if (!raf && playing && seen) raf = requestAnimationFrame(tick) }
    const size = new ResizeObserver(([e]) => {
      W = e!.contentRect.width; H = e!.contentRect.height
      const dpr = Math.min(devicePixelRatio || 1, 2); el.width = Math.round(W * dpr); el.height = Math.round(H * dpr)
      view = camera(run, W / 2 - (W < 520 ? 56 : 90), H / 2 - (H < 320 ? 84 : 100), 8); draw()
    })
    const sight = new IntersectionObserver(([e]) => { seen = e!.isIntersecting; wake() }, { threshold: 0.25 })
    size.observe(el); sight.observe(el); onPlaying(playing); tell()
    reel.current = {
      play: () => { if (t >= time.duration) t = 0; playing = true; onPlaying(true); wake() },
      pause: () => { playing = false; onPlaying(false) },
      seek: (s) => { t = time.sceneAt(s); playing = false; onPlaying(false); draw(); tell() },
    }
    return () => { size.disconnect(); sight.disconnect(); cancelAnimationFrame(raf); reel.current = null }
  }, [run]) // eslint-disable-line
  return <canvas ref={canvas} className="field-view" role="img" aria-label={label} />
}
