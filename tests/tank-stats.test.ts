import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Vehicle, Weapon } from '../src/types'
import type { Armour, Plate, TankStats } from '../src/types2'

const read = <T>(f: string) => JSON.parse(readFileSync(new URL(`../public/data/${f}`, import.meta.url), 'utf8')) as T
const vehicles = read<Vehicle[]>('vehicles.json')
const weapons = new Map(read<Weapon[]>('weapons.json').map((w) => [w.id, w]))
const stats = read<Record<string, TankStats>>('tank-stats.json')
const armour = read<Record<string, Armour>>('armour.json')
const all = vehicles.map((v) => ({ v, s: stats[v.id]!, a: armour[v.id]! }))
const ids = (rows: { v: Vehicle }[]) => rows.map((r) => r.v.id)

describe('coverage', () => {
  it('has stats and armour for exactly the listed vehicles, rare ones included', () => {
    const listed = vehicles.map((v) => v.id).sort()
    expect(Object.keys(stats).sort()).toEqual(listed)
    expect(Object.keys(armour).sort()).toEqual(listed)
    expect(vehicles.filter((v) => v.rare).length).toBeGreaterThanOrEqual(16)
    for (const id of ['us_m1a1_abrams_yt_cup_2019', 'germ_a7v_event', 'us_amx_13_90']) expect(stats[id], id).toBeDefined()
  })

  it('leaves out jokes, tutorials and dummies', () => {
    expect(vehicles.filter((v) => /football|snowball|animal_version|cat_race|tutorial|dummy|destroyed/.test(v.id)).map((v) => v.id)).toEqual([])
  })
})

describe('stats', () => {
  it('has the basic card values for every vehicle, within sane bounds', () => {
    const off = (x: number | undefined, lo: number, hi: number) => x === undefined || !(x >= lo && x <= hi)
    expect(ids(all.filter(({ s }) => off(s.crew, 1, 20) || off(s.massT, 0.5, 200) || off(s.powerHp, 10, 3000) || off(s.speed, 5, 130) || off(s.reverse, 1, 130)))).toEqual([])
    expect(ids(all.filter(({ s }) => s.reload && !(s.reload[0] >= s.reload[1] && s.reload[1] > 0)))).toEqual([])
    expect(ids(all.filter(({ s }) => [s.thermal, s.smoke].some((x) => typeof x !== 'boolean') || !s.stabilizer))).toEqual([])
  })

  it('has no null, which is what NaN becomes in JSON', () => {
    const nulls = (x: unknown): boolean => x === null || (typeof x === 'object' && Object.values(x as object).some(nulls))
    expect(ids(all.filter(({ s, a }) => nulls(s) || nulls(a)))).toEqual([])
  })

  it('picks only shells the gun can load, at most one per use, and always at least one', () => {
    const bad = all.filter(({ v, s }) => !s.best.length || new Set(s.best.map((b) => `${b.gun}${b.use}`)).size !== s.best.length
      || s.best.some((b) => !v.guns[b.gun]?.shells.includes(b.shell) || !weapons.get(v.guns[b.gun]!.weapon)?.shells.some((x) => x.id === b.shell)))
    expect(ids(bad)).toEqual([])
  })

  it('gives two to four strengths and weaknesses, none on both sides', () => {
    expect(ids(all.filter(({ s }) => [s.strengths, s.weaknesses].some((x) => x.length < 2 || x.length > 4)))).toEqual([])
    const plain = (x: string) => x.replace(/ \(.*/, '')
    expect(ids(all.filter(({ s }) => s.strengths.some((x) => s.weaknesses.map(plain).includes(plain(x)))))).toEqual([])
  })

  it('writes plain sentences', () => {
    const text = all.flatMap(({ s }) => [...s.strengths, ...s.weaknesses, ...s.best.map((b) => b.why)])
    expect(text.filter((t) => /undefined|NaN|null|[!\u2014]/.test(t))).toEqual([])
  })

  it('prefers full-calibre APHE to APCR where both go through', () => {
    const kind = (id: string) => { const v = vehicles.find((x) => x.id === id)!; const b = stats[id]!.best.find((x) => x.use === 'main')!; return weapons.get(v.guns[b.gun]!.weapon)!.shells.find((x) => x.id === b.shell)!.kind }
    expect(['germ_pzkpfw_vi_ausf_h1_tiger', 'ussr_t_34_85_zis_53', 'ussr_t_54_1947'].map(kind)).toEqual(['APHE', 'APHE', 'APHE'])
    expect(kind('us_m1a2_abrams')).toBe('APFSDS')
  })
})

describe('armour', () => {
  it('has positive plates, and protection only in pairs', () => {
    const wrong = (p: Plate) => !(p.mm > 0) || (p.ke === undefined) !== (p.ce === undefined) || (p.era && !(p.era.ce > 0))
    expect(ids(all.filter(({ a }) => (Object.values(a) as Plate[]).some(wrong)))).toEqual([])
  })

  it('reads the plates and packs of known tanks', () => {
    expect(armour['germ_pzkpfw_vi_ausf_h1_tiger']).toMatchObject({ hullFront: { mm: 100 }, hullSide: { mm: 80 }, turretFront: { mm: 100 }, mantlet: { mm: 100 } })
    // 38 mm steel, a filling and 63 mm steel, as the game's X-ray lists them.
    const m1 = armour['us_m1a2_abrams']!.turretFront!
    expect(m1.ke!).toBeGreaterThan(450)
    expect(m1.ce!).toBeGreaterThan(m1.ke!)
    expect(armour['ussr_t_80bvm']!.hullFront!.era).toBeDefined()
  })

  it('omits a composite front whose protection the files do not state', () => {
    expect(armour['fr_leclerc_s1']!.turretFront).toBeUndefined()
  })
})

/** Vehicle cards read from wiki.warthunder.com on 24 December 2026, realistic battles, fully modified. */
const CARDS: [id: string, card: Partial<TankStats>][] = [
  ['us_m1a2_abrams', { crew: 4, massT: 62.1, powerHp: 1519, speed: 68, reverse: 38, reload: [6.5, 5], ammo: 42, turretTraverse: 40, gunVertical: 24, hull: [133, 60, 32], turret: [139, 120, 13], thermal: true, smoke: true }],
  ['us_m4_sherman', { crew: 5, massT: 30.6, powerHp: 400, speed: 39, reverse: 5, reload: [6.5, 5], ammo: 97, turretTraverse: 24, gunVertical: 4, hull: [50, 38, 38], turret: [76, 50, 50], thermal: false, smoke: false }],
  ['us_m18_hellcat', { crew: 5, massT: 17.7, powerHp: 460, speed: 80, reverse: 26, reload: [7.9, 6.1], ammo: 45, turretTraverse: 24, gunVertical: 4, hull: [12, 12, 12], turret: [25, 12, 12], thermal: false, smoke: false }],
  ['germ_pzkpfw_vi_ausf_h1_tiger', { crew: 5, massT: 57.3, powerHp: 650, speed: 45, reverse: 8, reload: [9.6, 7.4], ammo: 92, turretTraverse: 12, gunVertical: 4, hull: [100, 80, 80], turret: [100, 80, 80], thermal: false, smoke: true }],
  ['germ_pzkpfw_v_ausf_g_panther', { crew: 5, massT: 44.8, powerHp: 600, speed: 46, reverse: 3, reload: [9.6, 7.4], ammo: 82, turretTraverse: 20, gunVertical: 4, hull: [80, 50, 40], turret: [110, 45, 45], thermal: false, smoke: true }],
  ['germ_leopard_2a6', { crew: 4, massT: 59.9, powerHp: 1500, speed: 68, reverse: 31, reload: [7.8, 6], ammo: 42, turretTraverse: 40, gunVertical: 40, hull: [80, 30, 20], turret: [75, 80, 20], thermal: true, smoke: true }],
  ['ussr_t_34_85_zis_53', { crew: 5, massT: 32.4, powerHp: 500, speed: 55, reverse: 8, reload: [9.6, 7.4], ammo: 60, turretTraverse: 25, gunVertical: 4, hull: [45, 45, 45], turret: [90, 75, 52], thermal: false, smoke: false }],
  ['ussr_is_2_1944', { crew: 4, massT: 46.2, powerHp: 520, speed: 37, reverse: 14, reload: [27.1, 20.8], ammo: 28, turretTraverse: 14, gunVertical: 4, hull: [100, 90, 60], turret: [100, 100, 100], thermal: false, smoke: true }],
  ['ussr_t_72b', { crew: 3, massT: 44.5, powerHp: 840, speed: 60, reverse: 4, reload: [7, 7], ammo: 45, turretTraverse: 24, gunVertical: 3.5, hull: [135, 85, 45], turret: [140, 110, 65], thermal: false, smoke: true }],
  ['ussr_t_80bvm', { crew: 3, massT: 47, powerHp: 1250, speed: 70, reverse: 11, reload: [6, 6], ammo: 38, turretTraverse: 40, gunVertical: 40, hull: [105, 80, 50], turret: [180, 160, 65], thermal: true, smoke: true }],
  ['uk_challenger_ii', { crew: 4, massT: 67.4, powerHp: 1314, speed: 59, reverse: 38, reload: [6.5, 5], ammo: 50, turretTraverse: 31, gunVertical: 11, hull: [130, 38, 50], turret: [270, 80, 58], thermal: true, smoke: true }],
  ['uk_crusader_mk_3', { crew: 3, massT: 20.3, powerHp: 340, speed: 42, reverse: 7, reload: [5.2, 4], ammo: 65, turretTraverse: 36, gunVertical: 10, hull: [20, 14, 14], turret: [30, 28, 28], thermal: false, smoke: true }],
  ['jp_type_90', { crew: 3, massT: 53.1, powerHp: 1500, speed: 73, reverse: 34, reload: [4, 4], ammo: 40, turretTraverse: 30, gunVertical: 10, hull: [40, 35, 25], turret: [35, 80, 25], thermal: true, smoke: true }],
  ['fr_amx_13_75', { crew: 3, massT: 14.5, powerHp: 270, speed: 61, reverse: 7, reload: [5, 5], ammo: 36, turretTraverse: 30, gunVertical: 4.5, hull: [40, 20, 15], turret: [40, 20, 20], thermal: false, smoke: true }],
  ['fr_leclerc_s1', { crew: 3, massT: 53.7, powerHp: 1500, speed: 72, reverse: 38, reload: [5, 5], ammo: 40, turretTraverse: 40, gunVertical: 30, hull: [80, 35, 20], turret: [90, 90, 20], thermal: true, smoke: true }],
  ['it_c1_ariete', { crew: 4, massT: 59.5, powerHp: 1300, speed: 65, reverse: 46, reload: [6.5, 5], ammo: 42, turretTraverse: 40, gunVertical: 20, hull: [110, 65, 20], turret: [140, 60, 20], thermal: true, smoke: true }],
  ['sw_strv_103c', { crew: 3, massT: 42.5, powerHp: 780, speed: 49, reverse: 49, reload: [4, 4], ammo: 50, gunVertical: 6, hull: [40, 30, 30], thermal: false, smoke: true }],
  ['il_merkava_mk_4b', { crew: 4, massT: 65, powerHp: 1500, speed: 64, reverse: 64, reload: [6.5, 5], ammo: 46, turretTraverse: 34, gunVertical: 15, hull: [50, 50, 30], turret: [259, 40, 20], thermal: true, smoke: true }],
  ['cn_ztz_99a', { crew: 3, massT: 55, powerHp: 1500, speed: 75, reverse: 34, reload: [6.7, 6.7], ammo: 39, turretTraverse: 38, gunVertical: 15, hull: [70, 50, 45], turret: [85, 60, 35], thermal: true, smoke: true }],
  ['ussr_bmp_2', { crew: 3, massT: 14.8, powerHp: 300, speed: 65, reverse: 11, reload: [1.3, 1], ammo: 500, turretTraverse: 30, gunVertical: 35, hull: [15, 15, 13], turret: [20, 16, 10], thermal: false, smoke: true }],
]

describe('agrees with the vehicle cards on the War Thunder wiki', () => {
  it.each(CARDS)('%s', (id, card) => expect(stats[id]).toMatchObject(card))
})
