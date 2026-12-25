import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { duel, slopeEffect, type DuelData, type Zone } from '../src/duel/engine'
import type { Shell, Vehicle, Weapon } from '../src/types'
import type { DuelPlan } from '../src/types2'

const read = (f: string) => JSON.parse(readFileSync(`public/data/${f}`, 'utf8'))
const vehicles: Vehicle[] = read('vehicles.json')
const weapons: Weapon[] = read('weapons.json')
const data: DuelData = { weapons: Object.fromEntries(weapons.map((w) => [w.id, w])), stats: read('tank-stats.json'), armour: read('armour.json') }
const V = (id: string) => vehicles.find((v) => v.id === id)!
const go = (a: string, b: string, range = 500) => duel(V(a), V(b), range, data)

const NAMES: Record<string, Zone> = {
  'upper front plate': 'hullFront', 'lower front plate': 'hullLower', 'hull side': 'hullSide', 'hull rear': 'hullRear',
  'turret front': 'turretFront', 'gun mantlet': 'mantlet', 'turret side': 'turretSide', 'turret rear': 'turretRear',
}
/** Everything that would be wrong with a plan, whatever the pair. */
function faults(p: DuelPlan): string[] {
  const bad: string[] = []
  const text = [p.headline, ...p.steps, ...p.caveats]
  if (text.some((t) => !t.trim() || /NaN|undefined|null|Infinity|\bmissing\b|—|!/.test(t))) bad.push('text')
  if (p.headline.split(' ').length > 8) bad.push('headline length')
  if (p.steps.length < 3 || p.steps.length > 5) bad.push(`${p.steps.length} steps`)
  if (new Set(p.steps).size !== p.steps.length) bad.push('repeated step')
  for (const side of [p.mine, p.theirs]) for (const z of side.zones) {
    if (!Number.isFinite(z.pen) || !Number.isFinite(z.need) || z.need < 0) bad.push('number')
    if (z.result === 'through' ? z.pen < z.need : z.pen >= z.need) bad.push(`${z.zone} ${z.result} ${z.pen}/${z.need}`)
  }
  const at = (z: Zone) => p.mine.zones.find((r) => r.zone === z)
  if (p.aim && at(p.aim)?.result === 'no') bad.push('aims at a shut zone')
  for (const s of p.steps) for (const [, name] of s.matchAll(/Aim at the ([a-z ]+?)(?::| and)/g)) if (NAMES[name!] !== p.aim) bad.push('text and aim differ')
  if ((p.angle !== null) !== (p.approach === 'angle' || p.approach === 'side-scrape')) bad.push('angle and approach differ')
  if (p.angle !== null && (p.angle < 15 || p.angle > 40)) bad.push('angle')
  if (p.approach === 'close-in' && p.theirs.zones.some((z) => ['hullFront', 'hullLower', 'turretFront', 'mantlet'].includes(z.zone) && z.result !== 'no')) bad.push('pushes into a round that gets through')
  if (p.approach === 'avoid' && p.aim) bad.push('avoid with an aim')
  if (p.approach !== 'avoid' && p.mine.zones.length && !p.aim) bad.push('no aim')
  return bad
}

/** Same draw every run. */
function dice(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

describe('slope', () => {
  const shell = (kind: string, rawType: string, caliber: number) => ({ kind, rawType, caliber }) as Shell
  it('counts nothing square on and more the flatter the hit', () => {
    const ap = shell('APHE', 'apcbc_tank', 0.088)
    expect(slopeEffect(ap, 80, 90)).toBe(1)
    expect(slopeEffect(ap, 80, 45)).toBeGreaterThan(slopeEffect(ap, 80, 60))
    expect(slopeEffect(ap, 80, 20)).toBe(Infinity)
  })
  it('doubles a plate at 60 degrees for shaped charge', () => {
    expect(slopeEffect(shell('HEATFS', 'heat_fs_tank', 0.105), 100, 30)).toBeCloseTo(2, 5)
  })
  it('drops slope at seven calibres per plate, and always for HESH', () => {
    expect(slopeEffect(shell('APHE', 'apcbc_tank', 0.122), 15, 10)).toBe(1)
    expect(slopeEffect(shell('HESH', 'hesh_tank', 0.12), 100, 20)).toBe(1)
  })
})

describe('known pairs', () => {
  it('sends a Tiger round the side of an M1, and an M1 straight at a Tiger', () => {
    const tiger = go('germ_pzkpfw_vi_ausf_h1_tiger', 'us_m1_abrams')
    const m1 = go('us_m1_abrams', 'germ_pzkpfw_vi_ausf_h1_tiger')
    expect(['flank', 'avoid']).toContain(tiger.approach)
    expect(m1.approach).toBe('close-in')
    expect(tiger.mine.zones.find((z) => z.zone === 'hullFront')!.result).toBe('no')
  })
  it('angles a Tiger against a T-34-85, not a modern tank', () => {
    const p = go('germ_pzkpfw_vi_ausf_h1_tiger', 'ussr_t_34_85_zis_53')
    expect(p.angle).toBeGreaterThanOrEqual(20)
    expect(p.angle).toBeLessThanOrEqual(40)
    expect(go('us_m1_abrams', 'ussr_t_80b').angle).toBeNull()
  })
  it('keeps a Panther glacis shut to a 76 mm Sherman', () => {
    expect(go('us_m4a3e8_76w_sherman', 'germ_pzkpfw_v_ausf_g_panther').mine.zones.find((z) => z.zone === 'hullFront')!.result).toBe('no')
  })
})

describe('what players told us', () => {
  const at = (a: string, b: string, r = 500) => go(a, b, r)
  const said = (a: string, b: string, r = 500) => at(a, b, r).steps.join(' ')
  it('never loads APCR when APHE does the job', () => {
    for (const [a, b] of [['us_m4a3e8_76w_sherman', 'germ_pzkpfw_vi_ausf_b_tiger_iih'], ['us_m4a3e2_sherman_jumbo', 'germ_pzkpfw_vi_ausf_h1_tiger'], ['ussr_t_34_85_stp_s53', 'germ_pzkpfw_vi_ausf_b_tiger_iih']] as const) for (const r of [100, 250, 500, 900]) expect(said(a, b, r), `${a} ${b} ${r}`).not.toMatch(/M93|T45|BR-36[57]P/)
  })
  it('a 76 mm Sherman shoots a King Tiger in the side, never in the mantlet', () => {
    for (const r of [100, 250, 500, 900]) expect(at('us_m4a3e8_76w_sherman', 'germ_pzkpfw_vi_ausf_b_tiger_iih', r).aim).toBe('hullSide')
  })
  it('a Sherman does not angle at any range', () => {
    for (const a of ['us_m4a3e2_sherman_jumbo', 'us_m4a3e8_76w_sherman']) for (const r of [100, 500, 900, 1300]) expect(at(a, 'germ_pzkpfw_vi_ausf_h1_tiger', r).approach).not.toMatch(/angle|side-scrape/)
  })
  it('a Sherman does not angle, and knows about the cupola of a Tiger', () => {
    for (const a of ['us_m4a3e2_sherman_jumbo', 'us_m4a3e8_76w_sherman', 'us_m4a1_1942_sherman']) expect(at(a, 'germ_pzkpfw_vi_ausf_h1_tiger').approach).not.toBe('angle')
    expect(said('us_m4a3e2_sherman_jumbo', 'germ_pzkpfw_vi_ausf_h1_tiger')).toMatch(/cupola/)
  })
  it('BR-365 is enough for the side of a King Tiger', () => expect(said('ussr_t_34_85_stp_s53', 'germ_pzkpfw_vi_ausf_b_tiger_iih')).toMatch(/Load BR-365K?\./))
  it('a T-34-85 does not go round an M-51 it gets through from the front', () => expect(at('ussr_t_34_85_stp_s53', 'il_m_51').approach).not.toBe('flank'))
})
describe('every vehicle', () => {
  // 1255 vehicles times 40 foes, split so that a failure names its nation.
  for (const nation of [...new Set(vehicles.map((v) => v.nation))]) {
    it(`${nation}: 40 random foes each, no contradiction`, () => {
      const roll = dice(nation.length * 7919 + nation.charCodeAt(0))
      const wrong: string[] = []
      for (const me of vehicles.filter((v) => v.nation === nation)) {
        for (let i = 0; i < 40; i++) {
          const foe = vehicles[Math.floor(roll() * vehicles.length)]!
          const range = [100, 300, 500, 800, 1200, 2000][Math.floor(roll() * 6)]!
          const f = faults(duel(me, foe, range, data))
          if (f.length) wrong.push(`${me.id} v ${foe.id} at ${range}: ${f.join(', ')}`)
        }
      }
      expect(wrong.slice(0, 5)).toEqual([])
    }, 60_000)
  }
})
