import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadBuildings, loadRocks, type HeightAt } from '../src/data/load'
import type { BattleMap } from '../src/types'

const PUBLIC = join(__dirname, '..', 'public')
const maps: BattleMap[] = JSON.parse(readFileSync(join(PUBLIC, 'data/maps.json'), 'utf8'))
const map = (id: string) => maps.find((m) => m.id === id)!

beforeEach(() => {
  vi.stubGlobal('fetch', async (path: string) => {
    const file = join(PUBLIC, path)
    return existsSync(file) ? new Response(readFileSync(file)) : new Response(null, { status: 404 })
  })
})
afterEach(() => vi.unstubAllGlobals())

/** The tallest thing on a straight line, looking every metre. */
function tallest(at: HeightAt, a: [number, number], b: [number, number]) {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]))
  let top = 0
  for (let i = 0; i <= n; i++) top = Math.max(top, at(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n))
  return top
}
/** A place given as shares of the map picture, from its left and top edge. */
const place = (m: BattleMap, u: number, v: number): [number, number] =>
  [m.sw[0] + u * (m.ne[0] - m.sw[0]), m.ne[1] - v * (m.ne[1] - m.sw[1])]

describe('buildings', () => {
  it('has one file for each battle map, together at most 6 MB', () => {
    const files = readdirSync(join(PUBLIC, 'buildings')).sort()
    expect(files).toEqual(maps.map((m) => `${m.id}.bin`).sort())
    expect(files.reduce((n, f) => n + statSync(join(PUBLIC, 'buildings', f)).size, 0)).toBeLessThanOrEqual(6e6)
  })

  it('loads every map', async () => {
    for (const m of maps) {
      const at = await loadBuildings(m)
      expect(at(m.sw[0] - 10, m.sw[1])).toBe(0)
      let standing = 0
      for (let u = 0.002; u < 1; u += 0.004) for (let v = 0.002; v < 1; v += 0.004) if (at(...place(m, u, v)) > 0) standing++
      expect(standing, m.id).toBeLessThan(250 * 250 * 0.4)
    }
  }, 60_000)

  it('blocks a line through a town and leaves an open field free', async () => {
    const poland = map('avg_poland')
    const at = await loadBuildings(poland)
    // Across the town in the middle of the map, then over the fields north of it.
    expect(tallest(at, place(poland, 0.4, 0.49), place(poland, 0.54, 0.49))).toBeGreaterThan(5)
    expect(tallest(at, place(poland, 0.35, 0.36), place(poland, 0.47, 0.38))).toBe(0)
    const normandy = map('avg_normandy')
    expect(tallest(await loadBuildings(normandy), place(normandy, 0.4, 0.45), place(normandy, 0.6, 0.47))).toBe(0)
  })

  it('keeps known heights and the picture the right way up', async () => {
    // The victory column in Berlin: 64.2 m tall in the game, at the left edge of the map picture.
    const berlin = map('avg_berlin')
    const [x, z] = place(berlin, 0.022, 0.667)
    const at = await loadBuildings(berlin)
    expect(tallest(at, [x - 20, z], [x + 20, z])).toBeGreaterThan(55)
    expect(tallest(at, [x - 20, z], [x + 20, z])).toBeLessThan(70)
  })

  it('keeps rocks apart from buildings', async () => {
    const sinai = map('avg_egypt_sinai')
    const [a, b] = [place(sinai, 0.57, 0.5), place(sinai, 0.62, 0.5)]
    expect(tallest(await loadRocks(sinai), a, b)).toBeGreaterThan(10)
    expect(tallest(await loadBuildings(sinai), a, b)).toBe(0)
  })

  it('rejects a map without a file', async () => {
    await expect(loadBuildings({ ...map('avg_poland'), id: 'nowhere' })).rejects.toThrow('404')
  })
})

describe('positions and houses', () => {
  it('never tells anyone to park inside a house', async () => {
    const spots: { map: string; at: [number, number]; title: string; source?: string }[] = JSON.parse(readFileSync(join(PUBLIC, 'data/spots.json'), 'utf8'))
    const bad: string[] = []
    for (const m of maps) {
      const here = spots.filter((s) => s.map === m.id)
      if (!here.length) continue
      const at = await loadBuildings(m)
      for (const s of here) {
        // Free ground for a tank within 12 m: positions are read off a picture, so they are not exact to the metre.
        let free = false
        for (let r = 0; r <= 12 && !free; r += 3) for (let a = 0; a < 360 && !free; a += 30) free = at(s.at[0] + r * Math.cos(a / 57.3), s.at[1] + r * Math.sin(a / 57.3)) < 1
        if (!free) bad.push(`${m.id} ${s.title}`)
      }
    }
    expect(bad).toEqual([])
  }, 30_000)
})
