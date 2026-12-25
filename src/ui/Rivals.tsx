import { useMemo, useState } from 'react'
import type { GameData } from '../data/load'
import type { DuelData } from '../duel/engine'
import type { Shell, Vehicle } from '../types'
import type { Armour, TankStats } from '../types2'
import { NATIONS } from './Garage'
import { m, n0 } from './geo'
import { Weakspots } from './Weakspots'

const NEAR = [100, 500, 1000, 2000]

/** For each nation, the tank closest in rating that this one is likely to be shot by, with its best round. */
export function rivalsOf(v: Vehicle, vehicles: Vehicle[], stats: Record<string, TankStats>, weapons: GameData['weapons']) {
  const best = new Map<string, { foe: Vehicle; shell: Shell; far: number }>()
  for (const foe of vehicles) {
    if (foe.id === v.id || foe.rare || foe.cls === 'spaa') continue
    const b = stats[foe.id]?.best.find((x) => x.use === 'main')
    const shell = b && weapons[foe.guns[b.gun]?.weapon ?? '']?.shells.find((s) => s.id === b.shell)
    if (!shell) continue
    // A light vehicle only stands in when the nation has nothing heavier near the rating.
    const far = Math.abs(foe.br.rb - v.br.rb) + (foe.cls === 'light' ? 0.5 : 0)
    const old = best.get(foe.nation)
    if (far <= 1.5 && (!old || far < old.far - 0.01)) best.set(foe.nation, { foe, shell, far })
  }
  return [...best.values()].sort((a, b) => Number(a.foe.nation === v.nation) - Number(b.foe.nation === v.nation) || a.far - b.far)
}

/** The weak spots of the tank on this page, against a round it really meets. */
export function Rivals({ vehicle, data, stats, armour }: { vehicle: Vehicle; data: GameData; stats: Record<string, TankStats>; armour: Record<string, Armour> }) {
  const list = useMemo(() => rivalsOf(vehicle, data.vehicles, stats, data.weapons), [vehicle, data, stats])
  const [id, setId] = useState('')
  const [range, setRange] = useState(500)
  const duel = useMemo<DuelData>(() => ({ weapons: data.weapons, stats, armour }), [data, stats, armour])
  const by = list.find((r) => r.foe.id === id) ?? list[0]
  if (!by) return <p className="fine">Nothing near this rating has a round to compare.</p>
  return (
    <Weakspots key={vehicle.id} target={vehicle} shell={by.shell} range={range} data={duel} extra={
      <div className="weak-pick">
        <label><span>Shot by</span><select value={by.foe.id} onChange={(e) => setId(e.target.value)}>{list.map((r) => <option key={r.foe.id} value={r.foe.id}>{r.foe.name}, {NATIONS[r.foe.nation]} {r.foe.br.rb.toFixed(1)}</option>)}</select></label>
        <label><span>Distance</span><select value={range} onChange={(e) => setRange(Number(e.target.value))}>{NEAR.map((d) => <option key={d} value={d}>{m(d)}</option>)}</select></label>
        <p>{by.shell.name}{by.shell.v0 > 0 ? `, ${n0(by.shell.v0)} m/s` : ''}</p>
      </div>} />
  )
}
