import { useMemo, useState } from 'react'
import { type Entry, NATIONS } from './Garage'
import { meets, SPREAD, type Tier, TIERS } from './matchmaking'

const FIRST = 12

/** Who this vehicle meets when the match is above, at or below its rating. */
export function Meets({ me, all, onPick, verdict, action }: { me: Entry; all: Entry[]; onPick: (e: Entry) => void; verdict?: (e: Entry) => string | undefined; action: string }) {
  const [tier, setTier] = useState<Tier>(() => (meets(me.br, all, 'up').length ? 'up' : 'same'))
  const [nation, setNation] = useState('')
  const [more, setMore] = useState(false)
  const list = useMemo(() => meets(me.br, all, tier).filter((e) => e.id !== me.id), [me, all, tier])
  const shown = list.filter((e) => !nation || e.nation === nation)
  const range = tier === 'up' ? `${(me.br + 0.3).toFixed(1)} to ${(me.br + SPREAD).toFixed(1)}` : tier === 'down' ? `${Math.max(me.br - SPREAD, 1).toFixed(1)} to ${(me.br - 0.3).toFixed(1)}` : me.br.toFixed(1)
  return (
    <div className="meets">
      <div className="meets-bar">
        <div className="segment" role="radiogroup" aria-label="Match level">
          {(Object.keys(TIERS) as Tier[]).map((t) => (
            <label key={t} className={tier === t ? 'on' : undefined}><input type="radio" name="tier" checked={tier === t} onChange={() => { setTier(t); setMore(false) }} />{TIERS[t]}</label>
          ))}
        </div>
        <select aria-label="Nation" value={nation} onChange={(e) => setNation(e.target.value)}>
          <option value="">Every nation</option>
          {Object.entries(NATIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <p>{shown.length === 0 ? tier === 'up' && !nation ? 'Nothing is rated higher than this one' : 'Nothing here at this level' : `${shown.length} ${shown.length === 1 ? 'vehicle' : 'vehicles'} rated ${range}`}</p>
      </div>
      <ul className="lineup" key={`${tier}${nation}`}>
        {(more ? shown : shown.slice(0, FIRST)).map((e) => (
          <li key={e.id}><button type="button" className="bay" onClick={() => onPick(e)} aria-label={`${action} ${e.name}`}>
            <img src={e.img} alt="" loading="lazy" decoding="async" width="196" height="98" onError={(x) => { x.currentTarget.style.visibility = 'hidden' }} />
            <small>{e.br.toFixed(1)}, {NATIONS[e.nation]}</small><span>{e.name}</span>{verdict && <em>{verdict(e)}</em>}
          </button></li>
        ))}
      </ul>
      {shown.length > FIRST && <button type="button" className="secondary" onClick={() => setMore(!more)}>{more ? 'Show fewer' : `Show all ${shown.length}`}</button>}
    </div>
  )
}
