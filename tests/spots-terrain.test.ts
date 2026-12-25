import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { type HeightAt, loadHeight } from '../src/data/load'
import type { HeightField } from '../src/types'
import type { Spot } from '../src/types2'

const PUBLIC = join(__dirname, '..', 'public')
const read = <T>(file: string): T => JSON.parse(readFileSync(join(PUBLIC, file), 'utf8'))
type Point = [number, number]
interface Zones {
  zones: { at: Point; r: number; name: string; layout?: string }[]
  spawns: { side: 1 | 2; at: Point; layout?: string }[]
  trust: number
}
const maps = read<{ id: string; sw: Point; ne: Point }[]>('data/maps.json')
const spots = read<Spot[]>('data/spots/terrain.json')
const zones = read<Record<string, Zones>>('data/zones.json')
const heights = read<Record<string, HeightField>>('data/heights.json')
const byId = new Map(maps.map((m) => [m.id, m]))
const inside = (id: string, [x, z]: Point) => {
  const m = byId.get(id)!
  return x >= m.sw[0] && x <= m.ne[0] && z >= m.sw[1] && z <= m.ne[1]
}
const gap = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])

describe('capture zones and spawns', () => {
  it('covers every map that ground battles use', () => {
    expect(maps.map((m) => m.id).filter((id) => !zones[id]).sort()).toEqual(['firing_range', 'firing_range_snow'])
  })

  it.each(Object.entries(zones))('%s has zones and both sides on the map', (id, z) => {
    if (id !== 'hvg_africa_large') expect(z.zones.length).toBeGreaterThanOrEqual(2)
    for (const a of z.zones) {
      expect(inside(id, a.at)).toBe(true)
      expect(a.r).toBeGreaterThan(5)
      expect(a.r).toBeLessThan(200)
      expect(a.name).toMatch(/^[A-Z]/)
    }
    expect(new Set(z.spawns.map((s) => s.side))).toEqual(new Set([1, 2]))
    for (const s of z.spawns) expect(inside(id, s.at)).toBe(true)
    expect(z.trust).toBeGreaterThanOrEqual(0)
    expect(z.trust).toBeLessThanOrEqual(1)
    // Zone letters are unique within a layout, and layouts are named as soon as there are two.
    const names = z.zones.map((a) => `${a.layout ?? ''}/${a.name}`)
    expect(new Set(names).size).toBe(names.length)
  })

  it('has the zones the mission file of 38th Parallel states', () => {
    expect(zones.avg_korea_lake!.zones).toEqual([
      { at: [814.3, 1021.7], r: 34.8, name: 'A' },
      { at: [1202.8, 1008], r: 72.6, name: 'B' },
      { at: [1710.2, 983.7], r: 42.9, name: 'C' },
    ])
  })
})

describe('terrain spots', () => {
  it('has a sensible number, none of them passed off as a player tip', () => {
    expect(spots.length).toBeGreaterThan(100)
    for (const s of spots) {
      expect(s.origin).toBe('terrain')
      expect(s.source).toBeUndefined()
      expect(s.precision).toBeGreaterThan(0)
      expect(['overwatch', 'hull-down', 'ambush', 'flank', 'spawn-watch', 'brawl']).toContain(s.kind)
    }
  })

  it('stays on the map, clear of spawns and of each other, thirty a map at most', () => {
    for (const id of new Set(spots.map((s) => s.map))) {
      const here = spots.filter((s) => s.map === id)
      expect(here.length, id).toBeLessThanOrEqual(30)
      here.forEach((s, i) => {
        expect(inside(id, s.at)).toBe(true)
        expect(inside(id, s.looks!)).toBe(true)
        for (const o of here.slice(i + 1)) expect(gap(s.at, o.at), id).toBeGreaterThanOrEqual(104)
        for (const sp of zones[id]!.spawns) if (sp.side === s.side) expect(gap(s.at, sp.at), id).toBeGreaterThan(60)
      })
    }
  })

  it('writes notes the way the team rules ask', () => {
    for (const s of spots) {
      const text = `${s.title} ${s.note}`
      expect(text).not.toMatch(/[!—]|NaN|undefined|None|player/)
      expect(s.title).not.toMatch(/\.$/)
      expect(s.note).toMatch(/\d+ m\b/)
      expect(s.note, 'two sentences at most').toMatch(/^([^.]*(\d\.\d[^.]*)*\.\s?){1,2}$/)
    }
  })

  it('stands on ground a tank can hold and really sees part of what it looks onto', async () => {
    vi.stubGlobal('fetch', async (file: string) => new Response(readFileSync(join(PUBLIC, file))))
    const fields = new Map<string, HeightAt>()
    for (const id of new Set(spots.map((s) => s.map))) fields.set(id, await loadHeight(heights[id]!))
    vi.unstubAllGlobals()
    const ground = (id: string, x: number, z: number) => fields.get(id)!(x, z)
    for (const s of spots) {
      const [x, z] = s.at
      const slope = Math.hypot(ground(s.map, x + 5, z) - ground(s.map, x - 5, z), ground(s.map, x, z + 5) - ground(s.map, x, z - 5)) / 10
      expect((Math.atan(slope) * 180) / Math.PI, s.note).toBeLessThan(20.5)
      // From a gun 2 m up to a turret 2 m up, somewhere within 60 m of the point it looks onto.
      const [tx, tz] = s.looks!
      const sees = [0, 25, 50].some((r) =>
        [0, 1, 2, 3, 4, 5, 6, 7].some((k) => {
          const [ax, az] = [tx + r * Math.cos((k * Math.PI) / 4), tz + r * Math.sin((k * Math.PI) / 4)]
          const from = ground(s.map, x, z) + 2
          const to = ground(s.map, ax, az) + 2
          const steps = Math.ceil(gap(s.at, [ax, az]) / 3)
          for (let i = 2; i < steps - 1; i++) {
            const t = i / steps
            if (ground(s.map, x + (ax - x) * t, z + (az - z) * t) > from + (to - from) * t + 0.1) return false
          }
          return true
        }),
      )
      expect(sees, `${s.map} ${s.note}`).toBe(true)
    }
  })
})
