import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { BattleMap } from '../src/types'
import type { MapVersion } from '../src/types2'
import { battleGrid, gridRef } from '../src/ui/geo'

const layouts = JSON.parse(readFileSync('public/data/layouts.json', 'utf8')) as Record<string, MapVersion[]>
const maps = JSON.parse(readFileSync('public/data/maps.json', 'utf8')) as BattleMap[]
const on = (id: string, key?: string) => { const v = layouts[id]!.find((x) => !key || x.key === key)!; return { ...maps.find((m) => m.id === id)!, grid: battleGrid(v) } }

describe('the squares the game shows', () => {
  // Measured on the minimap in gameplay videos.
  it.each([['avg_egypt_sinai', 'small', 200], ['avg_abandoned_town', undefined, 225], ['avg_western_europe', undefined, 300], ['avg_northern_valley', 'big', 300], ['avg_lazzaro_italy_new_city', undefined, 325], ['avg_poland', 'big', 500]])('%s %s has squares of the right size', (id, key, step) => {
    expect(on(id, key).grid.step).toEqual([step, step])
  })
  it('names the squares as the minimap does', () => {
    // On the same frames: A stands in D2, B in D4 and C in D7.
    const sinai = on('avg_egypt_sinai', 'small'), zones = layouts['avg_egypt_sinai']!.find((v) => v.key === 'small')!.zones
    expect(zones.map((z) => gridRef(sinai, z.at as [number, number]))).toEqual(['D2', 'D4', 'D7'])
  })
  it('starts at A1 in the top left corner and stops at the border', () => {
    for (const [id, all] of Object.entries(layouts)) for (const v of all) {
      const m = { ...maps.find((x) => x.id === id)!, grid: battleGrid(v) }
      expect(gridRef(m, [v.sw[0]! + 1, v.ne[1]! - 1])).toBe('A1')
      expect(gridRef(m, [v.sw[0]! - 5, v.ne[1]! - 1])).toBeNull()
      expect((v.ne[0]! - v.sw[0]!) / m.grid.step[0]).toBeLessThan(8.6)
    }
  })
})
