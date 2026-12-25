import { useMemo, useState } from 'react'
import { lessonFor } from '../content/lesson'
import { TANK_ROLES } from '../content/roles'
import { TANK_TIPS } from '../content/tips'
import type { GameData } from '../data/load'
import { useJson } from '../data/more'
import { penAt } from '../engine'
import type { Shell, Vehicle } from '../types'
import type { Armour, Art, TankStats } from '../types2'
import { Dossier } from './Dossier'
import type { Photo } from './PhotoStage'
import type { Entry } from './Garage'
import { NATIONS } from './Garage'
import { n0 } from './geo'
import { Meets } from './Meets'
import { className } from '../content/classes'
import { KINDS, shellPicture } from './Rack'
import { Rivals } from './Rivals'
import { Tips } from './Tips'
import { Chapter, type Figure, GoodAndBad, Showroom } from './Showroom'

const ZONES: [keyof Armour, string][] = [['hullFront', 'Hull front'], ['hullLower', 'Lower hull front'], ['turretFront', 'Turret front'], ['mantlet', 'Gun shield'], ['hullSide', 'Hull side'], ['turretSide', 'Turret side'], ['hullRear', 'Hull rear'], ['turretRear', 'Turret rear'], ['roof', 'Roof']]
const USES = { main: 'Use this one', soft: 'For light vehicles', bunker: 'For heavy armour', aircraft: 'For aircraft' }

export function rounds(v: Vehicle, data: GameData) {
  return v.guns.flatMap((g, gun) => (data.weapons[g.weapon]?.shells ?? []).map((shell) => ({ gun, shell, weapon: data.weapons[g.weapon]! })))
}

interface Props { data: GameData; vehicle: Vehicle; entries: Entry[]; art: Art | undefined; onStep: (d: 1 | -1) => void; onGarage: () => void; onAim: (gun?: number, shell?: string) => void; onDuel: (foe?: string) => void }

export function Tanks({ data, vehicle, entries, art, onStep, onGarage, onAim, onDuel }: Props) {
  const all = useJson<Record<string, TankStats>>('/data/tank-stats.json')
  const plates = useJson<Record<string, Armour>>('/data/armour.json')
  const armour = plates?.[vehicle.id]
  const s = all?.[vehicle.id]
  const pics = useJson<{ photos: Record<string, Photo>; tanks?: Record<string, string> }>('/data/photos.json')
  const photo = pics?.photos[pics.tanks?.[vehicle.id] ?? '']
  const me = entries.find((e) => e.id === vehicle.id)!
  const role = s && TANK_ROLES[s.role]
  const lesson = s && lessonFor(vehicle, s, armour)
  const drawn = s && TANK_TIPS[s.role]
  const pair = (texts: string[], scenes: string[]) => texts.map((text, i) => ({ text, scene: scenes[i] ?? 'near-cover' }))
  const tips = role && drawn && lesson && {
    // Its own lesson first, then the general advice for its role without repeating a drawing.
    play: [{ text: `${lesson.title}. ${lesson.why}`, scene: lesson.scene as string }, ...pair(role.play, drawn.play).filter((t) => t.scene !== lesson.scene)],
    // Turning and rocking the hull is only right for the tanks whose own lesson is angling.
    brawl: s.role === 'brawler' && lesson.scene !== 'angle'
      ? [{ text: lesson.brawl ?? 'Keep the front square to the enemy.', scene: 'keep-front' }, { text: 'Reload behind a wall, not in front of the gun.', scene: 'shoot-reload-back' }, ...pair(role.brawl, drawn.brawl).slice(2)]
      : pair(role.brawl, drawn.brawl),
  }
  const best = s?.best.find((b) => b.use === 'main') ?? s?.best[0]
  const ammo = useMemo(() => rounds(vehicle, data), [vehicle, data])
  const main = best && ammo.find((r) => r.gun === best.gun && r.shell.id === best.shell)?.shell
  const pen = main && penAt(main, 500)
  const figures = ([
    pen !== undefined && { label: 'Goes through at 500 m', value: n0(pen), unit: 'mm' },
    s?.reload && { label: 'Reload, best crew', value: s.reload[1].toFixed(1), unit: 's' },
    s?.hull && { label: armour?.hullFront?.ke ? 'Hull front, with composite' : 'Hull front', value: n0(armour?.hullFront?.ke ? Math.max(armour.hullFront.mm, s.hull[0]) : s.hull[0]), unit: 'mm' },
    s?.speed && { label: 'Top speed', value: n0(s.speed), unit: 'km/h' },
    s?.powerHp && s.massT && { label: 'Power', value: (s.powerHp / s.massT).toFixed(1), unit: 'hp per tonne' },
  ].filter(Boolean) as Figure[])
  const [every, setEvery] = useState(false)
  // The main weapon's rounds first. Machine guns and smoke only matter when someone asks for them.
  const chief = best?.gun ?? 0
  const wanted = ammo.filter((r) => (r.gun === chief && r.shell.kind !== 'SMOKE') || s?.best.some((b) => b.gun === r.gun && b.shell === r.shell.id))
  const shown = every ? ammo : wanted.slice(0, 8)

  return (
    <Showroom id={vehicle.id} name={vehicle.name} kind={`${className(vehicle)}, ${NATIONS[vehicle.nation] ?? vehicle.nation}`} br={vehicle.br}
      art={art} figures={figures} onStep={onStep} onGarage={onGarage}
      actions={<><button type="button" className="primary" onClick={() => onAim(best?.gun, best?.shell)}>Aim with it</button><button type="button" className="secondary" onClick={() => onDuel()}>Set up a duel</button></>}>
      <Chapter title="Which round to load" wide>
        <ul className="ammo">
          {shown.map(({ gun, shell, weapon }) => {
            const b = s?.best.find((x) => x.gun === gun && x.shell === shell.id)
            const p = penAt(shell, 500)
            return (
              <li key={`${gun}${shell.id}`} data-best={b?.use === 'main' || undefined}>
                <img src={shellPicture(shell, data.shellArt)} alt="" height="72" />
                <div>
                  <h3>{shell.name}{b && <em>{USES[b.use]}</em>}</h3>
                  <p>{[KINDS[shell.kind], weapon.name, shell.v0 > 0 && `${n0(shell.v0)} m/s`].filter(Boolean).join(', ')}</p>
                </div>
                <strong>{p === undefined ? '' : <>{n0(p)}<small> mm at 500 m</small></>}</strong>
                <button type="button" className="quiet" onClick={() => onAim(gun, shell.id)} aria-label={`Aim with ${shell.name}`}>Aim</button>
              </li>
            )
          })}
        </ul>
        {ammo.length > wanted.slice(0, 8).length && <button type="button" className="secondary" onClick={() => setEvery(!every)}>{every ? 'Show the main rounds' : `Show all ${ammo.length} rounds`}</button>}
      </Chapter>
      {all && plates && armour && <Chapter title="Weak spots" wide><Rivals vehicle={vehicle} data={data} stats={all} armour={plates} /></Chapter>}
      {pics !== undefined && <Chapter title="Specifications" wide><Dossier name={vehicle.name} photo={photo} art={art?.file} composite={!!armour?.hullFront?.ke || !!armour?.turretFront?.ke} gun={data.weapons[vehicle.guns[chief]?.weapon ?? '']?.name} stats={s} /></Chapter>}
      {tips && <Chapter title="How to play it" wide><Tips pool="ground" key={vehicle.id} name="How to play it" tips={tips.play} /></Chapter>}
      {tips && <Chapter title="How to brawl with it" wide><Tips pool="ground" key={vehicle.id} name="How to brawl with it" tips={tips.brawl} /></Chapter>}
      {s && (s.strengths.length > 0 || s.weaknesses.length > 0) && <Chapter title="What stands out"><GoodAndBad strengths={s.strengths} weaknesses={s.weaknesses} /></Chapter>}
      {armour && <Chapter title="Armour">
        <table className="plates figures-table"><thead><tr><th scope="col">Plate</th><th scope="col">Steel</th><th scope="col">Kinetic</th><th scope="col">Shaped charge</th><th scope="col">Reactive</th></tr></thead><tbody>
          {ZONES.filter(([z]) => armour[z]).map(([z, label]) => { const a = armour[z]!; return (
            <tr key={z}><th scope="row">{label}</th><td>{n0(a.mm)} mm</td><td>{a.ke ? `${n0(a.ke)} mm` : ''}</td><td>{a.ke ? `${n0(a.ce ?? a.ke)} mm` : ''}</td><td>{a.era ? `+${n0(a.era.ke)} / +${n0(a.era.ce)}` : ''}</td></tr>
          ) })}
        </tbody></table>
      </Chapter>}
      <Chapter title="What you will meet" wide>
        <Meets me={me} all={entries} onPick={(e) => onDuel(e.id)} action="Duel against" />
      </Chapter>
      {all === null && <p className="fine">The stats for this vehicle didn’t load. Reload the page to try again.</p>}
    </Showroom>
  )
}
