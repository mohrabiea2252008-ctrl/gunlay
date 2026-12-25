import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Art } from '../src/types2'

const pub = resolve(__dirname, '../public')
const json = (name: string) => JSON.parse(readFileSync(join(pub, 'data', name), 'utf8'))
const art = json('art.json') as Record<'tanks' | 'air' | 'ships', Record<string, Art>> & { shells: Record<string, string> }
const vehicles = json('vehicles.json') as { id: string }[]
const weapons = json('weapons.json') as { shells: { kind: string }[] }[]
const parts = ['tanks', 'air', 'ships'] as const
const bytes = (part: string) => readdirSync(join(pub, 'art', part)).reduce((n, f) => n + statSync(join(pub, 'art', part, f)).size, 0)

describe('art.json', () => {
  it('has a picture for every vehicle', () => {
    expect(vehicles.filter((v) => !art.tanks[v.id]).map((v) => v.id)).toEqual([])
  })

  it('has a picture for the kind of every shell', () => {
    const kinds = new Set(weapons.flatMap((w) => w.shells.map((s) => s.kind)))
    expect([...kinds, 'BELT'].filter((k) => !art.shells[k])).toEqual([])
    for (const file of Object.values(art.shells)) expect(existsSync(join(pub, file)), file).toBe(true)
  })

  it.each(parts)('%s: names, files and boxes agree, and no file is left over', (part) => {
    const entries = Object.entries(art[part])
    expect(entries.length).toBeGreaterThan(500)
    expect(entries.filter(([id, a]) => a.file !== `/art/${part}/${id}.webp`)).toEqual([])
    expect(readdirSync(join(pub, 'art', part)).sort()).toEqual(entries.map(([id]) => `${id}.webp`).sort())
    const bad = entries.filter(([, { box: [l, t, r, b] }]) => !(l >= 0 && t >= 0 && l < r && t < b && r <= 1 && b <= 1))
    expect(bad).toEqual([])
  })

  it('puts every muzzle on the drawing', () => {
    const slack = 0.02
    const bad = Object.entries(art.tanks).filter(([, { box: [l, t, r, b], muzzle }]) => muzzle !== null &&
      !(muzzle && muzzle.x >= l - slack && muzzle.x <= r + slack && muzzle.y >= t - slack && muzzle.y <= b + slack && Math.abs(muzzle.angle) <= 180))
    expect(bad).toEqual([])
  })

  it('knows the muzzle of almost every vehicle', () => {
    expect(vehicles.filter((v) => art.tanks[v.id]?.muzzle === null).length).toBeLessThan(40)
  })

  it('stays under 48 MB', () => {
    expect([...parts, 'shells'].reduce((n, p) => n + bytes(p), 0)).toBeLessThan(48e6)
  })
})
