import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { DuelData } from '../src/duel/engine'
import { sightFile, sightPath } from '../src/engine/sightFile'
import { APHE_LIMIT, blastPen, overpressure, platesOf, strike } from '../src/engine/strike'
import type { Shell, Vehicle, Weapon } from '../src/types'

const read = (f: string) => JSON.parse(readFileSync(new URL(`../public/data/${f}.json`, import.meta.url), 'utf8'))
const vehicles: Vehicle[] = read('vehicles')
const weapons: Record<string, Weapon> = Object.fromEntries((read('weapons') as Weapon[]).map((w) => [w.id, w]))
const data: DuelData = { weapons, stats: read('tank-stats'), armour: read('armour') }
const tank = (id: string) => vehicles.find((v) => v.id === id)!
const shell = (id: string, find: (s: Shell) => boolean) => tank(id).guns.flatMap((g) => weapons[g.weapon]!.shells.filter((s) => g.shells.includes(s.id))).find(find)!
const shoot = (s: Shell, target: string, zone: 'hullFront' | 'hullSide' | 'turretFront' | 'roof', angle = 0, range = 500) => {
  const { plates, armour } = platesOf(tank(target), data)
  const hit = strike(s, range, zone, angle, plates, armour)
  return { ...hit, pressure: overpressure(s, zone, hit, armour) }
}
const tiger = 'germ_pzkpfw_vi_ausf_h1_tiger'
const pzgr39 = shell(tiger, (s) => s.name === 'PzGr 39')

describe('strike', () => {
  it('the 88 goes through a Tiger square on, and skips off its side at a steep angle', () => {
    expect(shoot(pzgr39, tiger, 'hullFront', 0, 300).outcome).toBe('pen')
    expect(shoot(pzgr39, tiger, 'hullSide', 0).outcome).toBe('pen')
    expect(shoot(pzgr39, tiger, 'hullSide', 72).outcome).toBe('bounce')
  })
  it('more angle never makes a plate easier', () => {
    const rank = { pen: 3, maybe: 2, no: 1, bounce: 1, unknown: 0 }
    for (const s of [pzgr39, shell('ussr_t_80u', (x) => x.kind === 'APFSDS'), shell('ussr_t_80u', (x) => x.kind === 'HEATFS')])
      for (const t of [tiger, 'ussr_t_80u', 'us_m1_abrams']) for (const z of ['hullFront', 'hullSide', 'turretFront'] as const) {
        const got = [0, 15, 30, 45, 60, 75].map((a) => rank[shoot(s, t, z, a).outcome])
        expect([...got].sort((a, b) => b - a), `${s.name} ${t} ${z}`).toEqual(got)
      }
  })
  it('never promises a number it has no data for', () => {
    const smoke = Object.values(weapons).flatMap((w) => w.shells).find((s) => s.kind === 'SMOKE')!
    expect(shoot(smoke, tiger, 'hullFront').outcome).toBe('unknown')
  })
})

describe('overpressure', () => {
  it('reads the game table', () => {
    expect(blastPen(0)).toBe(0)
    expect(blastPen(2)).toBe(25)
    expect(blastPen(4)).toBeCloseTo(37.5)
    expect(blastPen(1e6)).toBe(365)
  })
  it('needs 170 g inside a shell that bursts after going through', () => {
    expect(pzgr39.tnt).toBeLessThan(APHE_LIMIT)
    expect(shoot(pzgr39, tiger, 'hullSide').pressure.result).toBe('no')
    const big = shell('ussr_is_2_1944', (s) => s.kind === 'APHE' && (s.tnt ?? 0) >= APHE_LIMIT) ?? shell('ussr_isu_152', (s) => s.kind === 'APHE')
    expect(big.tnt).toBeGreaterThanOrEqual(APHE_LIMIT)
    expect(shoot(big, 'germ_pzkpfw_iv_ausf_h', 'hullSide', 0, 100).pressure.result).toBe('yes')
  })
  it('a dart never does it, a 152 mm howitzer round on a thin roof does', () => {
    expect(shoot(shell('ussr_t_80u', (s) => s.kind === 'APFSDS'), tiger, 'hullSide').pressure.result).toBe('no')
    const he = shell('ussr_isu_152', (s) => s.kind === 'HE')
    expect(shoot(he, tiger, 'hullFront').pressure.result).toBe('roof')
  })
  it('gives an answer for every round against every kind of plate', () => {
    for (const w of Object.values(weapons)) for (const s of w.shells) for (const z of ['hullFront', 'roof'] as const) {
      const r = shoot(s, 'ussr_t_80u', z)
      expect(r.pressure.why.includes('NaN') || r.pressure.why.includes('Infinity'), s.id).toBe(false)
    }
  })
})

describe('sight file', () => {
  const every = vehicles.flatMap((v) => v.guns.filter((g) => g.role === 'main').flatMap((g) => weapons[g.weapon]?.shells.filter((s) => g.shells.includes(s.id) && !s.guided).map((s) => ({ v, s })) ?? []))
  it('is a balanced, plain-text file for every tank and round', () => {
    for (const { v, s } of every) {
      const t = sightFile(v, s)
      expect(t.split('{').length, s.id).toBe(t.split('}').length)
      expect(/^[\x0a\x20-\x7e]*$/.test(t), `${v.id} ${s.id}`).toBe(true)
      expect(t).not.toMatch(/NaN|undefined|Infinity/)
      expect(sightPath(v, s).file).toMatch(/^gunlay_[a-z0-9_]+\.blk$/)
    }
  })
  it('names the vehicle, the round type and its speed', () => {
    const t = sightFile(tank(tiger), pzgr39)
    expect(t).toContain(`${tiger}:b = yes`)
    expect(t).toContain(`bulletType:t = "${pzgr39.rawType}"`)
    expect(t).toContain('speed:r = 773.0')
    expect(t).toContain('distance:p3 = 800, 8, 0.005')
  })
})
