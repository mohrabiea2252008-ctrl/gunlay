import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bvr, shortName } from '../src/bvr/engine'
import facts from '../src/bvr/facts.json'
import type { Aircraft, BvrPlan, Guide, Missile } from '../src/types2'

const read = <T>(f: string) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')) as T
const missiles = read<Record<string, Missile>>('public/data/missiles.json')
const planes = read<Aircraft[]>('public/data/aircraft.json')
const guides = read<Guide[]>('src/content/bvr.json')
const radar = (a: Aircraft) => a.aam.some((w) => ['sarh', 'arh'].includes(missiles[w.name]?.guidance ?? ''))
const armed = planes.filter(radar)
const plans = new Map(armed.map((a) => [a.id, bvr(a, missiles, planes)!]))
const plan = (id: string): BvrPlan => plans.get(id)!
const text = (p: BvrPlan) => [p.headline, ...p.steps, ...p.avoid, ...p.ranked.map((r) => r.why), ...p.standing.map((s) => s.why)]
const guidance = (p: BvrPlan) => missiles[p.ranked[0]!.name]!.guidance

describe('missiles.json', () => {
  it('knows every guided missile in aircraft.json under the same name, and guides it the same way', () => {
    const used = new Map(planes.flatMap((a) => a.aam).map((w) => [w.name, w]))
    expect([...used.keys()].filter((n) => !missiles[n])).toEqual([])
    expect([...used.values()].filter((w) => missiles[w.name]!.guidance !== w.guidance).map((w) => w.name)).toEqual([])
  })
  it('has a plain sentence for each, and a switch-on distance for active ones only', () => {
    for (const [k, m] of Object.entries(missiles)) {
      expect(m.name).toBe(k)
      expect(m.use, k).toMatch(/^[A-Z].*\.$/)
      expect(m.activeKm !== undefined, k).toBe(m.guidance === 'arh')
    }
  })
  it('matches the values the game shows for known missiles', () => {
    expect(missiles['AIM-120A AMRAAM']).toMatchObject({ guidance: 'arh', rangeKm: 80, g: 35, datalink: true })
    expect(missiles['R-27ER']).toMatchObject({ guidance: 'sarh', g: 35, datalink: true })
    expect(missiles['AIM-7E Sparrow']!.datalink).toBeUndefined()
    expect(missiles['AIM-9B Sidewinder']!.guidance).toBe('ir')
  })
})

describe('bvr', () => {
  it('plans for every aircraft with a radar missile and for no other', () => {
    expect(armed.length).toBeGreaterThan(150)
    for (const a of planes) expect(bvr(a, missiles, planes) !== null, a.id).toBe(radar(a))
  })
  it('knows the radar of every aircraft it plans for', () => {
    const known = facts.aircraft as Record<string, { radar?: unknown }>
    expect(armed.filter((a) => !known[a.id]?.radar).map((a) => a.id)).toEqual([])
  })
  it('never leaves text empty, broken or repeated', () => {
    for (const [id, p] of plans) {
      expect(p.steps.length, id).toBeGreaterThanOrEqual(3)
      expect(p.steps.length, id).toBeLessThanOrEqual(5)
      expect(p.avoid.length, id).toBeGreaterThan(0)
      expect(p.standing.map((s) => s.tier), id).toEqual(['same', 'up', 'down'])
      expect(new Set([...p.steps, ...p.avoid]).size, id).toBe(p.steps.length + p.avoid.length)
      for (const t of text(p)) {
        expect(t.trim().length, id).toBeGreaterThan(10)
        expect(t, id).not.toMatch(/undefined|NaN|Infinity|null|\s\s|[!—]| 0 km/)
      }
      expect(p.headline, id).not.toMatch(/\.$/)
    }
  })
  it('knows the 60 m ceiling for every radar missile it warns about', () => {
    const known = facts.missiles as Record<string, { multipath?: number }>
    expect(Object.values(missiles).filter((m) => ['sarh', 'arh'].includes(m.guidance) && known[m.name]?.multipath !== 60).map((m) => m.name)).toEqual([])
  })
  it('ranks radar missiles first and each missile once', () => {
    for (const [id, p] of plans) {
      const kinds = p.ranked.map((r) => ['sarh', 'arh'].includes(missiles[r.name]!.guidance))
      expect(kinds, id).toEqual([...kinds].sort((x, y) => Number(y) - Number(x)))
      expect(new Set(p.ranked.map((r) => r.name)).size, id).toBe(p.ranked.length)
    }
  })
  it('does not contradict itself', () => {
    for (const [id, p] of plans) {
      const steps = p.steps.join(' ')
      if (p.height === 'low') expect(steps, id).not.toMatch(/Climb first|medium height/)
      if (p.height === 'high') expect(p.steps[0], id).toMatch(/^Climb/)
      if (/^Climb/.test(p.headline)) expect(p.height, id).toBe('high')
      if (guidance(p) === 'arh') {
        expect(steps, id).toMatch(/turn away/)
        expect(steps, id).not.toMatch(/Hold the lock until impact/)
      } else expect(steps, id).toMatch(/Hold the lock until impact|Keep the lock/)
    }
  })
  it('gives different plans to semi-active and active, and to weak and strong radars', () => {
    expect(plan('f_15a').steps).not.toEqual(plan('f_15c_msip2').steps)
    expect(guidance(plan('f_15a'))).toBe('sarh')
    expect(guidance(plan('f_15c_msip2'))).toBe('arh')
    // Pulse radar without course updates against pulse-Doppler radar with them
    const weak = plan('f-4e')
    const strong = plan('mig_29_9_12')
    expect(weak.steps.filter((s) => strong.steps.includes(s)).length).toBeLessThanOrEqual(1)
    expect(weak.steps[0]).toMatch(/look up/)
    expect(new Set([...plans.values()].map((p) => p.steps.join())).size).toBeGreaterThan(80)
  })
  it('does not call a short-range radar missile a long-range weapon', () => {
    const p = plan('mig-21_bis_sau')
    expect(p.headline).toMatch(/up close/)
    expect(p.standing.every((s) => s.verdict !== 'ahead')).toBe(true)
  })
  it('never sends a jet without a gun into a gun fight', () => {
    for (const a of armed.filter((x) => !x.guns.length)) expect(text(plan(a.id)).join(' '), a.id).not.toMatch(/guns/)
  })
  it('works without peers and does not change its input', () => {
    const a = armed[0]!
    const before = JSON.stringify(a)
    expect(bvr(a, missiles, [])!.standing).toHaveLength(3)
    expect(JSON.stringify(a)).toBe(before)
  })
  it('shortens names for running text', () => {
    expect(shortName('AIM-7E-2 Sparrow (Dogfight)')).toBe('AIM-7E-2')
    expect(shortName('R-27ER')).toBe('R-27ER')
  })
})

describe('bvr guides', () => {
  const scenes = ['bvr-climb', 'bvr-launch', 'bvr-crank', 'bvr-defend', 'bvr-low', 'notch', 'flare']
  it('are complete and follow the writing rules', () => {
    expect(guides.length).toBeGreaterThanOrEqual(8)
    expect(new Set(guides.map((g) => g.id)).size).toBe(guides.length)
    for (const g of guides) {
      expect(g.branch).toBe('air')
      expect(g.sections.every((x) => x.body.join('').length > 0), g.id).toBe(true)
      for (const s of g.sections) {
        expect(s.body.length, g.id).toBeGreaterThan(0)
        expect(scenes, `${g.id}: ${s.title}`).toContain(s.scene)
      }
      expect(JSON.stringify([g.title, g.summary, g.sections]), g.id).not.toMatch(/[!—]/)
    }
  })
  it('explain the special words before using them alone', () => {
    const all = JSON.stringify(guides.map((g) => g.sections))
    for (const [word, meaning] of [['cranking', 'edge of your radar screen'], ['notching', 'exactly sideways'], ['Chaff', 'cloud of metal strips'], ['uptier', 'rated higher'], ['Semi-active', 'echo of your radar'], ['warning receiver', 'round display']] as const) {
      expect(all, word).toContain(word)
      expect(all, word).toContain(meaning)
    }
  })
  it('keep sentences short', () => {
    const long = guides.flatMap((g) => g.sections.flatMap((s) => [...s.body, ...(s.steps ?? []), s.avoid ?? '']))
      .flatMap((t) => t.split(/(?<=[.?]) /)).filter((t) => t.split(' ').length > 26)
    expect(long).toEqual([])
  })
  it('do not share an id with another guide file', () => {
    const others = ['start', 'tanks', 'air', 'air-pros', 'ships'].filter((f) => existsSync(new URL(`../src/content/${f}.json`, import.meta.url)))
      .flatMap((f) => read<Guide[]>(`src/content/${f}.json`)).map((g) => g.id)
    expect(guides.filter((g) => others.includes(g.id)).map((g) => g.id)).toEqual([])
  })
})
