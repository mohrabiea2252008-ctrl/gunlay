import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { BattleMap } from '../src/types'
import type { Spot, SpotPlan } from '../src/types2'
import { brief, spotKey } from '../src/ui/Spot'

const read = <T>(f: string): T => JSON.parse(readFileSync(`public/data/${f}.json`, 'utf8'))
const spots = read<Spot[]>('spots'), plans = read<Record<string, SpotPlan>>('routes'), maps = read<BattleMap[]>('maps')

describe('ways to the positions', () => {
  it('exist for nearly every position, and every key belongs to one', () => {
    const keys = new Set(spots.map(spotKey))
    expect(Object.keys(plans).filter((k) => !keys.has(k))).toEqual([])
    expect(spots.filter((s) => !plans[spotKey(s)]).length).toBeLessThan(spots.length * 0.04)
  })
  it('run from a spawn to the position without a gap', () => {
    for (const s of spots) for (const w of plans[spotKey(s)]?.ways ?? []) {
      const pts = w.line.flatMap((l) => l.pts)
      expect(Math.hypot(pts.at(-1)![0] - s.at[0], pts.at(-1)![1] - s.at[1])).toBeLessThan(2)
      for (let i = 1; i < w.line.length; i++) expect(w.line[i]!.pts[0]).toEqual(w.line[i - 1]!.pts.at(-1))
      expect(w.steps.length).toBeGreaterThanOrEqual(2)
      expect(w.steps.length).toBeLessThanOrEqual(4)
      if (s.side) expect(w.side).toBe(s.side)
    }
  })
  it('say something sensible on the card', () => {
    for (const s of spots) {
      const p = plans[spotKey(s)]
      if (!p) continue
      const text = JSON.stringify(brief(s, p, maps.find((m) => m.id === s.map)!))
      expect(text).not.toMatch(/undefined|NaN|null m/)
      expect(p.cone).toHaveLength(21)
      expect(p.roles.length).toBeGreaterThan(0)
    }
  })
})
