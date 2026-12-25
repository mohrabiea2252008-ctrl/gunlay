import openers from '../data/openers.json'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { type GameData, loadGameData } from '../data/load'
import type { BattleMap } from '../types'
import { useJson } from '../data/more'
import type { Aircraft, Ship } from '../types2'
import { Credits } from './Credits'
import { Fault } from './Fault'
import { Aim, type Setup } from './Aim'
import { AIR_CLASSES, Air } from './Air'
import { type Entry, Garage, NATIONS } from './Garage'
import type { Point } from './geo'
import { CLASSES, classOf } from '../content/classes'
import { Sheet } from './Picker'
import { type Section, useRoute } from './route'
import { SHIP_CLASSES } from '../content/roles'
import { Ships } from './Ships'
import { Paint, whenReady } from './Stage'
import { Tanks } from './Tanks'

const Duel = lazy(() => import('./Duel').then((x) => ({ default: x.Duel })))
const Lineup = lazy(() => import('./Lineup').then((x) => ({ default: x.Lineup })))
const Maps = lazy(() => import('./Maps').then((x) => ({ default: x.Maps })))
const Guides = lazy(() => import('./Guides').then((x) => ({ default: x.Guides })))

const START: Setup = { map: 'avg_poland', vehicle: 'germ_pzkpfw_vi_ausf_h1_tiger', gun: 0, shell: '', from: null, to: null, sight: 400 }
const NAV: [Section, string][] = [['aim', 'Aim'], ['tanks', 'Tanks'], ['air', 'Aircraft'], ['ships', 'Ships'], ['duel', 'Duel'], ['lineup', 'Lineup'], ['maps', 'Maps'], ['guides', 'Guides']]

const SHIP_NAMES = Object.fromEntries(Object.entries(SHIP_CLASSES).map(([k, v]) => [k, v.name]))
const lineOf = (all: Entry[], nation: string) => all.filter((t) => t.nation === nation).sort((a, b) => a.br - b.br || a.name.localeCompare(b.name))
const beside = (line: Entry[], id: string, d: number) => line[(line.findIndex((t) => t.id === id) + d + line.length) % line.length]!

/** A tank of the same rating and class from another nation, for a duel nobody has picked an enemy for. */
function rivalOf(all: Entry[], id: string) {
  const me = all.find((t) => t.id === id)
  if (!me) return undefined
  return all.filter((t) => t.nation !== me.nation).sort((a, b) => Math.abs(a.br - me.br) - Math.abs(b.br - me.br) || Number(b.cls === me.cls) - Number(a.cls === me.cls))[0]?.id
}

/** The neighbours are ready before they are asked for, so stepping never waits. */
function usePreload(line: Entry[], id: string) {
  useEffect(() => { if (line.length) for (const d of [1, -1, 2]) new Image().src = beside(line, id, d).img }, [line, id])
}

function readShot(): Partial<Setup> {
  const q = new URLSearchParams(location.hash.slice(1))
  const point = (k: string): Point | null => {
    const v = q.get(k)?.split(',').map(Number)
    return v?.length === 2 && v.every(Number.isFinite) ? (v as Point) : null
  }
  const out: Partial<Setup> = {}
  if (q.get('map')) out.map = q.get('map') as string
  if (q.get('vehicle')) out.vehicle = q.get('vehicle') as string
  if (q.get('gun')) out.gun = Number(q.get('gun')) || 0
  if (q.get('shell')) out.shell = q.get('shell') as string
  if (q.get('sight')) out.sight = Number(q.get('sight')) || 0
  out.from = point('from')
  out.to = point('to')
  return out
}

/** A worked example on first visit, so the screen explains itself. */
function complete(s: Setup, data: GameData): Setup {
  const map = data.maps.find((x) => x.id === s.map) ?? (data.maps[0] as BattleMap)
  if (s.from || s.to) return { ...s, map: map.id }
  const at = (u: number, v: number): Point => [map.sw[0] + (map.ne[0] - map.sw[0]) * u, map.sw[1] + (map.ne[1] - map.sw[1]) * v]
  // Checked against the ground and the houses, so the first round a visitor fires can land (tests/openers.test.ts).
  const [from, to] = (openers as Record<string, number[][]>)[map.id] ?? []
  return { ...s, map: map.id, from: (from as Point | undefined) ?? at(0.36, 0.33), to: (to as Point | undefined) ?? at(0.52, 0.53) }
}

export function App() {
  const [data, setData] = useState<GameData | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let timer = 0
    // Keeps trying, so the page recovers by itself when the data becomes available.
    const load = () => loadGameData().then(setData, () => { setFailed(true); timer = window.setTimeout(load, 5000) })
    load()
    return () => clearTimeout(timer)
  }, [])
  if (!data && failed) return <main className="status" role="status"><p>{import.meta.env.DEV ? 'Still building the vehicle and map data' : 'The vehicle and map data isn’t available right now'}</p><p>This page opens by itself when the data is ready</p></main>
  if (!data) return <main className="status" aria-busy="true"><p>Loading vehicles and maps</p></main>
  return <Frame data={data} />
}

function Frame({ data }: { data: GameData }) {
  const [route, go] = useRoute()
  const [setup, setSetup] = useState<Setup>(() => complete({ ...START, ...readShot(), ...(route.section === 'tanks' && route.a ? { vehicle: route.a } : {}) }, data))
  const [garage, setGarage] = useState(false)
  const [forFoe, setForFoe] = useState(false)
  /** The target on the aiming page, once someone has picked one. */
  const [mark, setMark] = useState<string | null>(null)

  // A shared link opened in a page that is already running.
  useEffect(() => {
    const open = () => {
      const h = readShot()
      if (data.maps.some((x) => x.id === h.map)) setSetup({ ...START, ...h })
    }
    addEventListener('hashchange', open)
    return () => removeEventListener('hashchange', open)
  }, [data])

  const tanks = useMemo<Entry[]>(() => data.vehicles.map((v) => ({ id: v.id, name: v.name, nation: v.nation, br: v.br.rb, cls: classOf(v), img: data.art.tanks[v.id]?.file ?? `/art/tanks/${v.id}.webp` })), [data])
  const vehicle = data.vehicles.find((v) => v.id === setup.vehicle) ?? data.vehicles[0]!
  const line = useMemo(() => lineOf(tanks, vehicle.nation), [tanks, vehicle.nation])

  const choose = (id: string) => {
    const next = tanks.find((t) => t.id === id)
    if (!next || id === vehicle.id) return
    setSetup((s) => ({ ...s, vehicle: id, gun: 0, shell: '' }))
  }
  // Steps count from the vehicle last asked for, so fast clicks are never lost.
  const asked = useRef<string | null>(null)
  const move = (list: Entry[], now: string, d: 1 | -1, open: (id: string) => void) => {
    const next = beside(list, asked.current ?? now, d)
    asked.current = next.id
    whenReady(next.img, () => { asked.current = null; open(next.id) })
  }
  const step = (d: 1 | -1) => move(line, vehicle.id, d, choose)
  usePreload(line, vehicle.id)
  // The address of a tank page names the tank, so opening one also loads it in the aiming screen.
  useEffect(() => { if (route.section === 'tanks' && route.a && route.a !== vehicle.id) choose(route.a) }, [route.section, route.a]) // eslint-disable-line
  const openTank = (id: string) => { choose(id); go({ section: 'tanks', a: id }) }
  const stepTank = (d: 1 | -1) => move(line, vehicle.id, d, openTank)

  const planes = useJson<Aircraft[]>(route.section === 'air' ? '/data/aircraft.json' : null)
  const ships = useJson<Ship[]>(route.section === 'ships' ? '/data/ships.json' : null)
  const airEntries = useMemo<Entry[]>(() => (planes ?? []).map((v) => ({ id: v.id, name: v.name, nation: v.nation, br: v.br.rb, cls: v.cls, img: data.art.air[v.id]?.file ?? `/art/air/${v.id}.webp` })), [planes, data])
  const shipEntries = useMemo<Entry[]>(() => (ships ?? []).map((v) => ({ id: v.id, name: v.name, nation: v.nation, br: v.br.rb, cls: v.cls, img: data.art.ships[v.id]?.file ?? `/art/ships/${v.id}.webp` })), [ships, data])
  const plane = planes?.find((v) => v.id === route.a) ?? planes?.filter((v) => v.jet).sort((a, b) => b.br.rb - a.br.rb)[0]
  const ship = ships?.find((v) => v.id === route.a) ?? ships?.filter((v) => v.cls === 'battleship').sort((a, b) => b.br.rb - a.br.rb)[0] ?? ships?.[0]
  const other = route.section === 'air' ? { entries: airEntries, now: plane, classes: AIR_CLASSES as Record<string, string> } : route.section === 'ships' ? { entries: shipEntries, now: ship, classes: SHIP_NAMES } : null
  const otherLine = useMemo(() => (other?.now ? lineOf(other.entries, other.now.nation) : []), [other?.entries, other?.now]) // eslint-disable-line
  usePreload(otherLine, other?.now?.id ?? '')
  const openOther = (id: string) => go({ section: route.section, a: id })
  const stepOther = (d: 1 | -1) => { if (other?.now) move(otherLine, other.now.id, d, openOther) }

  const foe = data.vehicles.find((v) => v.id === (route.section === 'duel' ? route.b : route.section === 'aim' ? mark : undefined)) ?? data.vehicles.find((v) => v.id === rivalOf(tanks, vehicle.id)) ?? vehicle
  useEffect(() => { if (route.section === 'duel' && route.a && route.a !== vehicle.id) choose(route.a) }, [route.section, route.a]) // eslint-disable-line
  // On a phone the menu is wider than the screen, so the open page's tab moves into view.
  const nav = useRef<HTMLUListElement>(null)
  useEffect(() => { const ul = nav.current, li = ul?.querySelector<HTMLElement>('[aria-current]')?.parentElement; if (ul && li) ul.scrollTo({ left: li.offsetLeft - ul.offsetLeft - (ul.clientWidth - li.offsetWidth) / 2 }) }, [route.section])
  const setDuel = (a: string, b: string) => { choose(a); go({ section: 'duel', a, b }) }

  const crewNation = route.section === 'lineup' && route.a && route.a in NATIONS ? route.a : vehicle.nation
  const art = data.art.tanks[vehicle.id] ?? { file: `/art/tanks/${vehicle.id}.webp`, box: [0, 0, 1, 1] as [number, number, number, number] }
  return (
    <>
      <Paint nation={other?.now?.nation ?? crewNation} />
      <div className="frame">
        <nav className={route.section === 'maps' ? 'nav ops' : 'nav'} aria-label="Sections">
          <a className="brand" href="#/aim">Gunlay</a>
          <ul ref={nav}>{NAV.map(([s, label]) => (
            <li key={s}><a href={`#/${s}`} aria-current={route.section === s ? 'page' : undefined} onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); go({ section: s }) }}>{label}</a></li>
          ))}</ul>
        </nav>
        <Fault at={`${route.section}/${route.a ?? ''}/${route.b ?? ''}`}>
        {route.section === 'aim' && <Aim data={data} setup={setup} setSetup={setSetup} art={art} foe={foe} onFoe={() => { setForFoe(true); setGarage(true) }} onGarage={() => { setForFoe(false); setGarage(true) }} onStep={step} onOpen={() => go({ section: 'tanks', a: vehicle.id })} />}
        {route.section === 'tanks' && <Tanks data={data} vehicle={vehicle} entries={tanks} art={art} onStep={stepTank} onGarage={() => setGarage(true)}
          onAim={(gun = 0, shell = '') => { setSetup((s) => ({ ...s, gun, shell })); go({ section: 'aim' }) }} onDuel={(foe) => go({ section: 'duel', a: vehicle.id, b: foe })} />}
        {route.section === 'air' && plane && <Air planes={planes ?? []} plane={plane} entries={airEntries} art={data.art.air[plane.id]} onStep={stepOther} onGarage={() => setGarage(true)} onOpen={openOther} />}
        {route.section === 'ships' && ship && <Ships ship={ship} entries={shipEntries} art={data.art.ships[ship.id]} onStep={stepOther} onGarage={() => setGarage(true)} onOpen={openOther} />}
        {((route.section === 'air' && !plane) || (route.section === 'ships' && !ship)) && <main className="soon"><p>{(route.section === 'air' ? planes : ships) === null ? 'This didn’t load. Reload the page to try again.' : 'Loading'}</p></main>}
        <Suspense fallback={<main className="soon"><p>Loading</p></main>}>
          {route.section === 'duel' && <Duel data={data} me={vehicle} foe={foe} onPick={(who) => { setForFoe(who === 'foe'); setGarage(true) }} onSwap={() => setDuel(foe.id, vehicle.id)} onAim={() => go({ section: 'aim' })} />}
          {route.section === 'lineup' && <Lineup data={data} nation={crewNation} ids={route.a ? (route.b?.split('+').filter(Boolean) ?? []) : [vehicle.id]} onChange={(a, ids) => go({ section: 'lineup', a, b: ids.join('+') })} onDuel={setDuel} />}
          {route.section === 'maps' && <Maps data={data} group={route.a} id={route.b} onOpen={(a, b) => go({ section: 'maps', a, b })} onAim={(map, layout) => { setSetup((s) => complete({ ...s, map, layout, from: null, to: null }, data)); go({ section: 'aim' }) }} />}
          {route.section === 'guides' && <Guides id={route.a} vehicle={vehicle} onOpen={(a) => go(a ? { section: 'guides', a } : { section: 'guides' })} />}
        </Suspense>
        </Fault>
        {route.section !== 'aim' && route.section !== 'maps' && <footer className="colophon"><span>Unofficial fan project. War Thunder and its vehicle pictures belong to Gaijin Entertainment.</span><Credits /></footer>}
      </div>
      <Sheet open={garage} title={forFoe && (route.section === 'aim' || route.section === 'duel') ? 'Choose the target' : 'Choose a vehicle'} wide onClose={() => setGarage(false)}>
        {other?.now
          ? <Garage entries={other.entries} current={other.now.id} classes={other.classes} onPick={(e) => { setGarage(false); openOther(e.id) }} />
          : <Garage entries={tanks} current={forFoe && (route.section === 'duel' || route.section === 'aim') ? foe.id : vehicle.id} classes={CLASSES} onPick={(e) => { setGarage(false); if (route.section === 'duel') { if (forFoe) setDuel(vehicle.id, e.id); else setDuel(e.id, foe.id) } else if (route.section === 'tanks') openTank(e.id); else if (route.section === 'aim' && forFoe) setMark(e.id); else choose(e.id) }} />}
      </Sheet>
    </>
  )
}
