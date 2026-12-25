import { penAt } from '../engine'
import type { Shell } from '../types'
import { m, n0 } from './geo'

export const KINDS: Record<Shell['kind'], string> = {
  APFSDS: 'APFSDS', APDS: 'APDS', APCR: 'APCR', AP: 'AP', APHE: 'APHE', HEAT: 'HEAT', HEATFS: 'HEAT-FS', HESH: 'HESH', HE: 'HE',
  SHRAPNEL: 'Shrapnel', SMOKE: 'Smoke', ATGM: 'Guided missile', ROCKET: 'Rocket', BELT: 'Belt', OTHER: 'Other',
}

/** Anti-aircraft missiles share a kind with odd rounds in the files, so they are told apart by their own type. */
export const shellPicture = (s: Shell, art: Record<string, string>) => (s.rawType === 'sam_tank' ? art.SAM : undefined) ?? art[s.kind] ?? art.AP

interface Props { shells: Shell[]; chosen: Shell; art: Record<string, string>; range: number | null; best?: Record<string, string>; onPick: (s: Shell) => void }

/** The ammunition rack. Rounds stand side by side, the loaded one is pulled up. */
export function Rack({ shells, chosen, art, range, best = {}, onPick }: Props) {
  const penLabel = (s: Shell) => { const p = penAt(s, range ?? 0); return p === undefined ? '' : `${n0(p)} mm` }
  return (
    <div className="rack-block">
      <div className="rack" role="radiogroup" aria-label="Shell">
        {shells.map((s) => (
          <label key={s.id} className={s === chosen ? 'round on' : 'round'} title={s.name}>
            <input type="radio" name="shell" checked={s === chosen} onChange={() => onPick(s)} aria-label={`${s.name}, ${KINDS[s.kind]}`} />
            <img src={shellPicture(s, art)} alt="" height="72" draggable={false} />
            <span>{KINDS[s.kind]}</span><small>{penLabel(s)}</small>
            {best[s.id] && <i aria-hidden="true" />}
          </label>
        ))}
      </div>
      <p className="loaded"><strong>{chosen.name}</strong>
        <span>{[KINDS[chosen.kind], chosen.v0 > 0 && `${n0(chosen.v0)} m/s`, penLabel(chosen) && `goes through ${penLabel(chosen)} at ${m(range ?? 0)}`].filter(Boolean).join(', ')}</span>
      </p>
      {best[chosen.id] && <p className="why">{best[chosen.id]}</p>}
    </div>
  )
}
