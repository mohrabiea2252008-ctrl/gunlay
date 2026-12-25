import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { elevationForSight, fire, rangeTable, solve } from '../src/engine'
import { sightToSet } from '../src/ui/sight'
import type { Vehicle, Weapon } from '../src/types'

const read = (f: string) => JSON.parse(readFileSync(`public/data/${f}.json`, 'utf8'))
const vehicles: Vehicle[] = read('vehicles')
const raw = read('weapons')
const weapons: Weapon[] = Array.isArray(raw) ? raw : Object.values(raw)

describe('every shell in the game', () => {
  const shells = weapons.flatMap((w) => w.shells.map((s) => ({ w, s })))

  it('gives a finite answer, and hits when the sight is matched', () => {
    const bad: string[] = []
    const tally: Record<string, number> = {}
    for (const { w, s } of shells) {
      if (s.guided) { tally.guided = (tally.guided ?? 0) + 1; continue }
      for (const range of [150, 800, 2000]) for (const dh of [0, 25]) {
        const q = solve(s, { range, dh })
        const key = `${range} m ${q.status}`
        tally[key] = (tally[key] ?? 0) + 1
        if (q.status !== 'ok') continue
        // Same rule as the interface: a sight setting, or the elevation itself when no setting works.
        const sight = sightToSet(s, q, range, dh, 2.4)
        if (sight === null) tally.byAngle = (tally.byAngle ?? 0) + 1
        const angle = sight === null ? (q.low ?? q.high)!.elevationDeg : elevationForSight(s, sight, q.lineOfSightDeg)
        const shot = fire(s, { gunElevationDeg: angle, range, dh, targetHeight: 2.4 })
        if (shot.outcome !== 'hit') bad.push(`${w.id}/${s.id} ${range}/${dh} sight ${sight}: ${shot.outcome} by ${shot.missVertical.toFixed(2)} m`)
      }
    }
    console.log(tally, 'misses', bad.length, bad.slice(0, 12))
    expect(bad.length).toBe(0)
  }, 60000)

  it('has a range table for every unguided shell', () => {
    for (const { s } of shells) if (!s.guided) for (const r of rangeTable(s, 4000, 400)) expect(Number.isFinite(r.mil) && Number.isFinite(r.tof), s.id).toBe(true)
  }, 60000)
})

it('every vehicle can fire something', () => {
  const byId = new Map(weapons.map((w) => [w.id, w]))
  const mute = vehicles.filter((v) => !v.guns.some((g) => byId.get(g.weapon)?.shells.some((s) => g.shells.includes(s.id))))
  expect(mute.map((v) => v.id)).toEqual([])
})
