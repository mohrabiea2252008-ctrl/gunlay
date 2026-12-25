import { type Strike, overpressure, PLATE_NAMES, platesOf, type Pressure, strike } from '../engine/strike'
import type { DuelData, Zone } from '../duel/engine'
import type { Shell, Vehicle } from '../types'
import { n0 } from './geo'

export const OUTCOMES: Record<Strike['outcome'], string> = { pen: 'PEN', maybe: 'MAY PEN', no: 'NON-PEN', bounce: 'RICOCHET', unknown: 'NO DATA' }
export const PRESSURE: Record<Pressure['result'], string> = { yes: 'YES', maybe: 'MAYBE', roof: 'ROOF HITS', no: 'NO' }

export const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1)

/** The arithmetic behind the word, in one short line. */
export function because(s: Strike): string {
  if (s.outcome === 'unknown') return 'No data for this round at this distance'
  const has = `${n0(s.pen!)} mm`
  if (s.outcome === 'bounce') return `The plate is too steep, ${has} skips off`
  const [lo, hi] = s.need!
  const asks = Math.round(lo) === Math.round(hi) ? `${n0(hi)} mm` : `${n0(lo)} to ${n0(hi)} mm`
  return s.outcome === 'maybe' ? `${has} against ${asks}, so it depends on the exact spot` : `${has} against ${asks}`
}

interface Props {
  shell: Shell; range: number; target: Vehicle; data: DuelData
  zone: Zone; angle: number
  onZone: (z: Zone) => void; onAngle: (a: number) => void; onTarget: () => void; onWeak: () => void
}

/** What happens when the round lands: through or not, and whether the blast takes the crew. */
export function Impact({ shell, range, target, data, zone, angle, onZone, onAngle, onTarget, onWeak }: Props) {
  const { zones, plates, armour } = platesOf(target, data)
  const at = zones.includes(zone) ? zone : zones[0]
  if (!at) return null
  const hit = strike(shell, range, at, angle, plates, armour)
  const blast = overpressure(shell, at, hit, armour)
  return (
    <section className="impact ops" aria-label="When it hits">
      <div className="impact-set">
        <button type="button" className="secondary" aria-haspopup="dialog" onClick={onTarget} aria-label={`Target, ${target.name}. Change it`}>{target.name}</button>
        <select aria-label="Plate you hit" value={at} onChange={(e) => onZone(e.target.value as Zone)}>
          {zones.map((z) => <option key={z} value={z}>{capital(PLATE_NAMES[z])}</option>)}
        </select>
        <label className="impact-angle"><span>Angle <output>{angle}°</output></span>
          <input type="range" min="0" max="75" step="5" value={angle} disabled={at === 'roof'} onChange={(e) => onAngle(Number(e.target.value))} style={{ '--at': `${(angle / 75) * 100}%` } as React.CSSProperties} />
        </label>
      </div>
      <dl className="impact-out" aria-live="polite">
        <div data-tone={hit.outcome}><dt>Penetration</dt><dd>{OUTCOMES[hit.outcome]}</dd><dd className="because">{because(hit)}</dd></div>
        <div data-tone={blast.result}><dt>Overpressure</dt><dd>{PRESSURE[blast.result]}</dd><dd className="because">{blast.why}</dd></div>
      </dl>
      <button type="button" className="quiet" aria-haspopup="dialog" onClick={onWeak}>Weak spots of this target</button>
    </section>
  )
}
