import { ChevronLeft, ChevronRight, Download, Table2 } from 'lucide-react'
import { type Dispatch, type SetStateAction, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { type GameData, type HeightAt, loadBuildings, loadHeight, loadRocks } from '../data/load'
import { elevationForSight, fire, MIL, penAt, rangeTable, type ShotResult, solve } from '../engine'
import type { BattleMap, Shell, Vehicle, VehicleGun } from '../types'
import type { Armour, Art, MapVersion, TankStats } from '../types2'
import type { Zone } from '../duel/engine'
import { sightFile, sightPath } from '../engine/sightFile'
import { useJson } from '../data/more'
import { Drum } from './Drum'
import { battleGrid, bearing, distance, fixed, gridRef, m, n0, type Point, signed, wind } from './geo'
import { Gunsight } from './Gunsight'
import { Impact } from './Impact'
import { MapView, type Tool } from './MapView'
import { sightToSet } from './sight'
import { useProgress, useTween } from './motion'
import { NATIONS } from './Garage'
import { className } from '../content/classes'
import { MapPicker, Sheet } from './Picker'
import { Profile } from './Profile'
import { recoil } from '../fx'
import { Rack } from './Rack'
import { useFx } from './useFx'
import { Ratings } from './Ratings'
import { Roll, Stage } from './Stage'
import { Weakspots } from './Weakspots'

/** Muzzle height above the ground. The game files do not state it per vehicle in a usable form. */
const MUZZLE = 2
const TARGETS = [
  { h: 1.6, label: 'Turret only' },
  { h: 2.4, label: 'Tank' },
  { h: 3, label: 'Tall vehicle' },
]

export interface Setup { map: string; /** Which version of the map, where it has a big and a small one. */ layout?: string | undefined; vehicle: string; gun: number; shell: string; from: Point | null; to: Point | null; sight: number }

const usable = (v: Vehicle, data: GameData) => v.guns.filter((g) => data.weapons[g.weapon] && g.shells.length)

interface Props {
  data: GameData
  setup: Setup
  setSetup: Dispatch<SetStateAction<Setup>>
  art: Art | undefined
  onGarage: () => void
  onStep: (d: 1 | -1) => void
  onOpen: () => void
  foe: Vehicle
  onFoe: () => void
}

const along = (x: number, a: Point, deg: number): Point => [a[0] + Math.sin((deg * Math.PI) / 180) * x, a[1] + Math.cos((deg * Math.PI) / 180) * x]

export function Aim({ data, setup, setSetup, art, onGarage, onStep, onOpen, foe, onFoe }: Props) {
  const hull = useRef<HTMLDivElement>(null)
  const { canvas, fx } = useFx()
  const project = useRef<((q: Point) => { x: number; y: number }) | null>(null)
  const [tool, setTool] = useState<Tool>('target')
  const [sheet, setSheet] = useState<'map' | 'table' | 'weak' | 'sight' | null>(null)
  const [plate, setPlate] = useState<Zone>('hullFront')
  const [angle, setAngle] = useState(0)
  const [targetHeight, setTargetHeight] = useState(2.4)
  const [manualRise, setManualRise] = useState<number | null>(null)
  const [bare, setBare] = useState<HeightAt | null>(null)
  /** Height of the rocks and cliffs that stand on the terrain. They count as ground, since vehicles drive and hide on them. */
  const [rock, setRock] = useState<HeightAt | null>(null)
  /** Height of the building at a point, 0 where there is none. Undefined while loading, null when this map has no building data. */
  const [house, setHouse] = useState<HeightAt | null | undefined>(undefined)
  const [shot, setShot] = useState<{ n: number; result: ShotResult; from: Point; turn: number } | null>(null)

  const layouts = useJson<Record<string, MapVersion[]>>('/data/layouts.json')
  const versions = layouts?.[setup.map] ?? []
  const version = versions.find((v) => v.key === setup.layout) ?? versions[0]
  // The squares are the ones the game shows, so they depend on the version.
  const map = useMemo(() => { const x = data.maps.find((q) => q.id === setup.map) as BattleMap; return version ? { ...x, grid: battleGrid(version) } : x }, [data.maps, setup.map, version])
  const vehicle = data.vehicles.find((v) => v.id === setup.vehicle) ?? (data.vehicles[0] as Vehicle)
  const guns = usable(vehicle, data)
  const gun = (guns[setup.gun] ?? guns[0]) as VehicleGun
  const weapon = data.weapons[gun.weapon]!
  const shells = weapon.shells.filter((s) => gun.shells.includes(s.id))
  const shell = (shells.find((s) => s.id === setup.shell) ?? shells[0]) as Shell
  const { from, to, sight } = setup
  const everyStat = useJson<Record<string, TankStats>>('/data/tank-stats.json')
  const everyPlate = useJson<Record<string, Armour>>('/data/armour.json')
  const stats = everyStat?.[vehicle.id]
  const armoury = useMemo(() => (everyStat && everyPlate ? { weapons: data.weapons, stats: everyStat, armour: everyPlate } : null), [data.weapons, everyStat, everyPlate])
  const why = Object.fromEntries((stats?.best ?? []).filter((b) => vehicle.guns[b.gun] === gun).map((b) => [b.shell, b.why]))
  const change = (patch: Partial<Setup>) => { setSetup((s) => ({ ...s, ...patch })); setShot(null) }
  useEffect(() => { setShot(null) }, [vehicle.id])

  useEffect(() => {
    const t = setTimeout(() => {
      const q = new URLSearchParams({ map: map.id, vehicle: vehicle.id, gun: String(setup.gun), shell: shell.id, sight: String(sight) })
      if (from) q.set('from', from.map(Math.round).join())
      if (to) q.set('to', to.map(Math.round).join())
      history.replaceState(null, '', `#${q}`)
    }, 300)
    return () => clearTimeout(t)
  }, [map.id, vehicle.id, setup.gun, shell.id, sight, from, to])

  useEffect(() => {
    setBare(null)
    if (!map.height) return
    let live = true
    loadHeight(map.height).then((f) => { if (live) setBare(() => f) }, () => {})
    return () => { live = false }
  }, [map])

  useEffect(() => {
    setHouse(undefined)
    setRock(null)
    let live = true
    Promise.all([loadBuildings(map), loadRocks(map)]).then(([h, r]) => { if (live) { setHouse(() => h); setRock(() => r) } }, () => { if (live) setHouse(null) })
    return () => { live = false }
  }, [map])
  const heightAt = useMemo<HeightAt | null>(() => (bare && rock ? (x, z) => bare(x, z) + rock(x, z) : bare), [bare, rock])

  const range = from && to ? distance(from, to) : null
  const turn = from && to ? bearing(from, to) : 0
  // One winter map's height data stops short of its east edge. Outside it the height is unknown, not zero.
  const known = (q: Point) => !!map.height && q.every((v, i) => v >= map.height!.sw[i]! && v <= map.height!.ne[i]!)
  const surveyed = heightAt !== null && from !== null && to !== null && known(from) && known(to)
  const autoRise = surveyed ? heightAt(...to) - heightAt(...from) : null
  const rise = manualRise ?? autoRise ?? 0
  const dh = rise + targetHeight / 2 - MUZZLE

  const ground = useMemo(() => {
    if (!surveyed || !heightAt || !from || !to || manualRise !== null) return null
    const base = heightAt(...from) + MUZZLE
    const [sin, cos] = [Math.sin((turn * Math.PI) / 180), Math.cos((turn * Math.PI) / 180)]
    return (x: number) => heightAt(from[0] + sin * x, from[1] + cos * x) - base
  }, [surveyed, heightAt, from, to, turn, manualRise])

  /** Height of the house under the line of fire, and the ground with those houses standing on it. */
  const houses = useMemo(() => {
    if (!house || !from || !to || !range) return null
    const [sin, cos] = [Math.sin((turn * Math.PI) / 180), Math.cos((turn * Math.PI) / 180)]
    return (x: number) => house(from[0] + sin * x, from[1] + cos * x)
  }, [house, from, to, range, turn])
  const solid = useMemo(() => {
    if (!houses || !range) return ground
    const floor = ground ?? ((x: number) => (x < range ? (dh * x) / range : dh) - targetHeight / 2)
    return (x: number) => floor(x) + houses(x)
  }, [houses, ground, range, dh, targetHeight])
  const struck = (x: number) => {
    if (houses && Math.max(houses(x), houses(x + 0.5)) > 0) return 'a building'
    return rock && from && ground && Math.max(...[x, x + 0.5].map((d) => rock(...along(d, from, turn)))) > 0 ? 'a rock' : 'the ground'
  }
  const inside = house && (from && house(...from) > 0 ? 'gun' : to && house(...to) > 0 ? 'target' : null)

  const solution = useMemo(() => (range && range >= 1 ? solve(shell, { range, dh, pitch: gun.pitch }) : null), [shell, range, dh, gun])
  const needed = useMemo(() => (solution && range ? sightToSet(shell, solution, range, dh, targetHeight) : null), [shell, solution, range, dh, targetHeight])
  const best = solution?.low ?? solution?.high
  const solved = solution?.status === 'ok' && best && !shell.guided
  // Some steep shots have no sight setting. Those are laid, and fired, by elevation.
  const byAngle = solved && needed === null
  const elevation = byAngle ? best.elevationDeg : solution ? elevationForSight(shell, sight, solution.lineOfSightDeg) : 0
  const preview = useMemo(
    () => (range && solution && !shell.guided ? fire(shell, { gunElevationDeg: elevation, range, dh, targetHeight, terrain: solid ?? undefined }) : null),
    [shell, elevation, range, dh, targetHeight, solid, solution],
  )

  // Would the right setting still strike the ground? Then no change of sight helps, and the advice has to say so.
  const obstacle = useMemo(() => {
    if (!solved || !range || !solid) return null
    const angle = needed === null ? best.elevationDeg : elevationForSight(shell, needed, solution.lineOfSightDeg)
    const r = fire(shell, { gunElevationDeg: angle, range, dh, targetHeight, terrain: solid })
    return r.outcome === 'blocked' ? r.impact.x : null
  }, [solved, best, needed, shell, solution, range, dh, targetHeight, solid])

  // Terrain samples sit 2 to 8 m apart and can read a crest slightly low, so a thin margin is worth a warning.
  const graze = useMemo(() => {
    if (!solid || !range || preview?.outcome !== 'hit') return null
    const low = preview.trajectory.points
      .filter((q) => q.x > range * 0.05 && q.x < range * 0.9)
      .reduce((a, q) => { const gap = q.y - solid(q.x); return gap < a.gap ? { gap, x: q.x } : a }, { gap: Infinity, x: 0 })
    return low.gap < 1 ? low : null
  }, [solid, range, preview])

  const shownNeed = useTween(needed ?? 0)
  const drumMax = Math.max(Math.ceil(Math.max(Math.min(solution?.maxRange ?? 4000, 4000), needed ?? 0) / 500) * 500 + 500, 1500)

  const flightMs = shot ? Math.min(Math.max(shot.result.impact.t * 1000, 500), 4000) : 500
  const p = useProgress(shot?.n ?? null, flightMs)
  const flying = shot !== null && p < 1
  const time = flying ? p * shot.result.impact.t : null
  const at = flying ? shot.result.trajectory.points.findLast((q) => q.t <= (time as number))?.x ?? 0 : shot?.result.impact.x ?? 0

  /** A missile flies along the line of sight, so anything standing in that line stops it. */
  const screened = useMemo(() => {
    if (!shell.guided || !solid || !range) return null
    for (let x = 4; x < range - 3; x += 1) if (solid(x) >= (dh * x) / range) return x
    return null
  }, [shell, solid, range, dh])

  const verdict = ((): { head: string; note: string; tone?: 'good' | 'bad' } => {
    if (!from) return { head: 'Place your gun', note: 'Click the map where your vehicle stands' }
    if (!to) return { head: 'Place the target', note: 'Click the map where the enemy stands' }
    if (!solution || !range) return { head: 'Move the target', note: 'It’s on top of your gun' }
    if (inside) return { head: `Move the ${inside}`, note: `It stands inside a building`, tone: 'bad' }
    if (shell.guided) {
      if (screened !== null && range <= (shell.maxDistance ?? Infinity)) return { head: 'You have no clear line', note: `There’s ${struck(screened).replace('the ground', 'higher ground')} in the way at ${m(screened)}`, tone: 'bad' }
      return range > (shell.maxDistance ?? Infinity)
        ? { head: 'Out of range', note: `This missile flies ${m(shell.maxDistance as number)} at most`, tone: 'bad' }
        : { head: 'Hold the crosshair on target', note: 'This missile is guided, so it needs no sight setting' }
    }
    if (solution.status === 'out-of-range') return { head: 'Out of range', note: `This shell reaches ${m(solution.maxRange)} at most`, tone: 'bad' }
    if (solution.status === 'gun-limit') return { head: 'The gun can’t reach that angle', note: `It moves from ${fixed(gun.pitch[0], 0)}\u00b0 to ${fixed(gun.pitch[1], 0)}\u00b0`, tone: 'bad' }
    if (obstacle !== null && preview?.outcome !== 'hit') return struck(obstacle) !== 'the ground'
      ? { head: `${struck(obstacle).replace('a', 'A')} is in the way`, note: `At the right setting the round strikes it at ${m(obstacle)}. Move until the line is clear`, tone: 'bad' }
      : { head: 'The ground is in the way', note: `At the right setting the round strikes a rise at ${m(obstacle)}`, tone: 'bad' }
    if (byAngle && preview?.outcome === 'hit') return { head: `Lay the gun at ${signed(best.elevationDeg, 2)}\u00b0`, note: 'This arc is too steep for a sight setting', tone: 'good' }
    if (graze) return { head: 'On target, barely clear', note: `The round clears ${struck(graze.x)} by ${fixed(Math.max(graze.gap, 0), 1)} m at ${m(graze.x)}`, tone: 'good' }
    if (preview?.outcome === 'hit') return { head: 'On target', note: shell.kind === 'ROCKET' ? 'This sight setting should hit. Rocket flight is an estimate' : 'This sight setting will hit', tone: 'good' }
    const step = Math.max(Math.abs((needed ?? sight) - sight), 1)
    const move = (needed ?? sight) >= sight ? `Raise the sight ${m(step)}` : `Lower the sight ${m(step)}`
    if (preview?.outcome === 'blocked') return { head: move, note: `As set, the round strikes ${struck(preview.impact.x)} at ${m(preview.impact.x)}` }
    return { head: move, note: preview?.outcome === 'over' ? `As set, the round passes ${fixed(Math.abs(preview.missVertical), 1)} m above` : `As set, the round falls ${m(Math.abs(preview?.missAlong ?? 0))} short` }
  })()

  const report = shot && !flying ? ({
    hit: `Hit after ${shot.result.impact.t.toFixed(1)} s, at ${n0(shot.result.impact.v)} m/s`,
    short: `Missed, ${m(Math.abs(shot.result.missAlong))} short`,
    over: `Missed, ${fixed(Math.abs(shot.result.missVertical), 1)} m too high`,
    blocked: `Missed, struck ${struck(shot.result.impact.x)} at ${m(shot.result.impact.x)}`,
  })[shot.result.outcome] : ''

  const place = (t: Tool, q: Point) => {
    change(t === 'gun' ? { from: q } : { to: q })
    if (t === 'gun' && !to) setTool('target')
  }
  const shoot = () => {
    if (!preview || !from) return
    setShot((s) => ({ n: (s?.n ?? 0) + 1, result: preview, from, turn }))
    const el = hull.current
    const r = el?.getBoundingClientRect()
    if (!el || !r?.width) return
    const box = art?.box ?? [0.12, 0.1, 0.88, 0.85]
    const tip = art?.muzzle ?? { x: box[2] - 0.03, y: box[1] + 0.12, angle: 4 }
    const calibre = shell.caliber * 1000
    const { shots } = fx()?.muzzle({
      x: r.x + tip.x * r.width, y: r.y + tip.y * r.height, angle: tip.angle, calibre,
      tank: { x: r.x + box[0] * r.width, y: r.y + box[1] * r.height, w: (box[2] - box[0]) * r.width, h: (box[3] - box[1]) * r.height },
      ...(weapon.kind === 'cannon' || weapon.kind === 'mortar' ? { rounds: 1 } : {}),
    }) ?? { shots: [0] }
    const kick = recoil({ calibre, width: r.width * (box[2] - box[0]), shots })
    const picture = el.querySelector<HTMLElement>('img:last-child')
    if (picture && kick.duration) { picture.style.transformOrigin = kick.origin; picture.animate(kick.keyframes(), { duration: kick.duration }) }
  }
  // The strike on the map, when the round gets there.
  useEffect(() => {
    if (!shot || flying) return
    const q = project.current?.(along(shot.result.impact.x, shot.from, shot.turn))
    if (q) fx()?.impact({ ...q, kind: shot.result.outcome === 'hit' ? 'hit' : 'ground', size: Math.min(14 + shell.caliber * 160, 42), angle: 90 - shot.turn })
  }, [shot?.n, flying]) // eslint-disable-line

  const mil = solved ? solution.holdoverMil : 0
  const errorMil = solved && best ? (elevation - best.elevationDeg) * MIL.perDegree : 0
  const pen = range ? penAt(shell, range) : undefined
  const tableFor = useDeferredValue(shell)
  const rows = useMemo(() => (tableFor.guided ? [] : rangeTable(tableFor, 4000, 200)), [tableFor])

  const kindLine = `${className(vehicle)}, ${NATIONS[vehicle.nation] ?? vehicle.nation}`

  return (
    <main className="aim">
      <canvas className="fx" ref={canvas} aria-hidden="true" />
      <section className="post" aria-label="Your vehicle">
        <div className="show">
        <header className="plate">
          <div className="plate-name">
            <Roll as="h1" className={vehicle.name.length > 17 ? 'name long' : 'name'}>{vehicle.name}</Roll>
            <p className="plate-kind"><Roll>{kindLine}</Roll></p>
            <Ratings br={vehicle.br} />
          </div>
        </header>
        <Stage id={vehicle.id} name={vehicle.name} art={art} imageRef={hull} />
        <div className="turn">
          <button type="button" className="icon" aria-label="Previous vehicle" onClick={() => onStep(-1)}><ChevronLeft /></button>
          <button type="button" className="secondary" aria-haspopup="dialog" onClick={onGarage}>Change vehicle</button>
          <button type="button" className="icon" aria-label="Next vehicle" onClick={() => onStep(1)}><ChevronRight /></button>
          <button type="button" className="quiet" onClick={onOpen}>Stats and how to play</button>
        </div>
        </div>
        <div className="post-scroll">

        {guns.length > 1 && (
          <div className="guns" role="radiogroup" aria-label="Weapon">
            {guns.map((g, i) => (
              <label key={`${g.weapon}${i}`} className={g === gun ? 'on' : undefined}>
                <input type="radio" name="gun" checked={g === gun} onChange={() => change({ gun: i, shell: '' })} />{data.weapons[g.weapon]!.name}
              </label>
            ))}
          </div>
        )}
        <Rack shells={shells} chosen={shell} art={data.shellArt} range={range} best={why} onPick={(s) => change({ shell: s.id })} />

        {range !== null && (
          <dl className="readout">
            <div><dt>Range</dt><dd>{m(range)}</dd></div>
            <div><dt>Bearing</dt><dd>{turn.toFixed(1)}° <small>{wind(turn)}</small></dd></div>
            {from && to && gridRef(map, from) && gridRef(map, to) && <div><dt>Grid</dt><dd>{gridRef(map, from)} to {gridRef(map, to)}</dd></div>}
            {solved && best && <>
              <div><dt>Gun elevation</dt><dd>{signed(best.elevationDeg, 2)}°</dd></div>
              <div><dt>Holdover</dt><dd>{fixed(mil, 1)} mil</dd></div>
              <div><dt>Flight time</dt><dd>{best.tof.toFixed(2)} s</dd></div>
              <div><dt>Impact speed</dt><dd>{n0(best.impactV)} m/s</dd></div>
            </>}
            {pen !== undefined && <div><dt>Penetration</dt><dd>{n0(pen)} mm</dd></div>}
          </dl>
        )}

        <div className="pair">
          <label className="field"><span>Target is higher by</span>
            <span className="unit"><input type="number" step="1" min="-500" max="500" value={manualRise ?? Math.round(rise)} onChange={(e) => { setManualRise(e.target.value === '' ? null : Number(e.target.value)); setShot(null) }} />m</span>
            {manualRise !== null && autoRise !== null && <button type="button" className="quiet" onClick={() => setManualRise(null)}>Use {signed(autoRise, 0)} m from the map</button>}
          </label>
          <label className="field"><span>Target size</span>
            <select value={targetHeight} onChange={(e) => { setTargetHeight(Number(e.target.value)); setShot(null) }}>
              {TARGETS.map((t) => <option key={t.h} value={t.h}>{t.label}</option>)}
            </select>
          </label>
        </div>
        
        </div>
        <div className="firing">
        <div className="order" data-tone={verdict.tone}>
          <div className="verdict"><p className="head">{verdict.head}</p><p className="note" role="status" data-hit={(report && shot?.result.outcome === 'hit') || undefined}>{report || verdict.note}</p></div>
          {solved && <Gunsight errorMil={errorMil} range={range as number} targetHeight={targetHeight} milPerDeg={MIL.perDegree} />}
        </div>
        {solved && !byAngle && (
          <div className="drum-block">
            <div className="drum-head"><span>Your sight <output>{m(sight)}</output></span><span className="need">Needed <output className="big">{n0(shownNeed)} m</output></span></div>
            <Drum value={sight} needed={needed} max={drumMax} onChange={(v) => change({ sight: v })} />
          </div>
        )}
        {!shell.guided && (
          <div className={byAngle ? 'actions single' : 'actions'}>
            <button type="button" className="primary" disabled={!preview || flying} onClick={shoot}>{flying ? 'In flight' : 'Fire'}</button>
            {!byAngle && <button type="button" className="secondary" disabled={needed === null || needed === sight} onClick={() => change({ sight: needed as number })}>Match sight</button>}
          </div>
        )}
        <div className="foot">
          {rows.length > 0 && <button type="button" className="quiet" aria-haspopup="dialog" onClick={() => setSheet('table')}><Table2 aria-hidden="true" />Range table</button>}
          {!shell.guided && <button type="button" className="quiet" aria-haspopup="dialog" onClick={() => setSheet('sight')}><Download aria-hidden="true" />Custom sight</button>}
        </div>
        </div>
      </section>

      <section className="field-side" aria-label="Battle map">
        <MapView map={map} gun={from} target={to} tool={tool} onTool={setTool} onPlace={place} willHit={preview?.outcome === 'hit'}
          fall={preview && from && !shot ? along(preview.impact.x, from, turn) : null}
          round={shot ? { at: along(at, shot.from, shot.turn), flying, hit: shot.result.outcome === 'hit' } : null}
          onChoose={() => setSheet('map')} project={project} versions={versions} version={version} onVersion={(layout) => change({ layout })} />
        <div className="below-map">
        {preview && range && <Profile shot={preview} range={range} dh={dh} targetHeight={targetHeight} ground={ground} houses={houses} unknown={house === null} time={time} />}
        {armoury && range !== null && <Impact shell={shell} range={range} target={foe} data={armoury} zone={plate} angle={angle} onZone={setPlate} onAngle={setAngle} onTarget={onFoe} onWeak={() => setSheet('weak')} />}
        </div>
      </section>

      <Sheet open={sheet === 'map'} title="Choose a map" wide onClose={() => setSheet(null)}>
        <MapPicker maps={data.maps} current={map.id} onPick={(x) => { change({ map: x.id, layout: undefined, from: null, to: null }); setManualRise(null); setTool('gun'); setSheet(null) }} />
      </Sheet>
      <Sheet open={sheet === 'weak'} title={`${foe.name} against ${shell.name}`} wide onClose={() => setSheet(null)}>
        {armoury && <Weakspots target={foe} shell={shell} range={range ?? 500} data={armoury} />}
      </Sheet>
      <Sheet open={sheet === 'sight'} title="Custom sight" onClose={() => setSheet(null)}>
        <div className="sight-help">
          <p>Range marks for {shell.name} on the {vehicle.name}, every 200 m, and marks across for leading a moving target.</p>
          <a className="primary" download={sightPath(vehicle, shell).file} href={`data:application/octet-stream;charset=utf-8,${encodeURIComponent(sightFile(vehicle, shell))}`}><Download aria-hidden="true" />Download custom sight (.blk)</a>
          <ol>
            <li>Open <code>Documents\My Games\WarThunder\Saves</code>, then the folder with your player number, then <code>production</code></li>
            <li>Make the folder <code>{sightPath(vehicle, shell).folder}</code> there and put the file in it</li>
            <li>Restart the game. Then Options, Main parameters, Ground vehicle battle settings, Sight settings, and choose it under Reticle</li>
          </ol>
        </div>
      </Sheet>
      <Sheet open={sheet === 'table'} title={`Range table, ${shell.name}`} onClose={() => setSheet(null)}><div className="table">
            <table>
              <thead><tr><th scope="col">Range, m</th><th scope="col">Mil</th><th scope="col">Time, s</th><th scope="col">m/s</th>{rows.some((r) => r.pen !== undefined) && <th scope="col">Pen, mm</th>}</tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.range} className={range && Math.abs(r.range - range) <= 100 ? 'near' : undefined}>
                  <th scope="row">{n0(r.range)}</th><td>{r.mil.toFixed(1)}</td><td>{r.tof.toFixed(2)}</td><td>{n0(r.v)}</td>{r.pen !== undefined && <td>{n0(r.pen)}</td>}
                </tr>))}
              </tbody>
            </table>
      </div></Sheet>
    </main>
  )
}
