import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { MapVersion } from '../src/types2'

const layouts = JSON.parse(readFileSync('public/data/layouts.json', 'utf8')) as Record<string, MapVersion[]>
const all = Object.entries(layouts).flatMap(([id, v]) => v.flatMap((x) => (x.matches ?? []).map((m) => ({ id: `${id}~${x.key}`, m }))))

describe('matches with one or two caps', () => {
  it('most maps have both', () => {
    expect(all.filter(({ m }) => m.zones.length === 2).length).toBeGreaterThan(50)
    expect(all.filter(({ m }) => m.zones.length === 1).length).toBeGreaterThan(130)
    expect(all.every(({ m }) => m.zones.length === 1 || m.zones.length === 2)).toBe(true)
  })
  it('caps lie inside the battle area and both teams have a spawn', () => {
    for (const { id, m } of all) {
      for (const z of m.zones) { expect(z.at[0] >= m.sw[0] && z.at[0] <= m.ne[0] && z.at[1] >= m.sw[1] && z.at[1] <= m.ne[1], id).toBe(true); expect(z.r, id).toBeGreaterThan(5) }
      expect(new Set(m.spawns.map((s) => s.side)).size, id).toBe(2)
    }
  })
  it('with two caps each team starts closer to its own', () => {
    const near = (m: (typeof all)[number]['m'], side: number, z: number) => Math.min(...m.spawns.filter((s) => s.side === side).map((s) => Math.hypot(s.at[0] - m.zones[z]!.at[0], s.at[1] - m.zones[z]!.at[1])))
    for (const { id, m } of all) if (m.zones.length === 2) {
      expect(m.zones.map((z) => z.side), id).toEqual([1, 2])
      expect(near(m, 1, 0) + near(m, 2, 1), id).toBeLessThan(near(m, 1, 1) + near(m, 2, 0))
    }
  })
})
