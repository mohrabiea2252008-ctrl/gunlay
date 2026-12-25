import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import type { BattleMap } from '../src/types'
import type { WideMap } from '../src/types2'

const pub = join(import.meta.dirname, '../public')
const read = <T>(name: string): T => JSON.parse(readFileSync(join(pub, 'data', name), 'utf8')) as T
const groups = { air: read<WideMap[]>('air-maps.json'), naval: read<WideMap[]>('naval-maps.json'), wide: read<WideMap[]>('wide-maps.json') }
const all = Object.entries(groups).flatMap(([group, maps]) => maps.map((m) => ({ group, m })))
const tanks = read<BattleMap[]>('maps.json')
type Field = NonNullable<WideMap['airfields']>[number] & { kind?: 'carrier' | 'helipad' }

/** How much bluer than red the picture is around a world point. */
async function blueness(m: WideMap, [x, z]: [number, number]): Promise<number> {
  const left = Math.round(((x - m.sw[0]) / (m.ne[0] - m.sw[0])) * m.px) - 2
  const top = Math.round(((m.ne[1] - z) / (m.ne[1] - m.sw[1])) * m.px) - 2
  const { channels } = await sharp(await sharp(join(pub, m.image)).extract({ left, top, width: 5, height: 5 }).toBuffer()).stats()
  return channels[2]!.mean - channels[0]!.mean
}

describe('aircraft, naval and wide maps', () => {
  it('has unique ids and names in each list', () => {
    expect([groups.air.length, groups.naval.length, groups.wide.length]).toEqual([76, 33, 62])
    for (const maps of Object.values(groups))
      for (const key of ['id', 'name'] as const) expect(new Set(maps.map((m) => m[key].toLowerCase())).size).toBe(maps.length)
  })

  it('matches the picture files one to one and stays under 14 MB', () => {
    const used = [...new Set(all.flatMap(({ m }) => [m.image, m.thumb]))].sort()
    const files = Object.keys(groups).flatMap((g) => readdirSync(join(pub, 'maps', g)).map((f) => `/maps/${g}/${f}`)).sort()
    expect(files).toEqual(used)
    expect(files.reduce((n, f) => n + statSync(join(pub, f)).size, 0)).toBeLessThan(14e6)
  })

  it.each(all.map(({ group, m }) => [group, m.id, m] as const))('%s %s has the stated picture and keeps its places on it', async (_, __, m) => {
    const [image, thumb] = await Promise.all([m.image, m.thumb].map((f) => sharp(join(pub, f)).metadata()))
    expect([image!.width, image!.height, thumb!.width, thumb!.height]).toEqual([m.px, m.px, 256, 256])
    for (const { at } of [...(m.airfields ?? []), ...(m.bases ?? []), ...(m.zones ?? []), ...(m.spawns ?? [])])
      for (const i of [0, 1] as const) {
        expect(at[i]).toBeGreaterThanOrEqual(m.sw[i])
        expect(at[i]).toBeLessThanOrEqual(m.ne[i])
      }
    for (const f of (m.airfields ?? []) as Field[]) {
      if (f.kind === 'helipad') expect(f.heading).toBeUndefined()
      else expect(f.heading! >= 0 && f.heading! < 360).toBe(true)
    }
  })

  it('surrounds the battlefield of every tank map except the two proving grounds', () => {
    const wide = new Map(groups.wide.map((m) => [m.id, m]))
    expect(tanks.filter((t) => !wide.has(t.id)).map((t) => t.id).sort()).toEqual(['firing_range', 'firing_range_snow'])
    for (const t of tanks) {
      const m = wide.get(t.id)
      if (!m) continue
      expect(m.name).toBe(t.name)
      for (const i of [0, 1] as const) {
        expect(m.sw[i], t.id).toBeLessThan(t.sw[i])
        expect(m.ne[i], t.id).toBeGreaterThan(t.ne[i])
      }
    }
  })
})

// The mission files put runways on land, and carriers and ships on water. A turned, flipped or shifted picture fails here.
describe('north is up and east is right', () => {
  it.each([
    ['air', 'malta'], ['air', 'guam'], ['air', 'air_falklands'], ['air', 'guadalcanal'], ['air', 'saipan'], ['air', 'tunisia'],
    ['wide', 'avg_greece'], ['wide', 'avg_guadalcanal'], ['naval', 'avn_coral_islands'], ['naval', 'avn_san_francisco'],
  ] as const)('%s %s', async (group, id) => {
    const m = groups[group].find((x) => x.id === id)!
    for (const f of m.airfields as Field[]) {
      const blue = await blueness(m, f.at)
      if (f.kind === 'carrier') expect(blue).toBeGreaterThan(5)
      else expect(blue).toBeLessThan(-5)
    }
    if (group === 'naval') for (const s of m.spawns!) expect(await blueness(m, s.at)).toBeGreaterThan(5)
  })
})
