import { readFileSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Aircraft, Missile } from '../src/types2'

const url = (f: string) => new URL(`../public/data/${f}`, import.meta.url)
const planes = JSON.parse(readFileSync(url('aircraft.json'), 'utf8')) as Aircraft[]
const missiles = JSON.parse(readFileSync(url('missiles.json'), 'utf8')) as Record<string, Missile>
const byId = new Map(planes.map((a) => [a.id, a]))

describe('aircraft.json', () => {
  it('is complete, compact and has unique lower case ids', () => {
    expect(planes.length).toBeGreaterThan(1450)
    expect(planes.filter((a) => a.jet).length).toBeGreaterThan(500)
    expect(planes.filter((a) => a.cls === 'helicopter').length).toBeGreaterThan(100)
    expect(byId.size).toBe(planes.length)
    expect(planes.filter((a) => a.id !== a.id.toLowerCase())).toEqual([])
    expect(statSync(url('aircraft.json')).size).toBeLessThan(900_000)
  })

  it('leaves unknown values out and keeps the rest within reason', () => {
    const range = (v: number | undefined, lo: number, hi: number) => v === undefined || (v >= lo && v <= hi)
    const odd = planes.filter((a) => !(
      a.speed && range(a.speed[0], 100, 3100) && range(a.speed[1], 0, 20000)
      && range(a.climb, 0.5, 400) && range(a.turn, 7, 70) && range(a.ceiling, 1000, 26000)
      && range(a.wingLoading, 25, 800) && range(a.thrustToWeight, 0.1, 1.7) && range(a.rip, 180, 1700)
      && range(a.gLimit?.[0], -20, 0) && range(a.gLimit?.[1], 1, 40)
    ))
    expect(odd.map((a) => a.id)).toEqual([])
    expect(planes.filter((a) => a.roll !== undefined)).toEqual([])
    expect(planes.filter((a) => a.cls === 'helicopter' && (a.turn ?? a.rip ?? a.gLimit) !== undefined)).toEqual([])
    expect(planes.filter((a) => a.thrustToWeight !== undefined && !a.jet)).toEqual([])
  })

  // Read off the unit pages of wiki.warthunder.com, version 2.63.0.31, realistic battles, fully upgraded.
  it.each([
    ['f_15a', 2592, 20.5, 330, 1629],
    ['su_27', 2498, 23.5, 225, 1540],
    ['mig_29_9_12', 2452, 19.8, 320, 1575],
    ['mig-15', 1076, 20.7, 50, 1132],
    ['f-86f-25', 1106, 24, 46.7, 1170],
    ['yak-3', 654, 17.4, 21.3, 685],
    ['b-17g', 510, 36, 4.6, 516],
  ])('matches the wiki card of %s', (id, speed, turn, climb, rip) => {
    const a = byId.get(id)!
    expect([a.speed![0], a.turn, a.climb, a.rip]).toEqual([speed, turn, climb, rip])
  })

  it('links every missile to missiles.json with the same figures', () => {
    const wrong = planes.flatMap((a) => a.aam).filter((w) => {
      const m = missiles[w.name]
      return !m || m.guidance !== w.guidance || m.rangeKm !== w.rangeKm || m.g !== w.g
    })
    expect(wrong).toEqual([])
  })

  it('states short facts and a style that fits the class', () => {
    const facts = planes.flatMap((a) => [...a.strengths, ...a.weaknesses])
    expect(facts.filter((f) => f.length > 120 || /undefined|NaN|[!\u2014]/.test(f))).toEqual([])
    expect(planes.filter((a) => a.strengths.length > 3 || a.weaknesses.length > 3)).toEqual([])
    expect(planes.filter((a) => (a.cls === 'helicopter') !== (a.style === 'hover'))).toEqual([])
    expect(planes.filter((a) => a.style === 'missile' && !a.radar).map((a) => a.id)).toEqual([])
  })
})
