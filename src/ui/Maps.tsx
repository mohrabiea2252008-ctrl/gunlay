import { Play } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { GameData } from '../data/load'
import type { BattleMap } from '../types'
import { useJson } from '../data/more'
import type { AirPlan, MapVersion, Match, Spot, SpotPlan, WideMap } from '../types2'
import { Chart } from './Chart'
import { plain } from './Garage'
import { battleGrid, gridRef, letter, lift, n0 } from './geo'
import { Sheet } from './Picker'
import { type Role, ROLES, SpotCard, SpotLines, spotKey, TEAM } from './Spot'
import { clear, spread } from './spread'

type Kind = 'ground' | 'air' | 'naval'
const TABS: Record<Kind, string> = { ground: 'Ground', air: 'Air', naval: 'Naval' }
const SPOT: Record<Spot['kind'], string> = { overwatch: 'Long view', 'hull-down': 'Hull-down', ambush: 'Ambush', flank: 'Flank route', 'spawn-watch': 'Watches a spawn', brawl: 'Close fight' }
const ROLE = { fighter: 'Fighter', missile: 'Missile fighter', strike: 'Ground attack' }
const HEIGHT = { high: 'Go high', low: 'Stay low', either: 'High or low both work' }

const CAPS = ['', '1 cap', '2 caps', '3 caps']
/** How a match with one or two caps is won. */
const RULES = ['', 'One cap for both teams. Whoever holds it drains the other team’s tickets, and every kill costs them more.', 'Each team starts with one cap. Lose yours and your tickets drop fast, so someone has to stay near it. Every kill costs the other team tickets too.']
/** Whether a way starts at one of these spawns. */
const starts = (m: Match, w: SpotPlan['ways'][number]) => { const p = w.line[0]?.pts[0]; return !!p && m.spawns.some((s) => s.side === w.side && Math.hypot(s.at[0] - p[0], s.at[1] - p[1]) < 150) }

const across = (d: number) => `${(d / 1000).toFixed(d < 9950 ? 1 : 0)} km across`

const inside = (m: Match, p: readonly number[]) => p[0]! >= m.sw[0] && p[0]! <= m.ne[0] && p[1]! >= m.sw[1] && p[1]! <= m.ne[1]

/** A point in the middle of the view, up to 700 m out, so that the frame shows what the position looks at. */
const reach = (s: Spot, p: SpotPlan): [number, number] => { const n = Math.min(Math.max(...p.cone.slice(7, 14)), 700), a = (p.dir * Math.PI) / 180; return [s.at[0] + Math.sin(a) * n, s.at[1] + Math.cos(a) * n] }

interface MapAdvice { notes: { for: string; text: string[] }[]; source: { url: string; site: string; date: string } }

interface Props { data: GameData; group: string | undefined; id: string | undefined; onOpen: (group: Kind, id: string) => void; onAim: (map: string, layout?: string) => void }

export function Maps({ data, group, id: link, onOpen, onAim }: Props) {
  // A link may name a version of the map and a position on it: avg_poland~big@2245,2510
  const [place, goal] = (link ?? '').split('@')
  const [id, key] = (place ?? '').split('~')
  const wide = useJson<WideMap[]>('/data/wide-maps.json')
  const air = useJson<WideMap[]>('/data/air-maps.json')
  const naval = useJson<WideMap[]>('/data/naval-maps.json')
  const spots = useJson<Spot[]>('/data/spots.json')
  const layouts = useJson<Record<string, MapVersion[]>>('/data/layouts.json')
  const plans = useJson<Record<string, AirPlan[]>>('/data/air-plans.json')
  const advice = useJson<Record<string, MapAdvice>>('/data/map-notes.json')
  const kind: Kind = group === 'air' || group === 'naval' ? group : 'ground'
  const [full, setFull] = useState(false)
  const plansFor = useJson<Record<string, SpotPlan>>('/data/routes.json')
  const [team, setTeam] = useState<1 | 2 | 0>(0)
  const [role, setRole] = useState<Role | ''>('')
  const [cones, setCones] = useState(true)
  const list = useRef<HTMLOListElement>(null)
  const [picked, setPicked] = useState<number | null>(null)
  const [plan, setPlan] = useState(0)
  const [take, setTake] = useState(0)
  const [passed, setPassed] = useState<Record<number, number>>({})
  const [choosing, setChoosing] = useState(false)
  const [game, setGame] = useState(0)

  const lists = { ground: data.maps, air: air ?? [], naval: naval ?? [] }
  const map = lists[kind].find((x) => x.id === id) ?? lists[kind].find((x) => x.id === 'avg_poland') ?? lists[kind][0] ?? data.maps.find((x) => x.id === 'avg_poland') ?? data.maps[0]!
  const ground = data.maps.find((x) => x.id === map.id)
  const level = wide?.find((x) => x.id === map.id)
  const area = kind === 'ground' ? (full && level ? level : map) : map
  const versions = (kind === 'ground' && layouts?.[map.id]) || []
  const byGoal = goal && !key ? spots?.find((q) => q.map === map.id && q.at.map(Math.round).join() === goal)?.layout : undefined
  const base = versions.find((v) => v.key === (key ?? byGoal)) ?? versions[0]
  /** Three caps first, then the same ground with two and with one. */
  const matches = useMemo<Match[]>(() => (base ? [base, ...(base.matches ?? [])] : []), [base])
  const match = matches[game] ?? matches[0]
  const version = useMemo(() => base && match && { ...base, ...match }, [base, match])
  const caps = match?.zones.length ?? 0
  const title = version?.name ?? map.name
  /** The map with the squares the game shows for this battle. */
  const squares = useMemo(() => ground && version && { ...ground, grid: battleGrid(version) }, [ground, version])
  const marks = (kind === 'ground' ? { ...level, zones: version?.zones, spawns: version?.spawns } : map) as Partial<WideMap>
  /** The way from the spawns of this match. Where a team starts somewhere else, routes-matches.json has its own. */
  const others = useJson<Record<string, SpotPlan>>(match && match !== base ? '/data/routes-matches.json' : null)
  const ready = useMemo(() => {
    if (!plansFor || !match || match === base) return plansFor
    if (others === undefined) return undefined
    const n = matches.indexOf(match)
    return Object.fromEntries(Object.entries(plansFor).filter(([k]) => k.startsWith(map.id)).flatMap(([k, p]) => { const own = others?.[`${k}#${n}`]; if (own) return [[k, own.next ? { ...own, next: { ...own.next, key: own.next.key.split('#')[0]! } } : own]]; const ways = p.ways.filter((w) => starts(match, w)); return ways.length ? [[k, { ...p, ways }]] : [] })) as Record<string, SpotPlan>
  }, [plansFor, others, match, matches, base, map.id])
  const planOf = (q: Spot) => ready?.[spotKey(q)]
  /** Blue or red when only that side uses the position, nothing when both do. */
  const tone = (q: Spot) => { const s = q.side ?? (planOf(q)?.ways.length === 1 ? planOf(q)!.ways[0]!.side : 0); return s ? `side${s}` : '' }
  const all = useMemo(() => (kind === 'ground' ? spots ?? [] : []).filter((q) => q.map === map.id && (!q.layout || q.layout === base?.key) && (!match || match === base || (!!ready?.[spotKey(q)] && inside(match, q.at)))), [spots, map.id, kind, base, match, ready])
  const here = useMemo(() => all.filter((q) => {
    const p = ready?.[spotKey(q)]
    return (!team || (p ? p.ways.some((w) => w.side === team) : q.side === team)) && (!role || p?.roles.includes(role))
  }), [all, ready, team, role])
  const routes = kind === 'air' ? plans?.[map.id] ?? [] : []
  const flight = routes[plan] ?? routes[0]
  const tips = advice?.[`${kind}:${map.id}`]
  const chosen = picked === null ? undefined : here[picked]
  const chosenPlan = chosen && planOf(chosen)
  const onward = (q: Spot) => { const to = planOf(q)?.next?.key, i = to ? here.findIndex((o) => spotKey(o) === to) : -1; return i < 0 ? undefined : { title: here[i]!.title, go: () => setPicked(i) } }
  /** Frames the way there, the position and the places that shoot back. */
  const focus = useMemo(() => {
    if (!chosen) {
      if (!version || full) return null
      const [a, b] = [version.sw, version.ne]
      return { at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as [number, number], r: (Math.max(b[0] - a[0], b[1] - a[1]) / 2) * 1.04 }
    }
    const pts = [chosen.at, ...(chosenPlan ? [...chosenPlan.ways.flatMap((w) => w.line.flatMap((l) => l.pts)), ...chosenPlan.counter, ...chosenPlan.sights, ...(chosenPlan.next ? [chosenPlan.next.at] : []), ...(chosenPlan.flank?.line.flatMap((l) => l.pts) ?? []), reach(chosen, chosenPlan)] : [])] as [number, number][]
    const [lo, hi] = [0, 1].map((k) => [Math.min(...pts.map((q) => q[k]!)), Math.max(...pts.map((q) => q[k]!))]) as [[number, number], [number, number]]
    return { at: [(lo[0] + lo[1]) / 2, (hi[0] + hi[1]) / 2] as [number, number], r: Math.max((lo[1] - lo[0]) / 2, (hi[1] - hi[0]) / 2, 260) * 1.2 }
  }, [chosen, chosenPlan, version, full])
  useEffect(() => { if (picked !== null) list.current?.querySelector('[data-on]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [picked])
  useEffect(() => {
    if (!goal || !all.length) return
    const i = all.findIndex((q) => q.at.map(Math.round).join() === goal)
    if (i >= 0) { setTeam(0); setRole(''); setFull(false); setPicked(i) }
  }, [goal, all])
  /** Down to where the filters cover the map, so that the numbers of the squares stand below them. */
  const [bar, setBar] = useState(0)
  const filters = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    const ro = new ResizeObserver(() => setBar(getComputedStyle(el).position === 'absolute' ? el.offsetTop + el.offsetHeight : 0))
    ro.observe(el)
    return () => { ro.disconnect(); setBar(0) }
  }, [])
  const onStop = useCallback((s: number, n: number) => setPassed((was) => (was[s] === n ? was : { ...was, [s]: n })), [])
  const open = (next: string, k = kind) => { setPicked(null); setGame(0); setPlan(0); setTeam(0); setRole(''); setFull(false); onOpen(k, next) }

  return (
    <main className="maps ops">
      <section className="maps-side">
        <div className="segment" role="radiogroup" aria-label="Kind of map">
          {(Object.keys(TABS) as Kind[]).map((k) => <label key={k} className={kind === k ? 'on' : undefined}><input type="radio" name="kind" checked={kind === k} disabled={!lists[k].length} onChange={() => open((lists[k].find((x) => x.id === map.id) ?? lists[k][0]!).id, k)} />{TABS[k]}</label>)}
        </div>
        <h1 className={title.length > 16 ? 'name long' : 'name'}>{title}</h1>
        <p className="plate-kind">{version && !full ? `${across(version.ne[0] - version.sw[0])}${version.game ? `, called ${version.game} in the game` : ''}` : across(area.ne[0] - area.sw[0])}</p>
        {versions.length > 1 && (
          <div className="segment versions" role="radiogroup" aria-label="Version of the map">
            {versions.map((v) => <label key={v.key} className={v === base ? 'on' : undefined}><input type="radio" name="version" checked={v === base} onChange={() => open(`${map.id}~${v.key}`)} />{v.label}</label>)}
          </div>
        )}
        {matches.length > 1 && !full && (
          <div className="caps">
            <div className="segment" role="radiogroup" aria-label="Match type">
              {[3, 2, 1].filter((n) => matches.some((x) => x.zones.length === n)).map((n) => <label key={n} className={caps === n ? 'on' : undefined}><input type="radio" name="caps" checked={caps === n} onChange={() => { setPicked(null); setGame(matches.findIndex((x) => x.zones.length === n)) }} />{CAPS[n]}</label>)}
            </div>
            {ground && matches.filter((x) => x.zones.length === caps).length > 1 && (
              <div className="segment" role="radiogroup" aria-label="Where the cap is">
                {matches.map((x, i) => x.zones.length === caps && <label key={i} className={x === match ? 'on' : undefined}><input type="radio" name="where" checked={x === match} onChange={() => { setPicked(null); setGame(i) }} />{gridRef({ ...ground, grid: battleGrid(x) }, x.zones[0]!.at) ?? i}</label>)}
              </div>
            )}
          </div>
        )}
        <div className="hero-actions">
          <button type="button" className="primary" aria-haspopup="dialog" onClick={() => setChoosing(true)}>Choose a map</button>
          {kind === 'ground' && <button type="button" className="secondary" onClick={() => onAim(map.id, version?.key ?? undefined)}>Aim here</button>}
          {kind === 'ground' && level && <button type="button" className="secondary" aria-pressed={full} onClick={() => { setFull(!full); setPicked(null) }}>{full ? 'Battle area' : 'Whole map'}</button>}
        </div>
        {(kind !== 'ground' || full) && (
          <ul className="key">
            {([['airfields', 'Airfield', <rect key="a" x="-2.5" y="-8" width="5" height="16" rx="1" />], ['bases', kind === 'naval' ? 'Base' : 'Base to bomb', <path key="b" d="M-6 6V-6H6V6Z" />], ['spawns', 'Spawn', <path key="s" d="M0-7 6.5 5.5-6.5 5.5Z" />]] as const).filter(([k]) => marks[k]?.length).map(([k, label, shape]) => <li key={k}><svg viewBox="-8 -8 16 16" className="post-mark side1" aria-hidden="true">{shape}</svg>{label}</li>)}
            
          </ul>
        )}
        {routes.length > 1 && (
          <div className="guns" role="radiogroup" aria-label="Flight plan">
            {routes.map((x, i) => <label key={i} className={flight === x ? 'on' : undefined}><input type="radio" name="plan" checked={flight === x} onChange={() => setPlan(i)} />{ROLE[x.role]}{x.side === 'both' ? '' : `, team ${x.side}`}</label>)}
          </div>
        )}
        <ol className="spots" ref={list}>
          {match && match !== base && <li className="route said"><section><h3>{caps === 2 ? 'One cap each' : 'One cap'}</h3><p>{RULES[caps]}</p><p>The pale letters show where the points are with three caps, because the tips use those names.</p></section></li>}
          {tips && match === base && (
            <li className="route said">
              {tips.notes.map((x) => <section key={x.for}><h3>{x.for}</h3>{x.text.map((t) => <p key={t}>{t}</p>)}</section>)}
            </li>
          )}
          {here.map((s, i) => (
            <li key={`${s.at}${s.title}`} data-on={picked === i || undefined}>
              <button type="button" onClick={() => { setFull(false); setPicked(picked === i ? null : i) }} aria-expanded={picked === i}>
                <b className={tone(s) || undefined}>{i + 1}</b><span>{s.title}</span><small>{s.gem ? 'Hidden gem, ' : ''}{(planOf(s)?.roles ?? []).map((r) => ROLES[r]).join(', ') || SPOT[s.kind]}{squares && gridRef(squares, s.at as [number, number]) ? `, ${gridRef(squares, s.at as [number, number])}` : ''}</small>
              </button>
              {picked === i && ground && <SpotCard spot={s} plan={planOf(s)} map={squares ?? ground} passed={passed} next={onward(s)} />}
            </li>
          ))}
          {flight && (
            <li className="route">
              <h2>{HEIGHT[flight.height]}</h2>
              <p>{flight.why}</p>
              <ol className="steps">{flight.route.map((q, n) => <li key={n}>{q.do}{q.height ? <small>{n0(q.height)} m high</small> : null}</li>)}</ol>
              {flight.uptier && <p className="avoid"><strong>In an uptier:</strong> {flight.uptier}</p>}
            </li>
          )}
          {here.length === 0 && routes.length === 0 && (all.length > 0 || !tips) && <li className="fine">{kind === 'ground' ? all.length ? 'No position fits these filters' : 'No positions for this map yet' : kind === 'naval' ? 'No positions for ships yet' : 'No flight plan for this map yet'}</li>}
        </ol>
      </section>
      <Chart area={{ image: area.image, sw: area.sw, ne: area.ne, filter: kind === 'ground' && !full ? lift(map.id) : undefined }} focus={focus}>
        {(at, k) => (
          <>
            {version && (() => { const [x, y] = at([version.sw[0], version.ne[1]]), [a, b] = at([area.sw[0], area.ne[1]]), [c, d] = at([area.ne[0], area.sw[1]]), w = (version.ne[0] - version.sw[0]) * k, h = (version.ne[1] - version.sw[1]) * k; return <><path className="outside" fillRule="evenodd" d={`M${a} ${b}H${c}V${d}H${a}ZM${x} ${y}h${w}v${h}h${-w}Z`} /><rect className="battle" x={x} y={y} width={w} height={h} /></> })()}
            {squares && !full && <Squares grid={squares.grid} at={at} k={k} top={bar} />}
            {match !== base && !full && base?.zones.map((z) => { const [x, y] = at(z.at); return <text key={z.name} className="was-zone" x={x} y={y + 5} textAnchor="middle">{z.name}</text> })}
            {marks.zones?.map((z, i) => { const [x, y] = at(z.at); return <g key={`z${i}`} className={`zone${'side' in z && z.side ? ` side${z.side}` : ''}`} transform={`translate(${x} ${y})`}><circle r={Math.max(z.r * k, 9)} />{z.name && <text y="5" textAnchor="middle">{z.name}</text>}</g> })}
            {(kind !== 'ground' || full) && marks.airfields?.map((f, i) => { const [x, y] = at(f.at); return <g key={`a${i}`} className={`post-mark side${f.side}`} transform={`translate(${x} ${y})`}><title>{`Airfield, team ${f.side}`}</title><rect x="-3.5" y="-13" width="7" height="26" rx="1.5" transform={`rotate(${f.heading ?? 0})`} /></g> })}
            {(kind !== 'ground' || full) && marks.bases?.map((f, i) => { const [x, y] = at(f.at); return <g key={`b${i}`} className={`post-mark side${f.side}`} transform={`translate(${x} ${y})`}><title>{`Base, team ${f.side}`}</title><path d="M-6 6V-6H6V6Z" /></g> })}
            {marks.spawns?.map((f, i) => { const [x, y] = at(f.at); return <g key={`s${i}`} className={`post-mark side${f.side}`} transform={`translate(${x} ${y})`}><title>{`Spawn, team ${f.side}`}</title><path d="M0-8 7 6-7 6Z" /></g> })}
            {flight && <polyline className="flight" points={flight.route.map((q) => at(q.at).join(',')).join(' ')} />}
            {flight && spread(flight.route.map((q) => at(q.at)), 24).map(([x, y], i) => <g key={`f${i}`} className="pin stop" transform={`translate(${x} ${y})`}><title>{flight.route[i]!.do}</title><circle r="11" /><text y="4.5" textAnchor="middle">{i + 1}</text></g>)}
            {!full && chosen && chosenPlan && <SpotLines spot={chosen} plan={chosenPlan} at={at} k={k} cones={cones} side={team} take={take} onStop={onStop} />}
            {!full && clear(spread(here.map((s) => at(s.at))), (version?.zones ?? []).map((z) => at(z.at))).map(([px, py], i) => { const s = here[i]!, [x, y] = at(s.at); const on = picked === i; return (
              <g key={`p${i}`} className={picked !== null && !on ? 'dimmed' : undefined}>
                {Math.hypot(px - x, py - y) > 5 && <line className="pin-leg" x1={px} y1={py} x2={x} y2={y} />}
                <g className={`pin ${tone(s)}`} data-on={on || undefined} transform={`translate(${px} ${py})`} role="button" tabIndex={0} aria-label={s.title} onClick={() => setPicked(on ? null : i)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPicked(on ? null : i) } }}>
                  {planOf(s) && <path className="facing" d="M-6-10.5 0-18 6-10.5Z" transform={`rotate(${planOf(s)!.dir})`} />}
                  <circle r="12" /><text y="4.5" textAnchor="middle">{i + 1}</text>
                </g>
              </g>
            ) })}
          </>
        )}
      </Chart>
      {!full && all.length > 0 && (
        <div className="map-filters" ref={filters}>
          <div role="radiogroup" aria-label="Side">{([0, 1, 2] as const).map((t) => <label key={t} className={team === t ? 'on' : undefined}><input type="radio" name="team" checked={team === t} onChange={() => { setTeam(t); setPicked(null) }} />{t ? <><i className={`team${t}`} aria-hidden="true" />{TEAM[t]} spawn</> : 'Both sides'}</label>)}</div>
          <div role="radiogroup" aria-label="Role">{(['', ...(Object.keys(ROLES) as Role[])] as const).map((r) => <label key={r} className={role === r ? 'on' : undefined}><input type="radio" name="role" checked={role === r} onChange={() => { setRole(r); setPicked(null) }} />{r ? ROLES[r] : 'All roles'}</label>)}</div>
          <label className={cones ? 'on' : undefined}><input type="checkbox" checked={cones} onChange={() => setCones(!cones)} />Sightlines</label>
        </div>
      )}
      {chosenPlan && !full && (
        <ul className="map-legend"><li><button type="button" onClick={() => setTake((n) => n + 1)}><Play aria-hidden="true" />Show the way</button></li><li><i className="safe" />Your route</li><li><i className="open" />Enemies can see you</li>{chosenPlan.ways.some((w) => w.peek) && <li><i className="wait" />Stop for 5 s</li>}{cones && chosenPlan.sights.length > 0 && <li><i className="look" />Sightlines</li>}<li><i className="foe" />{chosenPlan.flank ? 'Their way round you' : 'Can hit you'}</li></ul>
      )}
      <Sheet open={choosing} wide title={`${TABS[kind]} maps`} onClose={() => setChoosing(false)}>
        <MapGrid list={kind === 'ground' && layouts ? data.maps.flatMap((x) => { const v = layouts[x.id] ?? []; return v.length > 1 ? v.map((o) => ({ id: `${x.id}~${o.key}`, name: o.name!, thumb: o.thumb!, sw: o.sw, ne: o.ne })) : [{ ...x, sw: v[0]?.sw ?? x.sw, ne: v[0]?.ne ?? x.ne }] }) : lists[kind]} current={version?.key ? `${map.id}~${version.key}` : map.id} onPick={(x) => { setChoosing(false); open(x) }} />
      </Sheet>
    </main>
  )
}

/** The game's own squares: letters go down, numbers go across. The labels stay in view when you zoom in. */
function Squares({ grid: { zero, step, size }, at, k, top }: { grid: BattleMap['grid']; at: (p: readonly number[]) => [number, number]; k: number; top: number }) {
  const [x, y] = at(zero), s = step[0] * k, w = size[0] * k, h = size[1] * k
  const lines = (n: number) => Array.from({ length: Math.ceil(n / s - 0.02) - 1 }, (_, i) => (i + 1) * s)
  // The strip left over at the far edge gets a label only when there is room for one.
  const names = (n: number) => Array.from({ length: Math.ceil(n / s - 0.02) }, (_, i) => [i, (i * s + Math.min((i + 1) * s, n)) / 2, Math.min(s, n - i * s)] as const).filter(([, , room]) => room > 16)
  return (
    <g aria-hidden="true">
      <g className="grid">
        {lines(w).map((d) => <line key={`c${d}`} x1={x + d} x2={x + d} y1={y} y2={y + h} />)}
        {lines(h).map((d) => <line key={`r${d}`} y1={y + d} y2={y + d} x1={x} x2={x + w} />)}
      </g>
      <g className="grid-label">
        {names(w).map(([i, d]) => <text key={`n${i}`} x={x + d} y={Math.max(y, top) + 16} textAnchor="middle">{i + 1}</text>)}
        {names(h).map(([i, d]) => <text key={`l${i}`} x={Math.max(x, 0) + 7} y={y + d + 5}>{letter(i)}</text>)}
      </g>
    </g>
  )
}

/** Big and small versions stand next to each other in the list. */
const bare = (name: string) => name.replace(/^(Big|Small) /, '').replace(/ \d$/, '')

function MapGrid({ list, current, onPick }: { list: { id: string; name: string; thumb: string; sw: readonly number[]; ne: readonly number[] }[]; current: string; onPick: (id: string) => void }) {
  const [q, setQ] = useState('')
  return (
    <>
      <div className="filters"><label className="search"><input type="text" placeholder="Search" aria-label="Search maps" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" spellCheck={false} /></label></div>
      <div className="map-grid">
        {list.filter((x) => plain(`${x.name} ${x.id.slice(4)}`).includes(plain(q))).sort((a, b) => bare(a.name).localeCompare(bare(b.name)) || a.name.localeCompare(b.name)).map((x) => (
          <button type="button" key={x.id} className={x.id === current ? 'map-card current' : 'map-card'} onClick={() => onPick(x.id)}>
            <img src={x.thumb} alt="" width="256" height="256" loading="lazy" decoding="async" style={{ filter: lift(x.id.split('~')[0]!) }} /><span>{x.name}</span><small>{across(x.ne[0]! - x.sw[0]!)}</small>
          </button>
        ))}
      </div>
    </>
  )
}
