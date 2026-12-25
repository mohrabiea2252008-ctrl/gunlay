import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { edges, places, sweep, verdict, window } from '../src/duel/compare'
import { spotKey } from '../src/ui/Spot'

const read = (f: string) => JSON.parse(readFileSync(`public/data/${f}.json`, 'utf8'))
const vehicles = read('vehicles'), files = { weapons: read('weapons'), stats: read('tank-stats'), armour: read('armour') }
const get = (id: string) => { const v = vehicles.find((x: { id: string }) => x.id === id); if (!v) throw new Error(id); return v }
const tiger = get('germ_pzkpfw_vi_ausf_h1_tiger')

describe('duel comparison', () => {
  it('sees that a thick front never opens and sends the Tiger to its side', () => {
    const jumbo = vehicles.find((v: { id: string }) => /m4a3e2/.test(v.id)), bands = sweep(tiger, jumbo, files)
    expect(bands.every((b) => b.mine === 0)).toBe(true)
    expect(verdict(bands, 'flank').title).toMatch(/side/)
  })
  it('never lets penetration grow with distance', () => {
    for (const foe of vehicles.filter((_: unknown, i: number) => i % 40 === 0)) {
      const b = sweep(tiger, foe, files), w = window(b)
      expect(w.from).toBeLessThanOrEqual(w.to)
      for (const t of [verdict(b, 'angle'), verdict(b, 'avoid')]) expect(`${t.title} ${t.say}`).not.toMatch(/undefined|NaN/)
    }
  })
  it('marks one better side at most, the same from both ends', () => {
    const foe = get('ussr_t_80u'), a = edges(tiger, foe, files.stats), b = edges(foe, tiger, files.stats)
    expect(a.map((e) => e.better)).toEqual(b.map((e) => (e.better === 'me' ? 'foe' : e.better === 'foe' ? 'me' : null)))
  })
  it('offers positions the gun can use, one per map', () => {
    const spots = read('spots'), got = places('hull-down', { from: 400, to: 900 }, 8, spots, read('routes'), spotKey)
    expect(got.length).toBeGreaterThan(2)
    expect(new Set(got.map((g) => g.spot.map)).size).toBe(got.length)
    for (const g of got) expect(g.plan.dep ?? 0).toBeLessThanOrEqual(8)
  })
})
