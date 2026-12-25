import { Check, Plus, TriangleAlert, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { GameData } from '../data/load'
import { useJson } from '../data/more'
import { candidates, effective, type Member, named, outOfDepth, rated, type Reach, roles, SLOTS, threats } from '../engine/lineup'
import { CLASSES, className, classOf } from '../content/classes'
import type { Aircraft, Armour, TankStats } from '../types2'
import { AIR_CLASSES } from './Air'
import { type Entry, Garage, NATIONS } from './Garage'
import { paintOf } from './paint'
import { Sheet } from './Picker'

const THEIRS: Record<Reach, string> = { front: 'Goes through your front', maybe: 'May go through your front', side: 'Only through your side', none: 'Can’t go through' }
const OURS: Record<Reach, string> = { front: 'Through its front', maybe: 'Front, on the right spot', side: 'Only through its side', none: 'Not with these guns' }
const HARD: Record<Reach, string> = { front: 'pen', maybe: 'maybe', side: 'no', none: 'no' }
const HURTS: Record<Reach, string> = { front: 'no', maybe: 'maybe', side: 'pen', none: 'pen' }
const FIRST = 12

interface Props { data: GameData; nation: string; ids: string[]; onChange: (nation: string, ids: string[]) => void; onDuel: (mine: string, foe: string) => void }

export function Lineup({ data, nation, ids, onChange, onDuel }: Props) {
  const planes = useJson<Aircraft[]>('/data/aircraft.json')
  const stats = useJson<Record<string, TankStats>>('/data/tank-stats.json')
  const armour = useJson<Record<string, Armour>>('/data/armour.json')
  const [pick, setPick] = useState<'tank' | 'air' | null>(null)
  const [more, setMore] = useState(false)
  const all = useMemo<Member[]>(() => ids.flatMap((id): Member[] => {
    const tank = data.vehicles.find((v) => v.id === id)
    if (tank) return [{ tank }]
    const plane = planes?.find((p) => p.id === id)
    return plane ? [{ plane }] : []
  }), [ids, data.vehicles, planes])
  const top = effective(all)
  const parts = roles(all)
  const deep = outOfDepth(all)
  const list = useMemo(() => (stats && armour ? threats(all, data.vehicles, { weapons: data.weapons, stats, armour }) : null), [all, data, stats, armour])
  const img = (m: Member) => (m.tank ? data.art.tanks[m.tank.id]?.file : data.art.air[m.plane!.id]?.file)
  const idOf = (m: Member) => (m.tank ?? m.plane!).id
  const add = (id: string) => { if (!ids.includes(id) && ids.length < SLOTS) onChange(nation, [...ids, id]) }

  const entries = useMemo<Entry[]>(() => (pick === 'air'
    ? (planes ?? []).filter((v) => v.nation === nation).map((v) => ({ id: v.id, name: v.name, nation: v.nation, br: v.br.rb, cls: v.cls, img: data.art.air[v.id]?.file ?? '' }))
    : data.vehicles.filter((v) => v.nation === nation).map((v) => ({ id: v.id, name: v.name, nation: v.nation, br: v.br.rb, cls: classOf(v), img: data.art.tanks[v.id]?.file ?? '' }))), [pick, planes, nation, data])

  return (
    <main className="showroom crew">
      <header className="crew-head">
        <h1 className="name long">Lineup Checker</h1>
      </header>
      <div className="nations" role="radiogroup" aria-label="Nation">
        {Object.keys(NATIONS).map((n) => (
          <label key={n} className={n === nation ? 'on' : undefined}><input type="radio" name="crew-nation" checked={n === nation} onChange={() => onChange(n, [])} /><i style={{ background: paintOf(n) }} />{NATIONS[n]}</label>
        ))}
      </div>
      <ol className="slots">
        {all.map((m) => (
          <li key={idOf(m)}>
            {img(m) && <img src={img(m)} alt="" width="256" height="128" />}
            <strong>{named(m)}</strong><small>{m.tank ? className(m.tank) : AIR_CLASSES[m.plane!.cls]}</small><b>{rated(m).toFixed(1)}</b>
            <button type="button" className="icon" aria-label={`Remove ${named(m)}`} onClick={() => onChange(nation, ids.filter((x) => x !== idOf(m)))}><X /></button>
          </li>
        ))}
        {Array.from({ length: SLOTS - all.length }, (_, i) => (
          <li key={`empty${i}`} className="empty-slot">{i === 0 ? <>
            <button type="button" className="secondary" aria-haspopup="dialog" onClick={() => setPick('tank')}><Plus aria-hidden="true" />Ground</button>
            <button type="button" className="secondary" aria-haspopup="dialog" onClick={() => setPick('air')}><Plus aria-hidden="true" />Aircraft</button></> : null}
          </li>
        ))}
      </ol>
      {top !== null && (
        <section className="crew-sum ops" aria-live="polite">
          <div className="crew-br"><p>Your rating</p><strong>{top.toFixed(1)}</strong><p>{all.length > 1 ? `Set by the ${named(all.find((m) => rated(m) === top)!)}` : 'Realistic battles'}</p></div>
          <div className="crew-br"><p>Full uptier</p><strong>{(top + 1).toFixed(1)}</strong><p>The highest you can meet</p></div>
          <ul className="crew-roles">
            {parts.map((r) => (
              <li key={r.key} data-tone={r.state === 'ok' ? 'pen' : r.state === 'low' ? 'maybe' : 'no'}>
                {r.state === 'ok' ? <Check aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
                <span>{r.name}</span>
                <small>{r.state === 'ok' ? named(r.who!) : r.state === 'low' ? `${named(r.who!)} is ${(top - rated(r.who!)).toFixed(1)} below your rating` : r.why}</small>
                {r.state !== 'ok' && all.length < SLOTS && <div>{candidates(r.key, nation, top, all, data.vehicles, planes ?? []).map((c) => <button key={idOf(c)} type="button" className="secondary" onClick={() => add(idOf(c))}><Plus aria-hidden="true" />{named(c)} <i>{rated(c).toFixed(1)}</i></button>)}</div>}
              </li>
            ))}
          </ul>
          {deep.length > 0 && <p className="crew-note">{deep.map(named).join(', ')} {deep.length > 1 ? 'sit' : 'sits'} a full point or more below {top.toFixed(1)}. Swap up, or build a lower lineup around {deep.length > 1 ? 'them' : 'it'}.</p>}
        </section>
      )}
      {top === null ? <p className="fine">Add a vehicle to start.</p> : (
        <div className="chapters"><section className="chapter wide"><h2>What you face in a full uptier</h2><div>
          {!list ? <p className="fine">Working it out</p> : list.length === 0 ? <p className="fine">{all.some((m) => m.tank && m.tank.cls !== 'spaa') ? 'No tank is rated above this lineup. You’re at the top.' : 'Add a tank to compare guns and armour.'}</p> : <>
            <p>{list.length} tanks rated {(top + 0.3).toFixed(1)} to {(top + 1).toFixed(1)}, the hardest for you first. At 500 m, each side with its best round.</p>
            <div className="table"><table className="threats">
              <thead><tr><th scope="col">Enemy</th><th scope="col">Rating</th><th scope="col">Its shot</th><th scope="col">Your shot</th><th scope="col"><span className="sr">Duel</span></th></tr></thead>
              <tbody>{(more ? list : list.slice(0, FIRST)).map((t) => (
                <tr key={t.foe.id}><th scope="row"><img src={data.art.tanks[t.foe.id]?.file} alt="" width="80" height="40" loading="lazy" /><span>{t.foe.name}<small>{NATIONS[t.foe.nation]}</small></span></th><td>{t.foe.br.rb.toFixed(1)}</td>
                  <td data-tone={HURTS[t.theirs]}><i />{THEIRS[t.theirs]}</td><td data-tone={HARD[t.ours]}><i />{OURS[t.ours]}{t.ours !== 'none' && all.length > 1 && <small>{t.with.name}</small>}</td>
                  <td><button type="button" className="quiet" onClick={() => onDuel(t.with.id, t.foe.id)} aria-label={`Duel against ${t.foe.name}`}>Duel</button></td></tr>
              ))}</tbody>
            </table></div>
            {list.length > FIRST && <button type="button" className="secondary" onClick={() => setMore(!more)}>{more ? 'Show fewer' : `Show all ${list.length}`}</button>}
          </>}
        </div></section></div>
      )}
      <Sheet open={pick !== null} title={pick === 'air' ? 'Add an aircraft' : 'Add a ground vehicle'} wide onClose={() => setPick(null)}>
        <Garage key={pick} entries={entries} current={all[0] ? idOf(all[0]) : ''} classes={pick === 'air' ? AIR_CLASSES as Record<string, string> : CLASSES} onPick={(e) => { setPick(null); add(e.id) }} />
      </Sheet>
    </main>
  )
}
