import { type ReactNode, useId, useMemo, useState } from 'react'
import { topOf } from '../ascii/tops'
import type { DuelData, Zone } from '../duel/engine'
import { overpressure, PLATE_NAMES, platesOf, type Strike, strike } from '../engine/strike'
import { useJson } from '../data/more'
import type { Shell, Vehicle } from '../types'
import { capital, OUTCOMES, PRESSURE } from './Impact'
import { n0 } from './geo'

/** Rounds kept in the turret and in the hull. `safe`: a hit on the turret rack vents outside. `belt`: an autoloader. */
export interface Racks { turret: number; hull: number; safe?: boolean; belt?: boolean }

const rad = (d: number) => (d * Math.PI) / 180
type P = [number, number]
const path = (pts: P[], close = true) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${(-y).toFixed(2)}`).join('') + (close ? 'Z' : '')

type Box = [number, number, number, number]
const at = (x: number, y: number, box: Box) => ({ left: `${((x - box[0]) / (box[2] - box[0])) * 100}%`, top: `${((box[3] - y) / (box[3] - box[1])) * 100}%` })
/** Millimetres the plate asks for. A plate every spot of which throws the round off has no figure. */
const asks = (s: Strike) => (s.need ? (Math.round(s.need[0]) === Math.round(s.need[1]) ? n0(s.need[1]) : `${n0(s.need[0])}\u2013${n0(s.need[1])}`) : '\u2013')

interface Call { x: number; y: number; /** Up or down to the shelf the words stand on, metres */ rise: number; to: 1 | -1; z: Zone; text: string }

/** One view of the drawing: grid, axes, corner marks, the plates, and callouts on 45-degree leader lines. */
function View({ box, title, name, axes, calls, tone, children }: { box: Box; title: string; name: string; axes: [number, number]; calls: Call[]; tone: (z: Zone) => string; children: ReactNode }) {
  const id = useId()
  const [x0, y0, x1, y1] = box
  return (
    <figure className="view">
      <figcaption>{title}</figcaption>
      <div>
        <svg viewBox={`${x0} ${-y1} ${x1 - x0} ${y1 - y0}`} style={{ aspectRatio: `${x1 - x0} / ${y1 - y0}` }} role="img" aria-label={name}>
          <defs><pattern id={id} width="0.5" height="0.5" patternUnits="userSpaceOnUse"><path d="M0.5 0H0V0.5" /></pattern></defs>
          <rect className="grid-fill" x={x0} y={-y1} width={x1 - x0} height={y1 - y0} fill={`url(#${id})`} />
          <path className="axes" d={`M${x0} ${-axes[1]}H${x1}M${axes[0]} ${-y1}V${-y0}`} />
          {children}
          {calls.map((q) => <g key={`${q.text}${q.x}`} className="call" data-tone={tone(q.z)}><path d={`M${q.x} ${-q.y}l${q.to * Math.abs(q.rise)} ${-q.rise}h${q.to * 0.14}`} /><circle cx={q.x} cy={-q.y} r="0.05" /><circle className="halo" cx={q.x} cy={-q.y} r="0.12" /></g>)}
        </svg>
        {calls.map((q) => <span key={`${q.text}${q.x}`} className="call-text" data-tone={tone(q.z)} data-to={q.to} style={at(q.x + q.to * (Math.abs(q.rise) + 0.18), q.y + q.rise, box)}>{q.text}</span>)}
      </div>
    </figure>
  )
}

/** A tank drawn from its own size, slopes and gun, each plate coloured by what one round does to it. */
export function Weakspots({ target, shell, range, data, extra, bare }: { target: Vehicle; shell: Shell; range: number; data: DuelData; extra?: ReactNode; /** Two of these side by side */ bare?: boolean }) {
  const racks = useJson<Record<string, Racks>>('/data/racks.json')?.[target.id]
  const { zones, plates, armour } = useMemo(() => platesOf(target, data), [target, data])
  const hits = useMemo(() => Object.fromEntries(zones.map((z) => [z, strike(shell, range, z, 0, plates, armour)])) as Partial<Record<Zone, Strike>>, [zones, shell, range, plates, armour])
  const top = topOf(target, data.stats[target.id], data.weapons)
  const rank = { pen: 3, maybe: 2, no: 1, bounce: 0, unknown: 0 }
  const [picked, setPicked] = useState<Zone | null>(null)
  const uid = useId()
  const best = [...zones].filter((z) => z !== 'roof').sort((a, b) => rank[hits[b]!.outcome] - rank[hits[a]!.outcome])[0]
  const zone = picked && zones.includes(picked) ? picked : best
  if (!zone) return <p className="fine">There’s no armour data for this vehicle.</p>

  const tone = (z: Zone) => hits[z]?.outcome ?? 'unknown'
  const pick = (z: Zone) => () => { if (zones.includes(z)) setPicked(z) }
  const mid = (z: Zone, d: number) => { const l = plates[z]?.lean; return l ? (l[0] + l[1]) / 2 : d }
  /** A plate seen face on: thin outline, light tint, hatched by result. */
  const face = (z: Zone, pts: P[]) => <g className="plate-in" data-tone={tone(z)} data-on={z === zone || undefined}><path className="zone" d={path(pts)} onClick={pick(z)} /><path className="hatch" d={path(pts)} fill={`url(#${uid}${tone(z)})`} /></g>
  /** A plate seen from its edge. The wide clear line under it is there to be clicked. */
  const edge = (z: Zone, pts: P[]) => <g className="plate-in" data-tone={tone(z)} data-on={z === zone || undefined}><path className="reach" d={path(pts, false)} onClick={pick(z)} /><path className="edge" d={path(pts, false)} /></g>

  // Metres. Length and width follow the mass, slopes follow the plate data, heights are typical.
  const L = top.length / 2, W = top.width / 2
  const [floor, nose, deck] = [0.45, 0.98, 1.5]
  const back = L * 0.94
  const upTop = L - Math.min((deck - nose) * Math.tan(rad(mid('hullFront', 30))), L * 0.7)
  const low = L - (nose - floor) * Math.tan(rad(Math.min(mid('hullLower', 30), 60)))
  const roofY = top.turret ? 2.28 : 2.1
  const tf = top.turret ? L * 0.36 : upTop - 0.1
  const tr = top.turret ? -L * 0.5 : -L * 0.35
  const tfTop = tf - Math.min((roofY - deck) * Math.tan(rad(mid('turretFront', 18))), 0.8)
  const muzzle = Math.max(tf + 0.5, L * 0.02 + top.barrel)
  const gunY = deck + (roofY - deck) * 0.45
  const gunR = 0.09
  const x0 = -L - 0.6, x1 = Math.max(muzzle + 0.5, L * 0.62 + 3.3)
  const n = top.wheels ? 4 : 6
  const wheels = Array.from({ length: n }, (_, i) => -L + 0.75 + (i * (2 * L - 1.5)) / (n - 1))
  const wr = top.wheels ? 0.5 : 0.34
  const carousel = !!racks?.belt && !racks.safe && racks.turret > 0
  const side: Box = [x0, -0.85, x1, 3.2]
  const front: Box = [-W - 0.6, -0.85, W + 1.9, 3.2]
  const plan: Box = [x0, -W - 0.45, x1, W + 0.45]
  // Fittings only where the vehicle is of an age to have them.
  const modern = target.br.rb >= 8.7 && top.turret && target.cls !== 'spaa'
  const smoke = !!data.stats[target.id]?.smoke && top.turret && target.br.rb >= 7
  const inW = W * 0.62
  const tw = top.turret ? W * 0.72 : W * 0.8
  const nosePlan = Math.min(upTop, L - 0.25)
  const breech: Zone = plates.mantlet ? 'mantlet' : 'turretFront'
  const evac = tf + (muzzle - tf) * 0.52

  const hit = hits[zone]!
  const blast = overpressure(shell, zone, hit, armour)
  const calls: Call[] = [
    { x: tf - 0.35, y: gunY, rise: 2.95 - gunY, to: 1, z: breech, text: 'Breech' },
    { x: L * 0.62, y: 1.12, rise: 1.83, to: 1, z: 'hullSide', text: 'Driver' },
  ]
  if (racks?.turret) calls.push(carousel ? { x: 0, y: 0.72, rise: -1.2, to: 1, z: 'hullSide', text: `Autoloader ${racks.turret}` } : { x: tr + 0.5, y: (deck + roofY) / 2, rise: 2.95 - (deck + roofY) / 2, to: -1, z: 'turretSide', text: `Ammo ${racks.turret}` })
  if (racks?.hull) calls.push({ x: carousel ? -L * 0.45 : L * 0.05, y: 1.12, rise: -1.6, to: -1, z: 'hullSide', text: `Ammo ${racks.hull}` })
  const ticks = (a: number, b: number, step: number, f: (x: number) => string) => Array.from({ length: Math.max(0, Math.floor((b - a) / step)) }, (_, i) => f(a + (i + 0.5) * step)).join('')

  return (
    <div className={bare ? 'weak bare' : 'weak'}>
      <svg className="defs" width="0" height="0" aria-hidden="true"><defs>
        {(['pen', 'maybe', 'no', 'bounce', 'unknown'] as const).map((t) => <pattern key={t} id={`${uid}${t}`} width={t === 'maybe' ? 0.2 : 0.12} height="0.12" patternUnits="userSpaceOnUse" patternTransform={`rotate(${t === 'pen' || t === 'maybe' ? 45 : -45})`}><path className="hatch-line" data-tone={t} d="M0 0V0.12" /></pattern>)}
      </defs></svg>
      <div className="weak-views">
        <View box={side} title="VIEW - SIDE_ELEVATION" name={`${target.name} from the side`} axes={[(tr + tf) / 2, gunY]} calls={calls} tone={tone}>
          <path className="gun-in" d={path([[tf - 0.1, gunY - gunR], [muzzle, gunY - gunR * 0.7], [muzzle, gunY + gunR * 0.7], [tf - 0.1, gunY + gunR]])} />
          {face('hullSide', [[-L + 0.35, floor], [low, floor], [L, nose], [upTop, deck], [-back, deck], [-L, 1.05]])}
          {face('turretSide', [[tr, deck], [tf, deck], [tfTop, roofY], [tr + 0.12, roofY], [tr - 0.02, deck + 0.35]])}
          <g className="mech">
            {wheels.map((x) => <g key={x}><circle cx={x} cy={-wr} r={wr} /><circle cx={x} cy={-wr} r={wr * 0.62} /><circle cx={x} cy={-wr} r={wr * 0.2} /></g>)}
            {!top.wheels && <>
              <path className="links" d={path([[-L + 0.4, 0], [L - 0.6, 0], [L - 0.06, 0.56], [L - 0.36, 0.92], [-L + 0.32, 0.92], [-L + 0.02, 0.56]])} />
              <path d={path([[-L + 0.42, 0.06], [L - 0.62, 0.06], [L - 0.14, 0.56], [L - 0.4, 0.86], [-L + 0.34, 0.86], [-L + 0.1, 0.56]])} />
              <circle cx={-L + 0.34} cy={-0.6} r="0.22" /><circle className="links" cx={-L + 0.34} cy={-0.6} r="0.27" /><circle cx={L - 0.36} cy={-0.6} r="0.2" />
            </>}
            {modern && <path d={ticks(-L + 0.7, L - 0.7, (2 * L - 1.4) / 6, (x) => `M${x} ${-deck + 0.06}V${-0.72}`) + `M${-L + 0.4} ${-0.72}H${L - 0.5}`} />}
            <path d={ticks(-back + 0.12, -back + 0.9, 0.13, (x) => `M${x} ${-deck + 0.1}v0.2`)} />
            {top.turret && <path d={`M${tr + 0.55} ${-roofY}v-0.13h0.62v0.13M${tr + 0.68} ${-roofY - 0.13}v-0.07h0.36v0.07M${tfTop - 0.55} ${-roofY}v-0.16h0.3v0.16`} />}
            {smoke && [0, 1, 2, 3].map((i) => <path key={i} d={`M${tf - 0.95 - i * 0.13} ${-deck - 0.42}l0.12 -0.2h0.07l-0.12 0.2z`} />)}
            {modern && <><rect x={evac} y={-gunY - gunR * 1.45} width="0.62" height={gunR * 2.9} rx="0.04" /><rect x={muzzle - 0.12} y={-gunY - gunR * 1.9} width="0.12" height={gunR * 1.1} /></>}
            {top.turret && <path d={`M${tr + 0.1} ${-deck + 0.04}H${tf - 0.05}`} />}
          </g>
          {edge('hullFront', [[L, nose], [upTop, deck]])}
          {plates.hullLower && edge('hullLower', [[low, floor], [L, nose]])}
          {edge('hullRear', [[-L + 0.35, floor], [-L, 1.05], [-back, deck]])}
          {edge('turretFront', [[tf, deck], [tfTop, roofY]])}
          {edge('turretRear', [[tr, deck], [tr - 0.02, deck + 0.35], [tr + 0.12, roofY]])}
          {edge('roof', [[tr + 0.12, roofY], [tfTop, roofY]])}
        </View>
        <View box={front} title="VIEW - FRONT_PROFILE" name={`${target.name} from the front`} axes={[0, gunY]} tone={tone} calls={[
          { x: tw * 0.2, y: gunY - 0.1, rise: 2.95 - gunY + 0.1, to: 1, z: breech, text: 'Breech' },
          { x: 0, y: 1.2, rise: -1.68, to: 1, z: 'hullFront', text: 'Driver' },
        ]}>
          {face(plates.hullLower ? 'hullLower' : 'hullFront', [[-inW + 0.06, floor], [inW - 0.06, floor], [inW, nose], [-inW, nose]])}
          {face('hullFront', [[-inW, nose], [inW, nose], [W, 1.1], [W * 0.92, deck], [-W * 0.92, deck], [-W, 1.1]])}
          {face('turretFront', [[-tw, deck], [tw, deck], [tw * 0.94, deck + 0.42], [tw * 0.76, roofY], [-tw * 0.76, roofY], [-tw * 0.94, deck + 0.42]])}
          {plates.mantlet && face('mantlet', [[-tw * 0.34, gunY - 0.24], [tw * 0.34, gunY - 0.24], [tw * 0.34, gunY + 0.24], [-tw * 0.34, gunY + 0.24]])}
          <g className="mech">
            {[-1, 1].map((q) => <g key={q}><rect x={q > 0 ? inW : -W} y={-1.05} width={W - inW} height="1.02" /><path d={ticks(0.03, 1.05, 0.13, (y) => `M${q * inW} ${-y}H${q * W}`)} /><circle cx={q * W * 0.74} cy={-1.3} r="0.07" /></g>)}
            {smoke && [-1, 1].map((q) => <path key={q} d={[0, 1, 2].map((i) => `M${q * (tw * 0.9 + 0.02 + i * 0.09)} ${-deck - 0.4 - i * 0.03}v-0.14`).join('')} />)}
            <circle cx={0} cy={-gunY} r="0.13" /><circle cx={0} cy={-gunY} r="0.07" /><circle cx={-tw * 0.24} cy={-gunY} r="0.03" />
            {top.turret && <path d={`M${tw * 0.25} ${-roofY}v-0.16h${tw * 0.3}v0.16M${-tw * 0.55} ${-roofY}v-0.12h${tw * 0.42}v0.12`} />}
          </g>
        </View>
        <View box={plan} title="VIEW - TOP_PLAN" name={`${target.name} from above`} axes={[(tr + tf) / 2, 0]} tone={tone} calls={[]}>
          {face('roof', [[-back, -inW], [nosePlan, -inW], [nosePlan, inW], [-back, inW]])}
          {face('hullFront', [[nosePlan, -inW], [L, -inW], [L, inW], [nosePlan, inW]])}
          <path className="gun-in" d={path([[tfTop, -gunR], [muzzle, -gunR * 0.7], [muzzle, gunR * 0.7], [tfTop, gunR]])} />
          {face('roof', [[tr, -tw * 0.8], [tf * 0.5, -tw], [tf, -tw * 0.42], [tf, tw * 0.42], [tf * 0.5, tw], [tr, tw * 0.8]])}
          <g className="mech">
            {[-1, 1].map((q) => <g key={q}><rect x={-L} y={q > 0 ? inW : -W} width={L * 1.96} height={W - inW} /><path d={ticks(-L, L * 0.96, 0.17, (x) => `M${x} ${q * inW}V${q * W}`)} /></g>)}
            <path d={ticks(-back + 0.15, Math.min(-back + 1.1, tr - 0.1), 0.12, (x) => `M${x} ${-inW * 0.75}V${inW * 0.75}`)} />
            {top.turret && <><circle cx={tr + 0.85} cy={tw * 0.36} r="0.28" /><circle cx={tr + 0.85} cy={tw * 0.36} r="0.17" /><circle cx={tr + 0.8} cy={-tw * 0.36} r="0.24" /></>}
            {modern && <rect x={evac} y={-gunR * 1.45} width="0.62" height={gunR * 2.9} rx="0.04" />}
          </g>
        </View>
      </div>
      <div className="weak-data">
        {extra}
        <table className="telemetry">
          <thead><tr><th scope="col">Plate</th><th scope="col">Armour</th><th scope="col">Pen</th><th scope="col">Result</th></tr></thead>
          <tbody>{zones.map((z) => { const h = hits[z]!; return (
            <tr key={z} data-tone={h.outcome} data-on={z === zone || undefined} onClick={pick(z)}>
              <th scope="row"><button type="button" aria-pressed={z === zone}>{capital(PLATE_NAMES[z])}</button></th>
              <td>{asks(h)}</td><td>{h.pen === undefined ? '\u2013' : n0(h.pen)}</td><td><b>{OUTCOMES[h.outcome]}</b></td>
            </tr>
          ) })}</tbody>
        </table>
        <dl className="weak-more" aria-live="polite">
          <div data-tone={blast.result === 'yes' ? 'pen' : blast.result === 'no' ? 'no' : 'maybe'}><dt>Overpressure</dt><dd><b>{PRESSURE[blast.result]}</b><small>{blast.why}</small></dd></div>
          {racks && racks.turret + racks.hull > 0 && <div><dt>Ammunition</dt><dd>{[racks.turret && (carousel ? `${racks.turret} in the autoloader` : `${racks.turret} in the turret`), racks.hull && `${racks.hull} in the hull`].filter(Boolean).join(', ')}<small>{racks.safe ? 'Turret rounds vent outside' : 'A hit destroys the tank'}</small></dd></div>}
        </dl>
      </div>
      {!bare && <p className="weak-foot">Armour in mm at {n0(range)} m, square hit. Crew and ammunition places are approximate.</p>}
    </div>
  )
}
