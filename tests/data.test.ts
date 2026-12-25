import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Shell, Vehicle, Weapon } from '../src/types'

const read = <T>(f: string) => JSON.parse(readFileSync(new URL(`../public/data/${f}`, import.meta.url), 'utf8')) as T
const vehicles = read<Vehicle[]>('vehicles.json')
const weapons = read<Weapon[]>('weapons.json')
const byId = new Map(weapons.map((w) => [w.id, w]))
const rounds = weapons.flatMap((w) => w.shells.map((s) => ({ w, s, at: `${w.id}/${s.id}` })))

/** Fire-control vehicles. Their missiles sit on a separate launcher vehicle, so there is nothing to aim. */
const NO_GUN = [
  'us_sl_amraam_fcs', 'us_nasams_fcs', 'germ_iris_slm_fcs', 'ussr_buk_m3_fcs', 'uk_sky_sabre_fcs',
  'jp_type_81_tansam_fcs', 'jp_type_03_chusam_fcs', 'it_samp_t_fcs', 'fr_samp_t_fcs', 'sw_nasams_fcs',
]

const valid = (s: Shell) => s.mass > 0 && s.cx > 0 && s.caliber > 0 && s.dragCaliber > 0 && (s.v0 > 0 || (s.rocket?.thrust ?? 0) > 0)

describe('vehicles', () => {
  it('covers all ten nations with unique ids and names', () => {
    expect([...new Set(vehicles.map((v) => v.nation))].sort()).toEqual(
      ['britain', 'china', 'france', 'germany', 'israel', 'italy', 'japan', 'sweden', 'usa', 'ussr'])
    expect(vehicles.length).toBeGreaterThan(1200)
    expect(new Set(vehicles.map((v) => v.id)).size).toBe(vehicles.length)
    expect(new Set(vehicles.map((v) => `${v.nation}|${v.name}`)).size).toBe(vehicles.length)
  })

  it('gives every vehicle a gun with a valid shell, and leaves out only the known exceptions', () => {
    const bad = vehicles.filter((v) => !v.guns.some((g) => byId.get(g.weapon)?.shells.some((s) => g.shells.includes(s.id) && valid(s))))
    expect(bad.map((v) => v.id)).toEqual([])
    expect(vehicles.filter((v) => !v.guns.some((g) => g.role === 'main')).map((v) => v.id)).toEqual([])
    expect(vehicles.filter((v) => NO_GUN.includes(v.id))).toEqual([])
  })

  it('resolves every weapon and shell reference, with none unused', () => {
    const used = new Set<string>()
    const broken: string[] = []
    for (const v of vehicles) for (const g of v.guns) {
      const ids = new Set(byId.get(g.weapon)?.shells.map((s) => s.id))
      if (!g.shells.length) broken.push(`${v.id}/${g.weapon} has no shells`)
      for (const s of g.shells) ids.has(s) ? used.add(`${g.weapon}/${s}`) : broken.push(`${v.id}/${g.weapon}/${s}`)
    }
    expect(broken).toEqual([])
    expect(rounds.filter((r) => !used.has(r.at)).map((r) => r.at)).toEqual([])
  })

  it('has sane ranks, battle ratings and elevation limits', () => {
    const bad = vehicles.filter((v) => !(v.rank >= 1) || Object.values(v.br).some((b) => !(b >= 1 && b < 16))
      || v.guns.some((g) => !(g.pitch[0] <= g.pitch[1] && g.pitch[0] >= -90 && g.pitch[1] <= 90)))
    expect(bad.map((v) => v.id)).toEqual([])
  })
})

describe('weapons', () => {
  it('has unique weapon and shell ids', () => {
    expect(byId.size).toBe(weapons.length)
    expect(new Set(rounds.map((r) => r.at)).size).toBe(rounds.length)
  })

  it('has no NaN, zero mass or zero velocity', () => {
    // JSON turns NaN into null, so any null other than maxDistance is a failure.
    const nulls = (x: unknown): boolean => x === null || (typeof x === 'object' && Object.entries(x as object).some(([k, v]) => k !== 'maxDistance' && nulls(v)))
    expect(weapons.filter(nulls).map((w) => w.id)).toEqual([])
    expect(rounds.filter((r) => !valid(r.s)).map((r) => r.at)).toEqual([])
    // Only rail-launched rockets may start from rest.
    expect(rounds.filter((r) => !(r.s.v0 > 0) && !r.s.rocket).map((r) => r.at)).toEqual([])
  })

  it('has ordered, positive penetration tables', () => {
    const bad = rounds.filter(({ s }) => s.pen && (!s.pen.length || s.pen.some(([d, p], i) => !(d >= 0 && p >= 0) || (i > 0 && d <= s.pen![i - 1]![0]))))
    expect(bad.map((r) => r.at)).toEqual([])
  })

  it('shows readable names: no raw ids, badges or control characters', () => {
    const names = [...vehicles.map((v) => v.name), ...weapons.map((w) => w.name), ...rounds.map((r) => r.s.name)]
    expect(names.filter((n) => !n.trim() || /_|[\u0000-\u001f\u2400-\u243f\u2500-\u25ff\ue000-\uf8ff]/.test(n))).toEqual([])
  })

  it('stays under 1.5 MB per file', () => {
    for (const f of ['vehicles.json', 'weapons.json']) expect(readFileSync(new URL(`../public/data/${f}`, import.meta.url)).length).toBeLessThan(1.5e6)
  })
})

/** Muzzle velocity, mass and drag calibre copied from the game's weapon files. */
const KNOWN: [vehicle: string, shell: string, kind: Shell['kind'], v0: number, mass: number, drag: number][] = [
  ['germ_pzkpfw_vi_ausf_h1_tiger', 'PzGr 39', 'APHE', 773, 10.2, 0.088],
  ['ussr_t_34_85_zis_53', 'BR-365K', 'APHE', 792, 9.2, 0.085],
  ['us_m4_sherman', 'M61 shot', 'APHE', 618, 6.79, 0.075],
  ['us_m1a2_abrams', 'M829A2', 'APFSDS', 1680, 4.921, 0.022],
  ['germ_leopard_2a6', 'DM53', 'APFSDS', 1750, 5, 0.023],
  ['ussr_t_80bvm', '3BM60', 'APFSDS', 1660, 5.12, 0.022],
  ['uk_challenger_ii', 'L27A1', 'APFSDS', 1650, 4.3, 0.025],
  ['jp_type_90', 'JM33', 'APFSDS', 1640, 4.3, 0.025],
  ['fr_leclerc_s1', 'OFL 120 F1', 'APFSDS', 1790, 4, 0.022],
  ['it_c1_ariete', 'DM53', 'APFSDS', 1670, 5, 0.023],
  ['sw_strv_103c', 'slpprj m/80', 'APFSDS', 1455, 4.2, 0.033],
  ['il_merkava_mk_4b', 'M338', 'APFSDS', 1680, 5.058, 0.023],
  ['cn_ztz_99a', 'DTC10-125', 'APFSDS', 1770, 4.85, 0.0235],
]

const shellOf = (vehicle: string, name: string) => {
  const g = vehicles.find((v) => v.id === vehicle)?.guns.find((x) => x.role === 'main')
  return byId.get(g?.weapon ?? '')?.shells.find((s) => s.name === name && g!.shells.includes(s.id))
}

describe('known rounds match the game files', () => {
  it.each(KNOWN)('%s %s', (vehicle, name, kind, v0, mass, drag) => {
    expect(shellOf(vehicle, name)).toMatchObject({ kind, v0, mass, dragCaliber: drag })
  })

  /** Penetration published on the War Thunder wiki at 100, 500, 1000, 1500 and 2000 m. */
  it.each([
    ['germ_pzkpfw_vi_ausf_h1_tiger', 'PzGr 39', [162, 151, 139, 127, 117]],
    ['us_m1a2_abrams', 'M829', [468, 463, 457, 451, 444]],
    ['uk_challenger_ii', 'L27A1', [563, 558, 552, 546, 539]],
    ['ussr_t_80bvm', '3OF26', [42]],
  ] as [string, string, number[]][])('%s %s penetration agrees with the wiki', (vehicle, name, wiki) => {
    const pen = shellOf(vehicle, name)!.pen!
    const got = wiki.length === 1 ? [pen[0]![1]] : [100, 500, 1000, 1500, 2000].map((d) => pen.find((p) => p[0] === d)![1])
    got.forEach((p, i) => expect(Math.abs(p - wiki[i]!)).toBeLessThanOrEqual(1))
  })
})

// Runs only where a datamine checkout is at hand: WT_DATA=<folder> npx vitest run tests/data.test.ts
const src = process.env.WT_DATA
describe.skipIf(!src || !existsSync(src))('against the source checkout', () => {
  it('finds every known round in the weapon file with the same velocity and mass', () => {
    const dir = `${src}/aces.vromfs.bin_u/gamedata/weapons/groundmodels_weapons`
    for (const [vehicle, name, , v0, mass] of KNOWN) {
      const g = vehicles.find((v) => v.id === vehicle)!.guns.find((x) => x.role === 'main')!
      const s = shellOf(vehicle, name)!
      const found: { speed: number; mass: number }[] = []
      const walk = (o: unknown): void => {
        if (!o || typeof o !== 'object') return
        const b = o as { bulletType?: string; speed?: number; mass?: number }
        if (b.bulletType === s.rawType && b.speed && b.mass) found.push({ speed: b.speed, mass: b.mass })
        Object.values(o).forEach(walk)
      }
      walk(JSON.parse(readFileSync(`${dir}/${g.weapon}.blkx`, 'utf8')))
      expect(found, `${vehicle} ${name}`).toContainEqual({ speed: v0, mass })
    }
  })
})
