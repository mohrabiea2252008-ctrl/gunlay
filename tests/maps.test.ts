import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import type { BattleMap } from '../src/types'

const pub = join(import.meta.dirname, '../public')
const maps: BattleMap[] = JSON.parse(readFileSync(join(pub, 'data/maps.json'), 'utf8'))
type Box = Pick<BattleMap, 'sw' | 'ne'>
const span = (m: Box): [number, number] => [m.ne[0] - m.sw[0], m.ne[1] - m.sw[1]]

describe('maps.json', () => {
  it('has unique ids and names', () => {
    expect(maps.length).toBeGreaterThan(55)
    for (const key of ['id', 'name'] as const) expect(new Set(maps.map(m => m[key].toLowerCase())).size).toBe(maps.length)
  })

  it('matches the image files one to one and stays under 45 MB', () => {
    const entries = readdirSync(join(pub, 'maps'), { withFileTypes: true })
    // Aircraft, naval and wide maps have folders of their own, checked in widemaps.test.ts; versions in layouts.test.ts.
    expect(entries.filter(e => e.isDirectory()).map(e => e.name).filter(n => !['air', 'naval', 'wide', 'versions'].includes(n))).toEqual([])
    const files = entries.filter(e => !e.isDirectory()).map(e => e.name).sort()
    expect(files).toEqual(maps.flatMap(m => [m.image, m.thumb]).map(p => p.replace('/maps/', '')).sort())
    expect(files.reduce((n, f) => n + statSync(join(pub, 'maps', f)).size, 0)).toBeLessThan(45e6)
  })

  it.each(maps.map(m => [m.id, m] as const))('%s is consistent', async (_, m) => {
    expect(existsSync(join(pub, m.image))).toBe(true)
    const image = await sharp(join(pub, m.image)).metadata()
    const thumb = await sharp(join(pub, m.thumb)).metadata()
    expect([image.width, image.height]).toEqual([m.px, m.px])
    expect([thumb.width, thumb.height]).toEqual([256, 256])

    const [w, h] = span(m)
    for (const side of [w, h]) {
      expect(side).toBeGreaterThanOrEqual(300)
      expect(side).toBeLessThanOrEqual(5000)
    }
    // Christmas Cologne is 1350 x 1348 m in the game files; everything else is square.
    expect(Math.abs(w / h - 1)).toBeLessThan(0.002)

    const { zero, step, size } = m.grid
    expect(step[0]).toBeGreaterThan(10)
    expect(zero[0]).toBeGreaterThanOrEqual(m.sw[0])
    expect(zero[1]).toBeLessThanOrEqual(m.ne[1])
    expect(zero[0] + size[0]).toBeLessThanOrEqual(m.ne[0] + 0.01)
    expect(zero[1] - size[1]).toBeGreaterThanOrEqual(m.sw[1] - 0.01)

    const areas = m.areas ?? []
    expect(new Set(areas.map(a => a.name)).size).toBe(areas.length)
    for (const a of areas) {
      for (const i of [0, 1] as const) {
        expect(a.sw[i]).toBeGreaterThanOrEqual(m.sw[i] - 0.01)
        expect(a.ne[i]).toBeLessThanOrEqual(m.ne[i] + 0.01)
        expect(a.ne[i] - a.sw[i]).toBeGreaterThan(300)
      }
    }
  })
})

// World points taken from mission files (bridge units) and the sea side of coastal levels.
describe('north is up and east is right', () => {
  it.each([
    ['avg_berlin', 1084, 1157, true], // bridge over the Spree
    ['avg_berlin', 1637, 1199, true], // bridge over the Spree
    ['avg_berlin', 2419, 1141, false], // domination point 2, Königsplatz
    ['avg_israel', 3500, 3000, true],
    ['avg_israel', 600, 3000, false],
    ['avg_normandy', 2300, 4000, true],
    ['avg_normandy', 2300, 1000, false],
  ])('%s at %i, %i: water %s', async (id, x, z, water) => {
    const m = maps.find(m => m.id === id)!
    const [w, h] = span(m)
    const left = Math.round(((x - m.sw[0]) / w) * m.px) - 2
    const top = Math.round(((m.ne[1] - z) / h) * m.px) - 2
    const { channels } = await sharp(await sharp(join(pub, m.image)).extract({ left, top, width: 5, height: 5 }).toBuffer()).stats()
    const [red, , blue] = channels.map(c => c.mean) as [number, number, number]
    expect(blue > red + 15).toBe(water)
  })
})
