import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { MapVersion, Spot, SpotPlan } from '../src/types2'

const read = <T,>(f: string) => JSON.parse(readFileSync(`public/data/${f}.json`, 'utf8')) as T
const spots = read<Spot[]>('spots'), plans = read<Record<string, SpotPlan>>('routes'), layouts = read<Record<string, MapVersion[]>>('layouts')
const key = (s: Spot) => `${s.map}${s.layout ? `~${s.layout}` : ''}:${Math.round(s.at[0])},${Math.round(s.at[1])}:${s.kind}`
const byKey = new Map(spots.map((s) => [key(s), s]))
const gap = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!)
const all = spots.flatMap((s) => (plans[key(s)] ? [{ s, p: plans[key(s)]! }] : []))

describe('sightlines, five-second stops and the next position', () => {
  it('nearly every position has a sightline, and none is absurdly short or long', () => {
    expect(all.filter(({ p }) => p.sights.length).length / all.length).toBeGreaterThan(0.75)
    for (const { s, p } of all) for (const q of p.sights) { if (!s.sights) expect(gap(s.at, q), key(s)).toBeGreaterThan(80); expect(gap(s.at, q), key(s)).toBeLessThan(s.drawn ? 2100 : 1500) }
  })
  it('a stop lies on the way in, once, and has something to look at', () => {
    let n = 0
    for (const { s, p } of all) for (const w of p.ways) {
      expect(w.steps.filter((q) => q.peek).length, key(s)).toBe(w.peek ? 1 : 0)
      if (!w.peek) continue
      n++
      expect(w.peek.sights.length, key(s)).toBeGreaterThan(0)
      const pts = w.line.flatMap((l) => l.pts), near = Math.min(...pts.slice(1).map((b, i) => { const a = pts[i]!, [dx, dz] = [b[0] - a[0], b[1] - a[1]], u = Math.min(Math.max(((w.peek!.at[0] - a[0]) * dx + (w.peek!.at[1] - a[1]) * dz) / Math.max(dx * dx + dz * dz, 1), 0), 1); return gap(w.peek!.at, [a[0] + dx * u, a[1] + dz * u]) }))
      expect(near, key(s)).toBeLessThan(25)
    }
    expect(n).toBeGreaterThan(50)
  })
  it('the ways drawn by hand are followed corner by corner', () => {
    const drawn = all.filter(({ s }) => (s as { way?: number[][] }).way)
    // Five on Carpathians, three on Big Maginot Line and its winter copy.
    expect(drawn.length).toBe(11)
    for (const { s, p } of drawn) for (const c of (s as { way?: number[][] }).way!) {
      const pts = p.ways[0]!.line.flatMap((l) => l.pts)
      const off = Math.min(...pts.slice(1).map((b, i) => { const a = pts[i]!, [dx, dz] = [b[0] - a[0], b[1] - a[1]], u = Math.min(Math.max(((c[0]! - a[0]) * dx + (c[1]! - a[1]) * dz) / Math.max(dx * dx + dz * dz, 1), 0), 1); return Math.hypot(a[0] + dx * u - c[0]!, a[1] + dz * u - c[1]!) }))
      expect(off, `${key(s)} at ${c}`).toBeLessThan(35)
    }
  })
  it('the next position is another one on the same version of the map', () => {
    for (const { s, p } of all) if (p.next) {
      const to = byKey.get(p.next.key)
      expect(to, key(s)).toBeDefined()
      expect([to!.map, to!.layout]).toEqual([s.map, s.layout])
      expect(p.next.key).not.toBe(key(s))
      expect(gap(p.next.line[0]!, s.at)).toBeLessThan(2)
    }
  })
  it('stays inside its version of the map', () => {
    for (const { s, p } of all) { const v = layouts[s.map]!.find((x) => x.key === (s.layout ?? null)) ?? layouts[s.map]![0]!; for (const q of p.sights) for (const i of [0, 1] as const) { expect(q[i], key(s)).toBeGreaterThan(v.sw[i] - 60); expect(q[i], key(s)).toBeLessThan(v.ne[i] + 60) } }
  })
  it('keeps the positions drawn for Abandoned Factory and Big Maginot Line, with their sightlines', () => {
    const at = (map: string) => all.filter(({ s }) => s.drawn && s.map === map)
    expect(at('avg_abandoned_factory').length).toBe(6)
    expect(at('avg_sector_montmedy').length).toBe(3)
    expect(at('avg_sector_montmedy_snow').length).toBe(3)
    for (const { s, p } of [...at('avg_abandoned_factory'), ...at('avg_sector_montmedy')]) expect(p.sights, key(s)).toEqual((s as { sights?: number[][] }).sights)
  })
  it('keeps the plan drawn for Carpathians: two moves for blue, a stop and three for red', () => {
    const mine = all.filter(({ s }) => s.drawn && s.map === 'avg_karpaty_passage')
    expect(mine.map(({ s }) => s.side)).toEqual([1, 1, 2, 2, 2])
    expect(mine.map(({ p }) => !!p.next)).toEqual([true, false, true, true, false])
    expect(mine.map(({ p }) => p.ways[0]!.peek?.at)).toEqual([undefined, undefined, [1623, 700], [1623, 700], [1623, 700]])
    expect(mine.slice(0, 2).map(({ p }) => p.sights.length)).toEqual([2, 4])
  })
})
