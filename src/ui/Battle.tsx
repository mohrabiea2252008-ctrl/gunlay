import { Pause, Play, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { topOf } from '../ascii/tops'
import { simulate } from '../sim/engine'
import { SCENARIOS } from '../sim/scenarios'
import type { How, Odds, ScenarioId, Side, SimInput, Win } from '../sim/types'
import type { Answer, Ask } from '../sim/worker'
import type { Vehicle } from '../types'
import { Field, type Reel } from './Field'

interface Props { me: Vehicle; foe: Vehicle; data: SimInput['data']; /** All situations together, once every fight is counted. */ onOdds: (o: Pick<Odds, 'me' | 'foe' | 'none' | 'runs'> | null) => void }
const RUNS = 100
/** Fights looked through for a rare win, in parts, and how many of them make a good choice. */
const DEEP = 1500, PART = 50, ENOUGH = 6
const WAYS: Record<How, string> = { side: 'Side shot', turret: 'Turret shot', front: 'Through the front', rear: 'From behind', fire: 'Burned out' }
const dice = () => Math.floor(Math.random() * 2 ** 32)
interface Pool { runs: number; wins: Win[]; dug: boolean }
const ids = Object.keys(SCENARIOS) as ScenarioId[]
const share = (o: Odds) => Math.round((o.me / o.runs) * 100)

/** Two real vehicles fight it out in seven situations. The rules decide, so another fight can end another way. */
export function Battle({ me, foe, data, onOdds }: Props) {
  const [picked, setPicked] = useState<ScenarioId | null>(null)
  const [seed, setSeed] = useState(dice)
  const [on, setOn] = useState(false)
  const [now, setNow] = useState(0)
  const [chance, setChance] = useState<Partial<Record<ScenarioId, Odds>>>({})
  const [want, setWant] = useState<Side | null>(null)
  const [how, setHow] = useState<How | null>(null)
  const [pool, setPool] = useState<Partial<Record<ScenarioId, Pool>>>({})
  const worker = useRef<Worker | null>(null)
  const asked = useRef(new Set<ScenarioId>())
  const reel = useRef<Reel | null>(null)
  const log = useRef<HTMLOListElement>(null)
  const scenario = picked ?? 'corner'

  // Only what these two need, so that little has to travel to the worker.
  const small = useMemo<SimInput['data']>(() => {
    const own = <T,>(all: Record<string, T>, keys: string[]) => Object.fromEntries(keys.filter((k) => all[k]).map((k) => [k, all[k]!]))
    return { weapons: own(data.weapons, [...me.guns, ...foe.guns].map((g) => g.weapon)), stats: own(data.stats, [me.id, foe.id]), armour: own(data.armour, [me.id, foe.id]) }
  }, [me, foe, data])
  const run = useMemo(() => simulate({ me, foe, scenario, seed, data: small }), [me, foe, scenario, seed, small])
  const names = useMemo(() => ({ me: me.name, foe: foe.name === me.name ? `${foe.name} (enemy)` : foe.name }), [me, foe])
  const tops = useMemo(() => ({ me: topOf(me, data.stats[me.id], data.weapons), foe: topOf(foe, data.stats[foe.id], data.weapons) }), [me, foe, data])

  useEffect(() => {
    setChance({}); setPool({}); setWant(null); setHow(null); asked.current.clear()
    const w = worker.current = new Worker(new URL('../sim/worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = ({ data: { scenario: id, odds, wins, extra, last } }: MessageEvent<Answer>) => {
      if (!extra) setChance((c) => ({ ...c, [id]: odds }))
      setPool((c) => ({ ...c, [id]: { runs: (c[id]?.runs ?? 0) + odds.runs, wins: [...(c[id]?.wins ?? []), ...wins], dug: extra && last } }))
    }
    w.postMessage({ input: { me, foe, data: small }, scenarios: ids, runs: RUNS } satisfies Ask)
    return () => w.terminate()
  }, [me, foe, small])

  // Every fight here that ended the chosen way. They are found, not staged: the seed plays the same fight again.
  const here = pool[scenario]
  const own = useMemo(() => here?.wins.filter((q) => q.side === want) ?? [], [here, want])
  const fits = useMemo(() => own.filter((q) => !how || q.how === how), [own, how])
  const ways = useMemo(() => (Object.keys(WAYS) as How[]).map((id) => ({ id, n: own.filter((q) => q.how === id).length })).filter((q) => q.n || q.id === how).sort((a, b) => b.n - a.n), [own, how])
  const elsewhere = want && !fits.length ? ids.find((id) => id !== scenario && pool[id]?.wins.some((q) => q.side === want && (!how || q.how === how))) : undefined
  const again = useCallback(() => {
    if (!want) return setSeed(dice())
    setSeed((old) => { const rest = fits.filter((q) => q.seed !== old); return rest.length ? rest[Math.floor(Math.random() * rest.length)]!.seed : old })
  }, [want, fits])
  const wrong = !!want && fits.length > 0 && !fits.some((q) => q.seed === seed)
  useEffect(() => { if (wrong) again() }, [wrong, again])
  // Too few to choose from: fight on in the background, from another place in the series each time.
  useEffect(() => {
    if (!want || !here || fits.length >= ENOUGH || asked.current.has(scenario)) return
    asked.current.add(scenario)
    worker.current?.postMessage({ input: { me, foe, data: small }, scenarios: [scenario], runs: DEEP, slice: PART, first: RUNS + Math.floor(Math.random() * 1e6) } satisfies Ask)
  }, [want, here, fits.length, scenario, me, foe, small])

  const done = ids.filter((id) => chance[id]).length === ids.length
  useEffect(() => {
    const all = ids.map((id) => chance[id]), sum = (k: 'me' | 'foe' | 'none' | 'runs') => all.reduce((n, o) => n + (o?.[k] ?? 0), 0)
    onOdds(all.every(Boolean) ? { me: sum('me'), foe: sum('foe'), none: sum('none'), runs: sum('runs') } : null)
  }, [chance, onOdds])
  const best = done ? [...ids].sort((a, b) => share(chance[b]!) - share(chance[a]!))[0]! : null
  const worst = done ? [...ids].sort((a, b) => share(chance[a]!) - share(chance[b]!))[0]! : null
  const events = run.events.filter((e) => e.kind !== 'decide')
  const last = events.findLastIndex((e) => e.t <= now + 0.05)
  useEffect(() => {
    const el = log.current, li = el?.children[Math.max(last, 0)] as HTMLElement | undefined
    if (el && li) el.scrollTo({ top: li.offsetTop - el.clientHeight / 2 + li.clientHeight / 2, behavior: last > 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' })
  }, [last])
  return (
    <section className="chapter wide fight" aria-label="Simulated fight">
      <h2>{best && worst && share(chance[best]!) - share(chance[worst]!) >= 10 ? `Best ground: ${SCENARIOS[best].title.toLowerCase()}. Worst: ${SCENARIOS[worst].title.toLowerCase()}.` : 'Where you win'}</h2>
      <div className="fight-in">
        <div className="grounds" role="radiogroup" aria-label="Situation">
          {ids.map((id) => { const o = chance[id]; return (
            <label key={id} className={id === scenario ? 'on' : undefined} title={SCENARIOS[id].line}><input type="radio" name="situation" checked={id === scenario} onChange={() => setPicked(id)} />
              <span>{SCENARIOS[id].title}</span><b>{o ? `${share(o)}%` : '\u2013'}</b>
              <i style={{ '--me': o ? o.me / o.runs : 0, '--foe': o ? o.foe / o.runs : 0 } as React.CSSProperties} aria-hidden="true" />
            </label>
          ) })}
          <p>Share of {RUNS} simulated fights won by the {me.name}</p>
        </div>
        <figure>
          <div className="ending">
            <div className="segment" role="radiogroup" aria-label="Who wins">
              {([null, 'me', 'foe'] as const).map((q) => <label key={q ?? 'any'} className={want === q ? 'on' : undefined}><input type="radio" name="winner" checked={want === q} onChange={() => { setWant(q); setHow(null) }} />{q ? `${names[q]} wins` : 'Any result'}</label>)}
            </div>
            {want && ways.length > 0 && <div className="segment" role="radiogroup" aria-label="How it wins">
              {[null, ...ways.map((q) => q.id)].map((q) => <label key={q ?? 'any'} className={how === q ? 'on' : undefined}><input type="radio" name="way" checked={how === q} onChange={() => setHow(q)} />{q ? WAYS[q] : 'Any way'}</label>)}
            </div>}
            {want && <p aria-live="polite">{fits.length ? `${fits.length.toLocaleString('en')} of ${here!.runs.toLocaleString('en')} fights here end like this.` : here?.dug || !here ? here ? `Not once in ${here.runs.toLocaleString('en')} fights here.` : 'Counting fights' : 'Looking for one'}
              {elsewhere && here?.dug && <button type="button" onClick={() => setPicked(elsewhere)}>Try {SCENARIOS[elsewhere].title.toLowerCase()}</button>}</p>}
          </div>
          <Field run={run} scenario={SCENARIOS[scenario]} names={names} tops={tops} reel={reel} onTime={setNow} onPlaying={setOn} label={`${me.name} against ${foe.name}, seen from above. ${run.why}`} />
          <figcaption>
            <button type="button" className="icon" aria-label={on ? 'Pause the fight' : 'Play the fight'} onClick={() => (on ? reel.current?.pause() : reel.current?.play())}>{on ? <Pause /> : <Play />}</button>
            <input type="range" min="0" max={run.seconds} step="0.1" value={now} aria-label="Moment in the fight" aria-valuetext={`${now.toFixed(1)} seconds`} onChange={(e) => reel.current?.seek(Number(e.target.value))} style={{ '--at': `${(now / run.seconds) * 100}%` } as React.CSSProperties} />
            <output>{now.toFixed(1)} s</output>
            <button type="button" className="secondary" disabled={!!want && fits.length < 2} onClick={again}><RotateCcw aria-hidden="true" />Fight again</button>
          </figcaption>
          <ol className="log" ref={log} tabIndex={0} aria-label="Events in the fight">
            {events.map((e, i) => <li key={i} data-past={i <= last || undefined} data-now={i === last || undefined}><button type="button" onClick={() => reel.current?.seek(e.t)}><time>{e.t.toFixed(1)} s</time>{e.text}</button></li>)}
          </ol>
        </figure>
      </div>
    </section>
  )
}
