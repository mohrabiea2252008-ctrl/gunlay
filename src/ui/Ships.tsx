import { SHIP_CLASSES } from '../content/roles'
import type { Art, Ship } from '../types2'
import { type Entry, NATIONS } from './Garage'
import { useJson } from '../data/more'
import { n0 } from './geo'
import { Meets } from './Meets'
import { SHIP_TIPS } from '../content/tips'
import type { Photo } from './PhotoStage'
import { Tips } from './Tips'
import { Chapter, type Figure, GoodAndBad, Showroom } from './Showroom'

const ROLES = { main: 'Main guns', secondary: 'Secondary guns', aa: 'Anti-air' }
interface Props { ship: Ship; entries: Entry[]; art: Art | undefined; onStep: (d: 1 | -1) => void; onGarage: () => void; onOpen: (id: string) => void }

export function Ships({ ship: s, entries, art, onStep, onGarage, onOpen }: Props) {
  const pics = useJson<{ photos: Record<string, Photo>; ships?: Record<string, string> }>('/data/photos.json')
  const cls = SHIP_CLASSES[s.cls]
  const gun = s.guns.find((g) => g.role === 'main') ?? s.guns[0]
  const figures = ([
    gun && { label: gun.count > 1 ? `Main guns, ${gun.count} of them` : 'Main gun', value: n0(gun.calibre), unit: 'mm' },
    gun?.reload && { label: 'Reload', value: gun.reload.toFixed(1), unit: 's' },
    s.belt && { label: 'Belt armour', value: n0(s.belt), unit: 'mm' },
    s.speed && { label: 'Top speed', value: n0(s.speed), unit: 'km/h' },
    s.crew && { label: 'Crew', value: n0(s.crew) },
  ].filter(Boolean) as Figure[])
  const me = entries.find((e) => e.id === s.id)!
  return (
    <Showroom id={s.id} name={s.name} kind={`${cls.name}, ${NATIONS[s.nation] ?? s.nation}`} br={s.br} art={art} photo={pics?.photos[pics.ships?.[s.id] ?? '']} figures={figures} onStep={onStep} onGarage={onGarage}>
      <Chapter title="How to play it" wide><Tips pool="naval" key={s.id} name="How to play it" tips={cls.play.map((text, i) => ({ text, scene: SHIP_TIPS[s.cls][i]! }))} /></Chapter>
      {(s.strengths.length > 0 || s.weaknesses.length > 0) && <Chapter title="What stands out"><GoodAndBad strengths={s.strengths} weaknesses={s.weaknesses} /></Chapter>}
      <Chapter title="Weapons">
        <table className="plates"><tbody>
          {s.guns.map((g, i) => <tr key={`${g.name}${i}`}><th scope="row">{g.name}</th><td>{g.count} x {n0(g.calibre)} mm</td><td>{[ROLES[g.role], g.reload && `reloads in ${g.reload.toFixed(1)} s`].filter(Boolean).join(', ')}</td></tr>)}
          {s.torpedoes ? <tr><th scope="row">Torpedoes</th><td>{s.torpedoes}</td><td /></tr> : null}
        </tbody></table>
      </Chapter>
      <Chapter title="What you will meet" wide><Meets me={me} all={entries} onPick={(e) => onOpen(e.id)} action="Open" /></Chapter>
    </Showroom>
  )
}
