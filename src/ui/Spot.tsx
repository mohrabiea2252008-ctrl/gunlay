import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import type { BattleMap } from '../types'
import type { Spot, SpotPlan } from '../types2'
import { bearing, distance, gridRef, m, type Point, wind } from './geo'
import { reducedMotion } from './motion'

export type Role = 'rush' | 'snipe' | 'flank' | 'cap'
export const ROLES: Record<Role, string> = { rush: 'Early rush', snipe: 'Long-range snipe', flank: 'Flanking', cap: 'Cap defense' }
export const TEAM = { 1: 'Blue', 2: 'Red' } as const
export const RINGS = [400, 800, 1200]

/** Same key as in scripts/spots/routes.py. */
export const spotKey = (s: Spot) => `${s.map}${s.layout ? `~${s.layout}` : ''}:${Math.round(s.at[0])},${Math.round(s.at[1])}:${s.kind}`

const CLASS: Record<Spot['kind'], string> = {
  'hull-down': 'Hull-down MBT or heavy tank', overwatch: 'Sniper: MBT or tank destroyer', 'spawn-watch': 'Sniper: MBT or tank destroyer',
  ambush: 'Tank destroyer or MBT', flank: 'Light scout or fast MBT', brawl: 'Heavy tank or well-armoured MBT',
}
const WORDS: Record<string, string> = { N: 'north', E: 'east', S: 'south', W: 'west' }
/** NNW becomes north-west: eight directions are plenty when someone is shooting at you. */
const from = (deg: number) => { const w = wind(Math.round(deg / 45) * 45 % 360); return [...w].map((c) => WORDS[c]).join('-') }
const minutes = (s: number) => (s < 90 ? `${Math.round(s / 5) * 5} s` : `${Math.floor(s / 60)} min${Math.round((s % 60) / 10) * 10 % 60 ? ` ${Math.round((s % 60) / 10) * 10} s` : ''}`)
const list = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`)

const SIDE = { left: 'your left', right: 'your right', back: 'behind you', front: 'the front' }
/** How the other side gets round the position: what players say, else what the ground says. */
export const flanked = (s: Spot, p: SpotPlan) => s.flank ?? s.beat ?? (p.flank ? `${TEAM[p.flank.side]} can drive ${m(p.flank.m)} round and shoot you from ${SIDE[p.flank.hits]} at ${m(p.flank.range)}.` : null)

/** The words on the card of one position. Every number comes from routes.json. */
export function brief(s: Spot, p: SpotPlan, map: BattleMap) {
  const at = s.at as Point
  const side = p.ways[0]!.side
  const foe = TEAM[side === 1 ? 2 : 1].toLowerCase()
  const grid = (q: readonly number[]) => gridRef(map, q as Point)
  const covers = [p.covers.length ? `${list(p.covers)}` : '', p.exits.length ? `the way out of the ${foe} spawn` : ''].filter(Boolean)
  return {
    covers: covers.length ? list(covers).replace(/^./, (c) => c.toUpperCase()) : null,
    ways: p.ways.map((w) => ({
      side: w.side,
      time: `${m(w.m)}, about ${minutes(w.m / (50 / 3.6))} at 50 km/h`,
      steps: w.steps,
      pace: !w.beat ? null : w.beat.kmh === null ? 'Enemies can see the open stretch early.' : w.beat.kmh >= 25 ? `Drive ${w.beat.kmh} km/h or more to cross before enemy scouts look.` : null,
    })),
    gun: p.dep === null ? 'Not known' : p.dep <= 0 ? 'None needed' : `\u2212${p.dep}\u00b0 or better`,
    cls: CLASS[s.kind],
    danger: p.counter.map((c) => ({ grid: grid(c), text: `${m(Math.round(distance(at, c as Point) / 10) * 10)} to the ${from(bearing(at, c as Point))}` })),
    out: p.back ? `Reverse ${p.back.m} m ${p.back.way}` : 'Smoke, then the way you came',
  }
}

export function SpotCard({ spot, plan, map, passed, next }: { spot: Spot; plan: SpotPlan | undefined; map: BattleMap; /** Last stop the marker went by, per side */ passed: Record<number, number>; next?: { title: string; go: () => void } | undefined }) {
  if (!plan) return <div className="brief"><p>{spot.note}</p>{(spot.flank || spot.beat) && <section><p className="way">{spot.flank ? 'How they flank you' : 'How to flank it'}</p><p>{spot.flank ?? spot.beat}</p></section>}</div>
  const b = brief(spot, plan, map)
  return (
    <div className="brief">
      <p>{spot.note}</p>
      {b.ways.map((w) => (
        <section key={w.side}>
          <p className="way"><i className={`team${w.side}`} aria-hidden="true" />{TEAM[w.side]} spawn<small>{w.time}</small></p>
          <ol>{w.steps.map((q, i) => <li key={i} data-open={q.open || undefined} data-peek={q.peek} data-now={passed[w.side] === i || undefined}>{q.text}</li>)}</ol>
          {w.pace && <p className="pace">{w.pace}</p>}
        </section>
      ))}
      {plan.next && next && <section><p className="way"><i className="go" aria-hidden="true" />Where to go next</p><p>Move {m(plan.next.m)} {plan.next.way} to <button type="button" className="link" onClick={next.go}>{next.title}</button>.</p></section>}
      {flanked(spot, plan) && <section><p className="way"><i className="foe" aria-hidden="true" />{!spot.flank && spot.beat ? 'How to flank it' : 'How they flank you'}</p><p>{flanked(spot, plan)}</p></section>}
      <dl>
        {b.covers && <div><dt>Covers</dt><dd>{b.covers}</dd></div>}
        <div><dt>Shots at</dt><dd>{m(plan.range)}</dd></div>
        <div><dt>Gun depression</dt><dd>{b.gun}</dd></div>
        <div><dt>Bring</dt><dd>{b.cls}</dd></div>
        <div><dt>Way out</dt><dd>{b.out}</dd></div>
        {b.danger.length > 0 && <div><dt>Can hit you</dt><dd>{b.danger.map((d, i) => <span key={i} className="danger"><b>{d.grid ?? 'Off the grid'}</b>{d.text}</span>)}</dd></div>}
      </dl>
    </div>
  )
}

const path = (pts: readonly Point[]) => pts.map((q) => q.join(',')).join(' ')
type Way = SpotPlan['ways'][number]
interface Leg { pts: Point[]; along: number[]; from: number; to: number; open: boolean }
/** The way in metres: every stretch with the distance at which it starts and ends, and at which each stop lies. */
function measure(w: Pick<Way, 'line'> & Partial<Pick<Way, 'steps'>>) {
  let run = 0
  const legs: Leg[] = w.line.map((l) => {
    const pts = l.pts as Point[], along = [run]
    for (let i = 1; i < pts.length; i++) along.push((run += distance(pts[i - 1]!, pts[i]!)))
    return { pts, along, from: along[0]!, to: run, open: !!l.open }
  })
  const near = (p: readonly number[]) => { let best = 0, d = Infinity; for (const l of legs) l.pts.forEach((q, i) => { const e = distance(q, p as Point); if (e < d) { d = e; best = l.along[i]! } }); return best }
  return { legs, total: run, stops: (w.steps ?? []).map((s, i) => (i === w.steps!.length - 1 ? run : near(s.at))) }
}
function placeAt(legs: Leg[], d: number): Point {
  const l = legs.find((x) => d <= x.to) ?? legs.at(-1)!
  const i = Math.max(1, l.along.findIndex((a) => a >= d)), [a, b] = [l.pts[i - 1]!, l.pts[i] ?? l.pts[i - 1]!]
  const u = Math.min(Math.max((d - l.along[i - 1]!) / Math.max((l.along[i] ?? d) - l.along[i - 1]!, 1e-6), 0), 1)
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]
}

const TURN = 0.5, SWEEP = 2.4, ROUND = 3.4
/** Seconds on the chart for a five-second stop. */
const HOLD = 1.8
/** A sightline that stops short of the target and ends in a small bar. */
function Sight({ a, b, className }: { a: Point; b: Point; className: string }) {
  const n = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), 1), [ux, uy] = [(b[0] - a[0]) / n, (b[1] - a[1]) / n]
  return <g className={className}><line pathLength={1} x1={a[0] + ux * 13} y1={a[1] + uy * 13} x2={b[0]} y2={b[1]} /><line className="end" x1={b[0] - uy * 7} y1={b[1] + ux * 7} x2={b[0] + uy * 7} y2={b[1] - ux * 7} /></g>
}
/** What the chart shows for the chosen position. A tank drives each way in, then the view opens and the gun sweeps it. */
export function SpotLines({ spot, plan, at, k, cones, side, take, onStop }: { spot: Spot; plan: SpotPlan; at: (p: readonly number[]) => Point; k: number; cones: boolean; side: 0 | 1 | 2; /** Another number plays it again */ take: number; onStop: (side: number, stop: number) => void }) {
  const ways = useMemo(() => plan.ways.filter((w) => !side || w.side === side || plan.ways.length === 1).map((w) => { const got = measure(w), i = w.steps.findIndex((q) => q.peek); return { w, ...got, hold: i < 0 ? null : got.stops[i]! } }), [plan, side])
  const round = useMemo(() => (plan.flank ? measure(plan.flank) : null), [plan])
  const root = useRef<SVGGElement>(null)
  const clock = useRef(0)
  const [x, y] = at(spot.at)
  const reach = (n: number, deg: number) => { const a = (deg * Math.PI) / 180; return [x + Math.sin(a) * n * k, y - Math.cos(a) * n * k] as Point }
  const fan = plan.cone.map((n, i) => reach(n, plan.dir + 30 - i * 3))
  const roll = Math.min(Math.max(Math.max(...ways.map((w) => w.total)) / 260, 3), 6.5), drive = roll + (ways.some((w) => w.hold !== null) ? HOLD : 0)

  const pose = () => {
    const g = root.current
    if (!g) return
    const t = clock.current, ease = (p: number) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2)
    ways.forEach(({ legs, total, stops, w, hold }, n) => {
      // One run, or two with the five seconds between them.
      const first = hold === null ? roll : Math.max(roll * (hold / total), 0.6), rest = drive - HOLD - first
      const d = hold === null ? ease(Math.min(t / drive, 1)) * total : t < first ? ease(t / first) * hold : t < first + HOLD ? hold : hold + ease(Math.min((t - first - HOLD) / Math.max(rest, 0.1), 1)) * (total - hold)
      const el = g.querySelector<SVGGElement>(`[data-way="${n}"]`), mark = g.querySelector(`[data-mark="${n}"]`)
      if (hold !== null) el?.style.setProperty('--peek', String(Math.min(Math.max((t - first) / 0.35, 0), 1)))
      if (!el || !mark) return
      el.querySelectorAll<SVGPolylineElement>('.way-done').forEach((q, i) => { const l = legs[i]!; q.style.strokeDashoffset = String(1 - Math.min(Math.max((d - l.from) / Math.max(l.to - l.from, 1e-6), 0), 1)) })
      const here = placeAt(legs, d), ahead = placeAt(legs, Math.min(d + 14, total)), behind = placeAt(legs, Math.max(d - 14, 0)), [px, py] = at(here)
      const along = bearing(behind, ahead), u = Math.min(Math.max((t - drive) / TURN, 0), 1), deg = along + ((((plan.dir - along) % 360) + 540) % 360 - 180) * u
      mark.setAttribute('transform', `translate(${px} ${py}) rotate(${deg})`)
      onStop(w.side, stops.findLastIndex((s) => s <= d + 1))
    })
    const open = Math.min(Math.max((t - drive - TURN) / 0.6, 0), 1), grow = 1 - (1 - open) ** 3
    g.querySelector('.cone')?.setAttribute('transform', `translate(${x} ${y}) scale(${grow}) translate(${-x} ${-y})`)
    g.style.setProperty('--there', String(open))
    const s = (t - drive - TURN - 0.4) / SWEEP, beam = g.querySelector('.beam')
    if (beam) {
      const f = s <= 0 || s >= 1 ? 10 : 10 - 10 * Math.sin(s * Math.PI * 2), i = Math.min(Math.floor(f), 19), n = plan.cone[i]! + (plan.cone[i + 1]! - plan.cone[i]!) * (f - i), [bx, by] = reach(n, plan.dir + 30 - f * 3)
      beam.setAttribute('x2', String(bx)); beam.setAttribute('y2', String(by))
    }
    // Last, an enemy takes the way round.
    const foe = g.querySelector<SVGGElement>('.flanker'), done = g.querySelector<SVGPolylineElement>('.round-done')
    if (round && foe && done) {
      const f = Math.min(Math.max((t - drive - TURN - 0.4 - SWEEP) / ROUND, 0), 1), e = f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2, d = e * round.total
      const [px, py] = at(placeAt(round.legs, d)), along = bearing(placeAt(round.legs, Math.max(d - 14, 0)), placeAt(round.legs, Math.min(d + 14, round.total)))
      const face = bearing(placeAt(round.legs, round.total), spot.at as Point), u = Math.min(Math.max((f - 0.92) / 0.08, 0), 1), deg = along + ((((face - along) % 360) + 540) % 360 - 180) * u
      foe.style.opacity = f > 0 ? '1' : '0'
      foe.setAttribute('transform', `translate(${px} ${py}) rotate(${deg})`)
      done.style.strokeDashoffset = String(1 - e)
      g.style.setProperty('--hit', String(u))
    }
  }
  const paint = useRef(pose)
  paint.current = pose
  useLayoutEffect(() => { pose() })
  useEffect(() => {
    const end = drive + TURN + 0.4 + SWEEP + (round ? ROUND : 0)
    if (reducedMotion()) { clock.current = end; paint.current(); return }
    // The chart needs a moment to bring the way into view.
    clock.current = 0
    let raf = 0, last = 0, wait = 0.45
    const tick = (now: number) => {
      const dt = Math.min((now - (last || now)) / 1000, 0.1); last = now
      if (wait > 0) wait -= dt; else clock.current = Math.min(clock.current + dt, end)
      paint.current()
      if (clock.current < end) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [spot, side, take, drive, round])
  return (
    <g className="ops-lines" ref={root} aria-hidden="true">
      <g className="ranges">{RINGS.map((r) => { const [tx, ty] = reach(r, plan.dir); return <g key={r} className="ring-line"><circle cx={x} cy={y} r={r * k} />{r * k > 40 && <text x={tx} y={ty + 4} textAnchor="middle">{r} m</text>}</g> })}</g>
      {cones && <><polygon className="cone" points={path([[x, y], ...fan])} />{!plan.sights.length && <line className="beam" x1={x} y1={y} x2={x} y2={y} />}{plan.sights.map((q) => <Sight key={`${q}`} className="sight" a={[x, y]} b={at(q)} />)}</>}
      {plan.next && (() => { const [nx, ny] = at(plan.next.at); return <g className="next"><polyline className="next-case" points={path(plan.next.line.map(at))} /><polyline points={path(plan.next.line.map(at))} /><circle cx={nx} cy={ny} r="16" /></g> })()}
      {ways.map(({ w }, n) => (
        <g key={w.side} data-way={n}>
          <polyline className="way-case" points={path(w.line.flatMap((l) => l.pts.map(at)))} />
          {w.line.map((l, i) => <polyline key={`a${i}`} className={l.open ? 'way-line open' : 'way-line'} points={path(l.pts.map(at))} />)}
          {w.line.map((l, i) => <polyline key={`b${i}`} pathLength={1} className={l.open ? 'way-done open' : 'way-done'} points={path(l.pts.map(at))} />)}
          {cones && w.peek?.sights.map((q) => <Sight key={`${q}`} className="sight peek" a={at(w.peek!.at)} b={at(q)} />)}
          {w.steps.slice(0, -1).map((q, i) => { const [sx, sy] = at(q.at); return <g key={i} className={`stop-mark${q.open ? ' open' : ''}${q.peek ? ' hold' : ''}${i ? '' : ` start${w.side}`}`} transform={`translate(${sx} ${sy})`}><circle r={q.peek ? 11 : i ? 8 : 10} /><text y="4" textAnchor="middle">{q.peek ? '5s' : 'abcde'[i]}</text></g> })}
        </g>
      ))}
      {plan.back && (() => { const [bx, by] = at(plan.back.at); return <g className="back-mark"><line x1={x} y1={y} x2={bx} y2={by} /><circle cx={bx} cy={by} r="4" /></g> })()}
      {round && plan.flank && (() => { const all = plan.flank.line.flatMap((l) => l.pts.map(at)), [ex, ey] = all.at(-1)!; return <g className="round"><polyline points={path(all)} /><polyline className="round-done" pathLength={1} points={path(all)} /><line className="hit" x1={ex} y1={ey} x2={x} y2={y} /></g> })()}
      {!round && plan.counter.map((c) => { const [cx, cy] = at(c); return <g key={`${c}`} className="counter"><line x1={cx} y1={cy} x2={x} y2={y} /><path d="M-6-6 6 6M6-6-6 6" transform={`translate(${cx} ${cy})`} /></g> })}
      {ways.map(({ w }, n) => <g key={w.side} data-mark={n} className={`marcher side${w.side}`}><path d="M-6-9.5h3.2v19H-6ZM2.8-9.5H6v19H2.8Z" /><rect x="-3.6" y="-9" width="7.2" height="18" /><path d="M-.9-1V-16H.9V-1Z" /><circle cy="1" r="3.6" /></g>)}
      {round && plan.flank && <g className={`marcher flanker side${plan.flank.side}`}><path d="M-6-9.5h3.2v19H-6ZM2.8-9.5H6v19H2.8Z" /><rect x="-3.6" y="-9" width="7.2" height="18" /><path d="M-.9-1V-16H.9V-1Z" /><circle cy="1" r="3.6" /></g>}
    </g>
  )
}
