import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AirPlan, WideMap } from '../src/types2'

const DATA = join(__dirname, '..', 'public', 'data')
const FILE = join(DATA, 'air-plans.json')
const maps: WideMap[] = JSON.parse(readFileSync(join(DATA, 'air-maps.json'), 'utf8'))
const plans: Record<string, AirPlan[]> = JSON.parse(readFileSync(FILE, 'utf8'))

/** The only target the map data gives this side is a zone on or beside its own airfield, so there is no strike plan. */
const NO_STRIKE = ['iwo_jima 2', 'wake_island 1']

const each = (check: (plan: AirPlan, map: WideMap, name: string) => void) => {
  for (const map of maps) for (const plan of plans[map.id] ?? []) check(plan, map, `${map.id} ${plan.role} ${plan.side}`)
}
type Point = [number, number]
const away = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])

describe('air plans', () => {
  it('cover every air map and nothing else', () => {
    expect(Object.keys(plans).sort()).toEqual(maps.map((m) => m.id).sort())
  })

  it('give each side a fighter plan and a strike plan', () => {
    for (const map of maps) {
      const has = (side: number, role: string) => plans[map.id]!.some((p) => p.role === role && (p.side === side || p.side === 'both'))
      for (const side of [1, 2]) {
        expect(has(side, 'fighter'), `${map.id} ${side} fighter`).toBe(true)
        expect(has(side, 'strike'), `${map.id} ${side} strike`).toBe(!NO_STRIKE.includes(`${map.id} ${side}`))
      }
      expect(has(1, 'missile'), `${map.id} missile on one side only`).toBe(has(2, 'missile'))
    }
  })

  it('have no second plan for the same side and role', () => {
    for (const [id, list] of Object.entries(plans)) expect(new Set(list.map((p) => `${p.side} ${p.role}`)).size, id).toBe(list.length)
  })

  it('stay inside the map', () => {
    each((plan, map, name) => {
      expect(plan.route.length, name).toBeGreaterThanOrEqual(3)
      expect(plan.route.length, name).toBeLessThanOrEqual(6)
      for (const { at } of plan.route)
        for (const i of [0, 1] as const) {
          expect(at[i], name).toBeGreaterThanOrEqual(map.sw[i])
          expect(at[i], name).toBeLessThanOrEqual(map.ne[i])
        }
    })
  })

  it('use sane heights', () => {
    each((plan, _map, name) => {
      for (const { height } of plan.route) {
        expect(Number.isInteger(height), name).toBe(true)
        expect(height, name).toBeGreaterThanOrEqual(0)
        expect(height, name).toBeLessThanOrEqual(10_000)
      }
      // Only the start may be on the ground, and high means high.
      for (const { height } of plan.route.slice(1)) expect(height, name).toBeGreaterThanOrEqual(100)
      if (plan.role === 'missile') expect(Math.max(...plan.route.map((r) => r.height)), name).toBeGreaterThanOrEqual(3000)
    })
  })

  it('climb and dive at angles an aircraft can fly', () => {
    each((plan, _map, name) => {
      plan.route.slice(1).forEach((b, i) => {
        const a = plan.route[i]!
        expect(away(a.at, b.at), `${name} point ${i + 2}`).toBeGreaterThan(0)
        // Heights are above the ground, so the ground itself can add to this. A dive in the plan may reach 45 degrees.
        expect(Math.abs(b.height - a.height) / away(a.at, b.at), `${name} point ${i + 2}`).toBeLessThanOrEqual(1)
      })
    })
  })

  it('start at the airfield or air spawn of the side that flies them', () => {
    each((plan, map, name) => {
      const start = plan.route[0]!
      const own = [...(map.airfields ?? []), ...(map.spawns ?? [])].filter((p) => p.side === plan.side)
      // Maps without airfield data for a side start in the air instead.
      if (!own.length) return expect(start.height, name).toBeGreaterThan(0)
      // A start in the air can lie some way behind the runway.
      expect(Math.min(...own.map((p) => away(p.at, start.at))), name).toBeLessThan(start.height ? 12_000 : 1_000)
    })
  })

  it('send strikes at a marked enemy base, or at a zone where the map has no bases', () => {
    each((plan, map, name) => {
      if (plan.role !== 'strike') return
      const bases = (map.bases ?? []).filter((b) => b.side !== plan.side).map((b) => b.at)
      const targets = bases.length ? bases : (map.zones ?? []).map((z) => z.at)
      expect(Math.min(...targets.map((t) => away(t, plan.route[3]!.at))), name).toBeLessThan(500)
    })
  })

  it('say what to do in plain, short text', () => {
    each((plan, _map, name) => {
      for (const text of [...plan.route.map((r) => r.do), plan.why, plan.uptier ?? '']) {
        expect(text.trim().length, name).toBeGreaterThan(5)
        expect(text, name).not.toMatch(/[—–!]|undefined|NaN|null| {2}/)
      }
      for (const { do: text } of plan.route) expect(text.length, name).toBeLessThanOrEqual(200)
    })
  })

  it('name a page for every plan that comes from a player', () => {
    each((plan, _map, name) => {
      expect(['player', 'map'], name).toContain(plan.origin)
      if (plan.origin === 'player') expect(plan.source?.url, name).toMatch(/^https:\/\//)
      else expect(plan.source, name).toBeUndefined()
    })
  })

  it('stay under 400 kB', () => {
    expect(statSync(FILE).size).toBeLessThan(400_000)
  })
})
