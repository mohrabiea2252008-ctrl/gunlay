import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { odds, simulate, survey } from '../src/sim/engine'
import { around, groundOf, outside, route, sees } from '../src/sim/ground'
import { SCENARIOS } from '../src/sim/scenarios'
import type { ScenarioId, SimEvent, SimInput, SimRun, XY } from '../src/sim/types'
import type { Vehicle, Weapon } from '../src/types'

const load = (f: string) => JSON.parse(readFileSync(new URL(`../public/data/${f}.json`, import.meta.url), 'utf8'))
const vehicles: Vehicle[] = load('vehicles')
const data: SimInput['data'] = { weapons: Object.fromEntries((load('weapons') as Weapon[]).map((w) => [w.id, w])), stats: load('tank-stats'), armour: load('armour') }
const get = (id: string) => vehicles.find((v) => v.id === id)!
const ALL = Object.keys(SCENARIOS) as ScenarioId[]
const TIGER = get('germ_pzkpfw_vi_ausf_h1_tiger'), M18 = get('us_m18_hellcat'), M1 = get('us_m1_abrams')
const SHERMAN = get('us_m4a3e8_76w_sherman'), JUMBO = get('us_m4a3e2_sherman_jumbo')
const run = (me: Vehicle, foe: Vehicle, scenario: ScenarioId, seed: number) => simulate({ me, foe, scenario, seed, data })
const dice = (s: number) => () => (s = (s * 48271) % 2147483647) / 2147483647

const RESULT = ['through', 'stopped', 'bounce', 'miss', 'cover']
const EFFECT = ['crew', 'gun', 'tracks', 'fire-start', 'out']

/** What is wrong with a fight, or nothing. */
function faults(r: SimRun, scenario: ScenarioId, names: string[] = []): string[] {
  const bad = new Set<string>()
  const g = groundOf(SCENARIOS[scenario])
  if (!(r.seconds > 1 && r.seconds <= (scenario === 'long' ? 226 : 151))) bad.add(`lasts ${r.seconds} s`)
  for (const f of r.frames) {
    for (const s of [f.me, f.foe]) {
      if (![...s.at, s.hull, s.gun, s.v, s.load, s.crew].every(Number.isFinite)) bad.add('a number is missing')
      if (s.load < 0 || s.load > 1 || s.crew < 0 || s.crew > s.crewMax || !s.doing) bad.add('impossible state')
      if (s.at[0] < 0 || s.at[1] < 0 || s.at[0] > g.w || s.at[1] > g.h) bad.add('off the map')
      if (g.solid.some((b) => outside(b, ...s.at) < 2)) bad.add('inside a building')
    }
    for (const s of f.shells) if (g.solid.some((b) => outside(b, ...s.at) < -0.01)) bad.add('a round inside a building')
  }
  let t = 0
  // One vehicle has an exclamation mark in its name.
  const plain = (text: string) => names.reduce((s, n) => s.replaceAll(n, 'it'), text)
  for (const e of r.events) {
    if (e.t < t) bad.add('events out of order')
    t = e.t
    if (/undefined|NaN|Infinity|!/.test(plain(e.text)) || !e.text.endsWith('.')) bad.add(`text: ${e.text}`)
  }
  if (/undefined|NaN|!/.test(plain(r.why))) bad.add(`why: ${r.why}`)
  const last = r.frames.at(-1)!
  if (r.winner !== (last.me.dead === last.foe.dead ? null : last.foe.dead ? 'me' : 'foe')) bad.add('the winner does not fit the last frame')
  return [...bad]
}

/** Every effect needs a hit before it at the same moment, every hit a shot before it. A fire may cost crew later on. */
function misordered(events: SimEvent[]): string[] {
  const bad: string[] = []
  const fired = new Set<string>()
  events.forEach((e, i) => {
    if (e.kind === 'fire') fired.add(e.by)
    if (RESULT.includes(e.kind) && !fired.has(e.by)) bad.push(`no shot before: ${e.text}`)
    if (EFFECT.includes(e.kind) && !/fire costs|by the fire/.test(e.text)) {
      let j = i - 1
      while (j >= 0 && EFFECT.includes(events[j]!.kind)) j--
      const hit = events[j]
      if (!hit || !RESULT.includes(hit.kind) || hit.t !== e.t || hit.by !== e.by) bad.push(`no hit before: ${e.text}`)
    }
  })
  return bad
}

describe('every vehicle', () => {
  // Four parts, so that no single one takes long.
  for (let part = 0; part < 4; part++) it(`fights a random other without a fault, part ${part + 1}`, () => {
    const roll = dice(part + 11)
    const bad: string[] = []
    vehicles.forEach((me, i) => {
      if (i % 4 !== part) return
      const foe = vehicles[Math.floor(roll() * vehicles.length)]!
      for (const k of [i, i + 3]) {
        const scenario = ALL[k % ALL.length]!
        const r = run(me, foe, scenario, i * 31 + k)
        for (const f of [...faults(r, scenario, [me.name, foe.name]), ...misordered(r.events)]) bad.push(`${me.id} v ${foe.id}, ${scenario}: ${f}`)
      }
    })
    expect(bad).toEqual([])
  }, 60000)
})

describe('one fight', () => {
  it('is the same again with the same seed, and another with another seed', () => {
    for (const s of ALL) expect(run(TIGER, M18, s, 5)).toEqual(run(TIGER, M18, s, 5))
    expect(run(TIGER, M18, 'open', 5)).not.toEqual(run(TIGER, M18, 'open', 6))
  })

  it('tells causes before effects', () => {
    let kills = 0
    for (const s of ALL) for (let seed = 1; seed <= 15; seed++) {
      const { events } = run(TIGER, M18, s, seed)
      expect(misordered(events)).toEqual([])
      const out = events.find((e) => e.kind === 'out' && !/by the fire/.test(e.text))
      if (!out) continue
      kills++
      const same = events.filter((e) => e.t === out.t && e.by === out.by && [...RESULT, ...EFFECT].includes(e.kind)).map((e) => e.kind)
      expect(same[0]).toBe('through')
      expect(same.at(-1)).toBe('out')
    }
    expect(kills).toBeGreaterThan(30)
  })

  it('starts with neither side seen, and nobody fires before it has seen something', () => {
    for (const s of ALL) for (let seed = 1; seed <= 8; seed++) {
      const r = run(M1, TIGER, s, seed)
      expect([r.frames[0]!.me.seen, r.frames[0]!.foe.seen]).toEqual([false, false])
      for (const by of ['me', 'foe']) {
        const shot = r.events.findIndex((e) => e.kind === 'fire' && e.by === by)
        if (shot >= 0) expect(r.events.slice(0, shot).some((e) => e.kind === 'spot' && e.by === by)).toBe(true)
      }
    }
  })
})

describe('the ground', () => {
  it('stops sight and rounds at a building, and routes go round it', () => {
    const g = groundOf(SCENARIOS.corner)
    const a: XY = [115, 40], b: XY = [115, 130]
    expect(sees(g, ...a, ...b)).toBe(false)
    expect(route(g, a, b).length).toBeGreaterThan(1)
    // faults() looks for a round inside a building in every frame.
    let cover = 0
    for (let seed = 1; seed <= 40; seed++) for (const s of ['corner', 'crossroads'] as const) {
      const r = run(M1, M1, s, seed)
      expect(faults(r, s)).toEqual([])
      cover += [r, run(SHERMAN, TIGER, s, seed), run(M18, TIGER, s, seed)].flatMap((q) => q.events).filter((e) => e.kind === 'cover').length
    }
    expect(cover).toBeGreaterThan(0)
  })

  it('is the same for both sides where the scenario is even', () => {
    for (const id of ['open', 'corner', 'ridge', 'long'] as const) {
      const { size, cover, start } = SCENARIOS[id]
      const has = (at: XY[]) => cover.some((c) => c.at.length === at.length && c.at.every(([x, y]) => at.some(([u, v]) => Math.abs(x - u) + Math.abs(y - v) < 0.01)))
      for (const c of cover) expect(has(c.at.map(([x, y]): XY => [size[0] - x, size[1] - y]))).toBe(true)
      expect(start.foe.at).toEqual([size[0] - start.me.at[0], size[1] - start.me.at[1]])
    }
  })
})

describe('odds', () => {
  it('add up, repeat, and come out the same in slices', () => {
    const input = { me: TIGER, foe: SHERMAN, scenario: 'open' as const, data }
    const o = odds(input, 60)
    expect(o.runs).toBe(60)
    expect(o.me + o.foe + o.none).toBe(60)
    expect(odds(input, 60)).toEqual(o)
    const parts = [survey(input, 25), survey(input, 35, 25)]
    expect(parts[0]!.odds.me + parts[1]!.odds.me).toBe(o.me)
    expect(parts.flatMap((p) => p.wins)).toEqual(survey(input, 60).wins)
  })

  it('are near even for two of the same tank where the ground is even', () => {
    for (const v of [M1, TIGER, M18]) for (const scenario of ['open', 'corner', 'ridge', 'long', 'crossroads'] as const) {
      const o = odds({ me: v, foe: v, scenario, data }, 500)
      expect(Math.abs(o.me - o.foe) / (o.me + o.foe), `${v.id} ${scenario} ${o.me}:${o.foe}`).toBeLessThan(0.18)
      expect(o.none / o.runs, `${v.id} ${scenario} undecided`).toBeLessThan(0.36)
    }
  }, 60000)

  it('favour the clearly stronger tank from either side', () => {
    for (const scenario of ALL) {
      const a = odds({ me: M1, foe: TIGER, scenario, data }, 100), b = odds({ me: TIGER, foe: M1, scenario, data }, 100)
      expect(a.me, scenario).toBeGreaterThan(3 * a.foe)
      expect(b.foe, scenario).toBeGreaterThan(b.me)
    }
  })
})

describe('choosing who wins', () => {
  it('finds real fights, and the seed plays the same one again', () => {
    for (const scenario of ['corner', 'open'] as const) {
      const { odds: o, wins } = survey({ me: SHERMAN, foe: TIGER, scenario, data }, 60)
      expect(wins.filter((w) => w.side === 'me')).toHaveLength(o.me)
      expect(wins.filter((w) => w.side === 'foe')).toHaveLength(o.foe)
      for (const w of wins.slice(0, 12)) { const r = run(SHERMAN, TIGER, scenario, w.seed); expect([r.winner, r.how]).toEqual([w.side, w.how]) }
    }
  })
  it('gives the weaker tank a fight it wins, and not the same one each time', () => {
    const mine = survey({ me: SHERMAN, foe: TIGER, scenario: 'corner', data }, 100).wins.filter((w) => w.side === 'me')
    expect(new Set(mine.map((w) => w.seed)).size).toBeGreaterThan(5)
    expect(new Set(mine.map((w) => w.how)).size).toBeGreaterThan(1)
  })
})
describe('how they fight', () => {
  it('uses a ridge with only the turret showing, and never parks on top of it', () => {
    // Its opening shots: later on it may have to go out and look.
    let down = 0, top = 0, fired = 0
    const { ridges } = groundOf(SCENARIOS.ridge)
    for (let seed = 1; seed <= 30; seed++) {
      const r = run(JUMBO, TIGER, 'ridge', seed)
      for (const e of r.events.filter((q) => q.kind === 'fire' && q.by === 'me').slice(0, 2)) {
        const f = r.frames[Math.min(Math.round(e.t / r.dt), r.frames.length - 1)]!
        fired++
        if (f.me.hullDown) down++
        if (ridges.some((b) => outside(b, ...f.me.at) < 0)) top++
      }
    }
    expect(fired).toBeGreaterThan(20)
    expect(down / fired).toBeGreaterThan(0.6)
    expect(top / fired).toBeLessThan(0.1)
  })
  it('goes round out of sight where there is something to hide behind', () => {
    const g = groundOf(SCENARIOS.flank), { me, foe } = SCENARIOS.flank.start
    const way = around(g, me.at, foe.at, Math.PI, 90)!
    const seen = (path: XY[]) => { let n = 0, all = 0, a = me.at; for (const b of path) { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let d = 0; d < l; d += 2) { all++; if (sees(g, ...foe.at, a[0] + ((b[0] - a[0]) * d) / l, a[1] + ((b[1] - a[1]) * d) / l)) n++ } a = b } return n / all }
    expect(seen(way)).toBeLessThan(0.45)
    expect(seen(way)).toBeLessThan(seen([foe.at]))
  })
  const share = (me: Vehicle, foe: Vehicle, doing: RegExp) => {
    let n = 0
    for (const s of ALL) for (let seed = 1; seed <= 15; seed++) if (run(me, foe, s, seed * 7919).frames.some((f) => doing.test(f.me.doing))) n++
    return n / (15 * ALL.length)
  }
  it('a Tiger H1 angles its hull against a gun that angling stops, and an M18 does not', () => {
    expect(share(TIGER, SHERMAN, /angl/i)).toBeGreaterThan(0.6)
    expect(share(M18, TIGER, /angl/i)).toBe(0)
  })
  it('an M18 gets through a Tiger H1 from the front, so neither has to go round', () => {
    expect(share(M18, TIGER, /Going round/)).toBeLessThan(0.2)
    expect(share(TIGER, M18, /Going round/)).toBeLessThan(0.2)
  })
  it('a Tiger H1 tries a Jumbo low or at the tracks, never at the thick upper plate, and goes round', () => {
    let low = 0, high = 0
    for (let seed = 1; seed <= 20; seed++) for (const e of run(TIGER, JUMBO, 'open', seed).events) if (e.by === 'me' && e.kind === 'fire') { if (/at the (tracks|lower front plate|hull side)/.test(e.text)) low++; if (/upper front plate/.test(e.text)) high++ }
    expect(low).toBeGreaterThan(10)
    expect(high).toBeLessThan(low / 5)
    expect(share(TIGER, JUMBO, /Going round/)).toBeGreaterThan(0.8)
  })
  it('a vehicle with nothing but anti-aircraft missiles never fires at a tank', () => {
    for (let seed = 1; seed <= 5; seed++) expect(run(get('cn_antelope_tc_1l_ads'), M1, 'open', seed).events.some((e) => e.by === 'me' && e.kind === 'fire')).toBe(false)
  })
})
