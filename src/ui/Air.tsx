import { useEffect, useMemo, useState } from 'react'
import type { bvr as Bvr } from '../bvr/engine'
import { AIR_STYLES } from '../content/roles'
import { AIR_TIPS, AIR_WHY } from '../content/tips'
import type { Aircraft, Art, Missile } from '../types2'
import { useJson } from '../data/more'
import { type Entry, NATIONS } from './Garage'
import { n0 } from './geo'
import { Meets } from './Meets'
import { Scene } from './Scene'
import { Tips } from './Tips'
import type { Photo } from './PhotoStage'
import { Chapter, type Figure, GoodAndBad, Showroom } from './Showroom'

export const AIR_CLASSES = { fighter: 'Fighter', attacker: 'Attacker', bomber: 'Bomber', helicopter: 'Helicopter' } as const
const GUIDANCE: Record<Aircraft['aam'][number]['guidance'], string> = { ir: 'Heat-seeking, from behind', 'ir-all': 'Heat-seeking, from any side', sarh: 'Radar, you keep the lock', arh: 'Radar, finds the target itself', other: 'Guided' }
export interface Photos { photos: Record<string, Photo>; aircraft: Record<string, string> }

const LESSON: Record<Aircraft['style'], string> = { turn: 'dogfight-turn', energy: 'boom-zoom', 'boom-and-zoom': 'boom-zoom', missile: 'notch', strike: 'cas-dive', bomb: 'cas-dive', hover: 'heli-popup' }
const STAND = { ahead: 'You’re ahead', even: 'About even', behind: 'You’re behind' }
const TIER = { same: 'Same rating', up: 'Uptier', down: 'Downtier' }
const CLIMB = { high: 'Climb first', low: 'Stay low', either: 'High or low both work' }

interface Props { plane: Aircraft; planes: Aircraft[]; entries: Entry[]; art: Art | undefined; onStep: (d: 1 | -1) => void; onGarage: () => void; onOpen: (id: string) => void }

export function Air({ plane: a, planes, entries, art, onStep, onGarage, onOpen }: Props) {
  const pics = useJson<Photos>('/data/photos.json')
  const missiles = useJson<Record<string, Missile>>('/data/missiles.json')
  const photo = pics?.photos[pics.aircraft[a.id] ?? '']
  const [engine, setEngine] = useState<{ bvr: typeof Bvr } | null>(null)
  useEffect(() => { if (a.aam.length && !engine) import('../bvr/engine').then((e) => setEngine({ bvr: e.bvr }), () => {}) }, [a, engine])
  const plan = useMemo(() => (engine && missiles && a.aam.length ? engine.bvr(a, missiles, planes) : null), [engine, missiles, a, planes])
  const style = AIR_STYLES[a.style]
  const figures = ([
    a.speed && { label: a.speed[1] ? `Top speed at ${n0(a.speed[1])} m` : 'Top speed', value: n0(a.speed[0]), unit: 'km/h' },
    a.turn && { label: 'Full turn', value: a.turn.toFixed(1), unit: 's' },
    a.climb && { label: 'Climb', value: a.climb.toFixed(0), unit: 'm/s' },
    a.thrustToWeight && { label: 'Thrust to weight', value: a.thrustToWeight.toFixed(2) },
    a.gLimit && { label: 'Pull before it breaks', value: a.gLimit[1].toFixed(1), unit: 'g' },
    a.rip && { label: 'Breaks up above', value: n0(a.rip), unit: 'km/h' },
  ].filter(Boolean) as Figure[]).slice(0, 5)
  const me = entries.find((e) => e.id === a.id)!
  return (
    <Showroom id={a.id} name={a.name} kind={`${a.jet && a.cls !== 'helicopter' ? 'Jet ' : ''}${a.jet && a.cls !== 'helicopter' ? AIR_CLASSES[a.cls].toLowerCase() : AIR_CLASSES[a.cls]}, ${NATIONS[a.nation] ?? a.nation}`} br={a.br}
      art={art} photo={photo} figures={figures} onStep={onStep} onGarage={onGarage}>
      <Chapter title="How it fights" wide><div className="lesson"><Scene id={LESSON[a.style]} /><p>{/^.*?[.](?= |$)/.exec(AIR_WHY[a.style])?.[0]}</p></div></Chapter>
      <Chapter title="How to use it" wide><Tips pool={a.style === 'hover' ? 'heli' : 'air'} key={a.id} name="How to use it" tips={style.use.map((text, i) => ({ text, scene: AIR_TIPS[a.style].use[i]! }))} /></Chapter>
      <Chapter title="How to dogfight" wide><Tips pool={a.style === 'hover' ? 'heli' : 'air'} key={a.id} name="How to dogfight" tips={style.dogfight.map((text, i) => ({ text, scene: AIR_TIPS[a.style].dogfight[i]! }))} /></Chapter>
      {(a.strengths.length > 0 || a.weaknesses.length > 0) && <Chapter title="What stands out"><GoodAndBad strengths={a.strengths} weaknesses={a.weaknesses} /></Chapter>}
      {plan && <Chapter title="Beyond visual range" wide>
        <div className="bvr">
          <div>
            <p className="call">{plan.headline}</p>
            <p className="fine">{CLIMB[plan.height]}</p>
            <ol className="steps">{plan.steps.map((x) => <li key={x}>{x}</li>)}</ol>
          </div>
          <div>
            <h3>Best missiles</h3>
            <ol className="ranked">{plan.ranked.map((r) => <li key={r.name}><strong>{r.name}</strong><span>{r.why}</span></li>)}</ol>
            <h3>How you compare</h3>
            <table className="plates"><tbody>{plan.standing.map((r) => <tr key={r.tier}><th scope="row">{TIER[r.tier]}</th><td>{STAND[r.verdict]}</td><td>{r.why}</td></tr>)}</tbody></table>
            {plan.avoid.length > 0 && <><h3>Avoid</h3><ul className="plain">{plan.avoid.map((x) => <li key={x}>{x}</li>)}</ul></>}
          </div>
        </div>
      </Chapter>}
      {a.aam.length > 0 && <Chapter title="Air-to-air missiles">
        <table className="plates"><tbody>{a.aam.map((x) => (
          <tr key={x.name}><th scope="row">{x.name}</th><td>{[x.rangeKm && `${x.rangeKm} km`, x.g && `${n0(x.g)} g`].filter(Boolean).join(', ')}</td><td>{missiles?.[x.name]?.use ?? GUIDANCE[x.guidance]}</td></tr>
        ))}</tbody></table>
      </Chapter>}
      {a.guns.length > 0 && <Chapter title="Guns">
        <table className="plates"><tbody>{a.guns.map((g, i) => <tr key={`${g.name}${i}`}><th scope="row">{g.name}</th><td>{g.count > 1 ? `${g.count} guns` : '1 gun'}</td><td>{g.rounds > 0 ? `${n0(g.rounds)} rounds` : ''}</td></tr>)}</tbody></table>
      </Chapter>}
      <Chapter title="What you will meet" wide><Meets me={me} all={entries} onPick={(e) => onOpen(e.id)} action="Open" /></Chapter>
    </Showroom>
  )
}
