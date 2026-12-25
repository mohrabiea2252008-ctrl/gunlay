import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { artFor } from '../src/ascii/art'
import { battleScene, camera, clock, decisive, groundOf, shots, stateAt, topOf } from '../src/ascii/battle'
import { GLYPHS, SX, SY, makeTable, toGrid } from '../src/ascii/convert'
import { captionAt, glance, path, recoil, strike } from '../src/ascii/math'
import { SCENES } from '../src/ascii/scenes'
import { simulate } from '../src/sim/engine'
import { SCENARIOS } from '../src/sim/scenarios'
import type { ScenarioId, SimRun } from '../src/sim/types'
import type { Vehicle, Weapon } from '../src/types'

const read = (f: string) => JSON.parse(readFileSync(`public/data/${f}`, 'utf8'))
const vehicles: Vehicle[] = read('vehicles.json')
const weapons: Record<string, Weapon> = Object.fromEntries((read('weapons.json') as Weapon[]).map((w) => [w.id, w]))
const stats = read('tank-stats.json'), armour = read('armour.json')
const V = (id: string) => vehicles.find((v) => v.id === id)!
const fight = (scenario: ScenarioId, seed: number): SimRun => simulate({ me: V('germ_pzkpfw_vi_ausf_h1_tiger'), foe: V('ussr_t_80b'), scenario, seed, data: { weapons, stats, armour } })
const runs = (Object.keys(SCENARIOS) as ScenarioId[]).flatMap((id) => [1, 2, 3].map((seed) => [id, seed, fight(id, seed)] as const))

describe('motion', () => {
  it('starts and stops at rest', () => {
    const f = path([[0, 0], [1, 10]])
    expect(f(0)).toBe(0); expect(f(1)).toBe(10); expect(f(0.01)).toBeLessThan(0.01); expect(f(5)).toBe(10)
  })
  it('kicks the barrel back and lets it return', () => { expect(recoil(-1)).toBe(0); expect(recoil(0.05)).toBe(1); expect(recoil(0.75)).toBeCloseTo(0) })
  it('strikes the front of a small angle and the side of a large one', () => { expect(strike(10, 3.2, 1.8).plate).toBe('front'); expect(strike(60, 3.2, 1.8).plate).toBe('side') })
  it('glances off at the angle it came in', () => { const [x, y] = glance([1, 0], [Math.SQRT1_2, Math.SQRT1_2]); expect(x).toBeCloseTo(0); expect(y).toBeCloseTo(1) })
})

describe('characters', () => {
  const N = SX * SY, raw = new Float32Array(GLYPHS.length * N)
  for (let g = 0; g < GLYPHS.length; g++) raw.fill(g / GLYPHS.length, g * N, (g + 1) * N)
  it('leaves empty cells empty and gives bright ones a denser character', () => {
    const px = new Uint8ClampedArray(3 * SX * SY * 4)
    for (let y = 0; y < SY; y++) for (let x = SX; x < 3 * SX; x++) px.set([x < 2 * SX ? 50 : 250, x < 2 * SX ? 50 : 250, x < 2 * SX ? 50 : 250, 255], (y * 3 * SX + x) * 4)
    const g = toGrid(px, 3, 1, makeTable(raw), { detail: 0 })
    expect(g.glyph[0]).toBe(0); expect(g.solid[0]).toBe(0); expect(g.solid[1]).toBe(1); expect(g.glyph[2]!).toBeGreaterThan(g.glyph[1]!)
  })
  it('finds a drawing for every vehicle', () => { for (const v of vehicles) expect(artFor(v)).toBeTruthy() })
})

describe('lessons', () => {
  it('run 5 to 9 seconds with captions in order', () => {
    expect(new Set(SCENES.map((s) => s.id)).size).toBe(SCENES.length)
    for (const s of SCENES) {
      expect(s.duration, s.id).toBeGreaterThanOrEqual(5); expect(s.duration, s.id).toBeLessThanOrEqual(9)
      expect(s.captions[0]!.at, s.id).toBe(0)
      s.captions.forEach((c, i) => expect(c.at, s.id).toBeGreaterThanOrEqual(s.captions[i - 1]?.at ?? 0))
      expect(captionAt(s.captions, 1)).toBe(s.captions.at(-1))
    }
  })
})

describe('battle', () => {
  it.each(runs)('%s, seed %i: time maps both ways, never faster than four times', (_id, _seed, run) => {
    const c = clock(run)
    let last = -1
    for (let s = 0; s <= run.seconds; s += 0.37) {
      const t = c.sceneAt(s)
      expect(t).toBeGreaterThan(last); last = t
      expect(c.simAt(t)).toBeCloseTo(s, 5)
      expect(c.rateAt(s)).toBeGreaterThanOrEqual(1); expect(c.rateAt(s)).toBeLessThanOrEqual(4)
    }
    for (const e of run.events) if (e.kind === 'fire') expect(c.rateAt(e.t)).toBe(1)
  })
  it.each(runs)('%s, seed %i: the camera keeps both tanks in the picture and never jumps', (_id, _seed, run) => {
    const W = 40, H = 13, at = camera(run, W, H, 2.4)
    let last = at(0)
    for (let i = 0; i < run.frames.length; i++) {
      const c = at(i * run.dt), f = run.frames[i]!
      for (const t of [f.me, f.foe]) { expect(Math.abs(t.at[1] - c.u) * c.k).toBeLessThanOrEqual(W + 0.01); expect(Math.abs(t.at[0] - c.v) * c.k).toBeLessThanOrEqual(H + 0.01) }
      expect(Math.abs(c.k / last.k - 1)).toBeLessThan(0.15); expect(Math.hypot(c.u - last.u, c.v - last.v) * c.k).toBeLessThan(4)
      last = c
    }
  })
  it.each(runs)('%s, seed %i: every shot is drawn once and in order', (_id, _seed, run) => {
    const list = shots(run)
    expect(list.length).toBe(run.events.filter((e) => e.kind === 'fire').length)
    for (const s of list) { expect(s.end).toBeGreaterThanOrEqual(s.t); expect(s.to.every(Number.isFinite)).toBe(true) }
  })
  it('turns the short way between frames', () => {
    const f = structuredClone(runs[0]![2].frames[0]!), g = structuredClone(f)
    f.me.hull = 350; g.me.hull = 10
    expect(((stateAt({ frames: [f, g], dt: 0.1 }, 'me', 0.05).hull % 360) + 360) % 360).toBeCloseTo(0, 5)
  })
  it('gives the page a scene with matching times', () => {
    const run = runs[0]![2], s = battleScene(run, SCENARIOS.open, { me: 'Tiger H1', foe: 'T-80B' })
    expect(s.secondsAt(s.progressAt(5))).toBeCloseTo(5, 5); expect(s.secondsAt(1)).toBe(run.seconds)
    expect(s.secondsAt(s.still)).toBeCloseTo(Math.min(decisive(run), run.seconds), 3)
    expect(s.captions[0]!.text).toBe(SCENARIOS.open.line); expect(s.captions.at(-1)!.text).toBe(run.why)
  })
  it('sizes tanks from the files', () => {
    const top = (id: string) => topOf(V(id), stats[id], weapons), tiger = top('germ_pzkpfw_vi_ausf_h1_tiger'), stug = top('germ_stug_iii_ausf_g'), wheels = top('it_b1_centauro')
    expect(tiger.turret).toBe(true); expect(stug.turret).toBe(false); expect(wheels.wheels).toBe(true); expect(tiger.length).toBeGreaterThan(stug.length)
    for (const v of vehicles) { const t = topOf(v, stats[v.id], weapons); expect(t.length > 2 && t.length < 11 && t.width > 1 && t.barrel >= 0 && t.barrel < 7, v.id).toBe(true) }
  })
  it('draws ground only where something stands or grows', () => {
    const at = groundOf(SCENARIOS.corner.cover)
    expect(at(84, 115, 1, 1, 0, 0)).toBeGreaterThan(0) // inside the first house: world x 115, y 84
  })
})
