import { ArrowLeftRight } from 'lucide-react'
import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { className } from '../content/classes'
import type { GameData } from '../data/load'
import { useJson } from '../data/more'
import type { Vehicle } from '../types'
import type { Armour, DuelPlan, Spot, SpotPlan, TankStats } from '../types2'
import { NATIONS } from './Garage'
import { lift, m, n0 } from './geo'
import { spotKey } from './Spot'
import { Roll, Stage } from './Stage'
import { Weakspots } from './Weakspots'

const Battle = lazy(() => import('./Battle').then((x) => ({ default: x.Battle })))
type Engine = typeof import('../duel/engine') & typeof import('../duel/compare')
const TONE = ['no', 'maybe', 'pen'] as const
const SAY = { mine: ['Your round stops at its front', 'Your round may go through its front', 'Your round goes through its front'], theirs: ['Its round stops at your front', 'Its round may go through your front', 'Its round goes through your front'] }

const pct = (n: number, of: number) => Math.round((n / of) * 100)
/** Under ten points apart is no more than luck. */
const call = (o: { me: number; foe: number; runs: number }, me: string, foe: string) => {
  const lead = pct(o.me, o.runs) - pct(o.foe, o.runs)
  return Math.abs(lead) < 10 ? 'This one could go either way' : `${lead > 0 ? me : me === foe ? `The enemy ${foe}` : foe} ${Math.abs(lead) >= 40 ? 'should' : 'might'} win`
}

interface Props { data: GameData; me: Vehicle; foe: Vehicle; onPick: (who: 'me' | 'foe') => void; onSwap: () => void; onAim: () => void }

export function Duel({ data, me, foe, onPick, onSwap, onAim }: Props) {
  const stats = useJson<Record<string, TankStats>>('/data/tank-stats.json')
  const armour = useJson<Record<string, Armour>>('/data/armour.json')
  const spots = useJson<Spot[]>('/data/spots.json')
  const routes = useJson<Record<string, SpotPlan>>('/data/routes.json')
  const [chosen, setRange] = useState<number | null>(null)
  const [engine, setEngine] = useState<Engine | null>(null)
  useEffect(() => { Promise.all([import('../duel/engine'), import('../duel/compare')]).then(([a, b]) => setEngine({ ...a, ...b }), () => {}) }, [])
  useEffect(() => setRange(null), [me, foe])
  const files = useMemo(() => (stats && armour ? { weapons: data.weapons, stats, armour } : null), [data, stats, armour])
  const bands = useMemo(() => (engine && files ? engine.sweep(me, foe, files) : null), [engine, files, me, foe])
  // Without a choice, show the fight near the distance that favours you.
  const start = useMemo(() => { const b = engine && bands && engine.window(bands); return b && b.mine > 0 && !b.all ? Math.min(Math.max(b.from, 500), b.to) : 500 }, [engine, bands])
  const range = chosen ?? start
  const at = useDeferredValue(range)
  const plan = useMemo(() => (engine && files ? engine.duel(me, foe, at, files) : null), [engine, files, me, foe, at])
  const best = useMemo(() => (engine && bands && plan ? engine.verdict(bands, plan.approach) : null), [engine, bands, plan])
  const [odds, setOdds] = useState<{ me: number; foe: number; none: number; runs: number } | null>(null)
  const shellOf = (v: Vehicle, side: DuelPlan['mine']) => data.weapons[v.guns[side.gun]?.weapon ?? '']?.shells.find((s) => s.id === side.shell)
  const where = useMemo(() => {
    if (!engine || !plan || !best || !spots || !routes) return []
    return engine.places(plan.approach, best, -(me.guns[0]?.pitch[0] ?? 0), spots, routes, spotKey)
  }, [engine, plan, best, spots, routes, me])

  const side = (who: 'me' | 'foe', v: Vehicle) => (
    <div className={`fighter ${who}`}>
      <Stage id={v.id} name={v.name} art={data.art.tanks[v.id]} />
      <Roll as="h2" className={v.name.length > 16 ? 'name long' : 'name'}>{v.name}</Roll>
      <p className="plate-kind">{className(v)}, {NATIONS[v.nation]}, {v.br.rb.toFixed(1)}</p>
      <button type="button" className="secondary" aria-haspopup="dialog" onClick={() => onPick(who)}>{who === 'me' ? 'Change yours' : 'Change enemy'}</button>
    </div>
  )
  const mine = plan && shellOf(me, plan.mine), theirs = plan && shellOf(foe, plan.theirs)
  return (
    <main className="showroom duel">
      <h1 className="sr">Duel: {me.name} against {foe.name}</h1>
      <section className="ring">
        {side('me', me)}
        <button type="button" className="icon swap" aria-label="Swap sides" onClick={onSwap}><ArrowLeftRight /></button>
        {side('foe', foe)}
      </section>
      {plan && engine && files && bands && best ? (
        <div className="chapters">
          <section className="chapter wide plan">
            <div>
              <h2 className="call" aria-live="polite">{odds ? call(odds, me.name, foe.name) : 'Who might win'}</h2>
              <button type="button" className="secondary" onClick={onAim}>Aim with {me.name}</button>
            </div>
            <div className="chances" aria-busy={!odds}>
              <p><span>{me.name}</span><b>{odds ? `${pct(odds.me, odds.runs)}%` : '\u2013'}</b></p>
              <p><span>{foe.name === me.name ? `${foe.name} (enemy)` : foe.name}</span><b>{odds ? `${pct(odds.foe, odds.runs)}%` : '\u2013'}</b></p>
              <i style={{ '--me': odds ? odds.me / odds.runs : 0, '--foe': odds ? odds.foe / odds.runs : 0 } as React.CSSProperties} aria-hidden="true" />
              <small>{odds ? `Wins in ${odds.runs} simulated fights${odds.none ? `, ${pct(odds.none, odds.runs)}% with no winner` : ''}` : 'Running the fights'}</small>
            </div>
          </section>

          <section className="chapter wide">
            <h2>What gets through the front</h2>
            <div className="reach-bars">
              <span>{me.name}</span><div>{bands.map((b) => <i key={b.range} data-tone={TONE[b.mine]} data-in title={`${m(b.range)}: ${SAY.mine[b.mine]}`} />)}</div>
              <span>{foe.name}</span><div>{bands.map((b) => <i key={b.range} data-tone={TONE[b.theirs]} data-in title={`${m(b.range)}: ${SAY.theirs[b.theirs]}`} />)}</div>
              <label htmlFor="duel-range">Distance</label><input id="duel-range" type="range" min="100" max="2000" step="100" value={range} aria-valuetext={m(range)} onChange={(e) => setRange(Number(e.target.value))} style={{ '--at': `${((range - 100) / 1900) * 100}%` } as React.CSSProperties} /><output>{m(range)}</output>
            </div>
            <ul className="reach-key"><li data-tone="pen"><i />Through the front</li><li data-tone="maybe"><i />May go through</li><li data-tone="no"><i />Stopped</li></ul>
          </section>

          <section className="chapter wide">
            <h2>Armour at {m(at)}</h2>
            <div className="versus">
              {mine && <div><p><b>{foe.name}</b> hit by your {mine.name}</p><Weakspots key={foe.id} bare target={foe} shell={mine} range={at} data={files} /></div>}
              {theirs && <div><p><b>{me.name}</b> hit by its {theirs.name}</p><Weakspots key={me.id} bare target={me} shell={theirs} range={at} data={files} /></div>}
            </div>
          </section>

          <Suspense fallback={<div className="chapter wide" style={{ minHeight: 640 }} />}><Battle me={me} foe={foe} data={files} onOdds={setOdds} /></Suspense>

          <section className="chapter">
            <h2>Head to head</h2>
            <table className="plates edges"><thead><tr><td /><th scope="col">{me.name}</th><th scope="col">{foe.name}</th></tr></thead><tbody>
              {engine.edges(me, foe, files.stats).map((e) => <tr key={e.label}><th scope="row">{e.label}</th><td data-better={e.better === 'me' || undefined}>{e.me}</td><td data-better={e.better === 'foe' || undefined}>{e.foe}</td></tr>)}
            </tbody></table>
          </section>
          {where.length > 0 && (
            <section className="chapter">
              <h2>Positions for this fight</h2>
              <ul className="places">{where.map(({ spot, plan: p }) => { const map = data.maps.find((x) => x.id === spot.map); return map && (
                <li key={spotKey(spot)}><a href={`#/maps/ground/${spot.map}${spot.layout ? `~${spot.layout}` : ''}@${Math.round(spot.at[0])},${Math.round(spot.at[1])}`}>
                  <img src={map.thumb} alt="" width="56" height="56" loading="lazy" style={{ filter: lift(map.id) }} /><span>{spot.title}</span><small>{map.name}, shots at {n0(p.range)} m</small>
                </a></li>
              ) })}</ul>
            </section>
          )}
          {plan.caveats.length > 0 && <p className="chapter wide fine">{plan.caveats.join(' ')}</p>}
        </div>
      ) : <p className="soon">{stats === null || armour === null ? 'The armour data didn’t load. Reload the page to try again.' : 'Working it out'}</p>}
    </main>
  )
}
