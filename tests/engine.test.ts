import { describe, expect, it } from 'vitest'
import { elevationForSight, fire, MIL, penAt, rangeTable, simulate, solve } from '../src/engine'
import type { Shell } from '../src/types'

const G = 9.81
const deg = 180 / Math.PI
const shell = (name: string, v0: number, mass: number, dragCaliber: number, cx: number, maxDistance: number | null = 15000, more: Partial<Shell> = {}): Shell =>
  ({ id: name, name, kind: 'AP', rawType: '', caliber: dragCaliber, dragCaliber, mass, v0, cx, maxDistance, ...more })
const dragK = (s: Shell) => (1.225 * s.cx * Math.PI * s.dragCaliber ** 2) / 8 / s.mass

// Values from the game files. 0.35 stands in for shells that state no Cx.
const br412b = shell('BR-412B', 895, 15.88, 0.1, 0.395)
const br412d = shell('BR-412D', 887, 15.88, 0.1, 0.395)
const dm53 = shell('DM53', 1750, 5, 0.023, 0.74, 10000)
const pg9 = shell('PG-9', 665, 2.6, 0.073, 0.35, 7000)
const howitzer = shell('75 mm M66', 304, 6.02, 0.075, 0.35, 7000)
const mortar = shell('mortar', 130, 15.6, 0.12, 0.35, 7000)
const mg = shell('12.7 mm', 850, 0.048, 0.0127, 0.35, 5000)
const autocannon = shell('20 mm DM43', 1100, 0.111, 0.02, 0.35, 5000)
const all = [br412b, br412d, dm53, pg9, howitzer, mortar, mg, autocannon]
const sturmtiger = shell('380 mm Spgr 4581', 50, 345, 0.38, 0.705, 6000, { kind: 'ROCKET', rocket: { thrust: 35587.5, burnTime: 2, endSpeed: 250, massEnd: 308.5 } })
const hydra = shell('Hydra M247', 0, 10.16, 0.07, 1.5, 6200, { kind: 'ROCKET', rocket: { thrust: 6064, burnTime: 1.1, endSpeed: 739, massEnd: 6.98 } })
const tow = shell('TOW', 55, 18.82, 0.127, 1.7, 3000, { kind: 'ATGM', guided: true, rocket: { thrust: 2800, burnTime: 1.6, endSpeed: 299, massEnd: 16.32 } })

const end = (s: Shell, e: number, opts?: Parameters<typeof simulate>[2]) => simulate(s, e, opts).points.at(-1)!

describe('integration', () => {
  it('matches the closed form in a vacuum', () => {
    const s = shell('vacuum', 300, 10, 0.1, 0, null)
    for (const e of [1, 15, 45, 80]) {
      const p = end(s, e)
      expect(p.x).toBeCloseTo((300 ** 2 * Math.sin((2 * e) / deg)) / G, 4)
      expect(p.t).toBeCloseTo((2 * 300 * Math.sin(e / deg)) / G, 6)
      expect(p.v).toBeCloseTo(300, 6)
    }
  })

  it('matches the closed-form flat-fire solution with drag', () => {
    for (const s of [br412b, dm53, pg9]) {
      const k = dragK(s)
      for (const x of [500, 1500]) {
        const p = end(s, 0, { maxX: x, minY: -1000 })
        const drop = (G / (2 * s.v0 ** 2)) * ((Math.exp(2 * k * x) - 1 - 2 * k * x) / (2 * k * k))
        expect(p.x).toBeCloseTo(x, 6)
        expect(p.t / ((Math.exp(k * x) - 1) / (k * s.v0))).toBeCloseTo(1, 3)
        expect(-p.y / drop).toBeCloseTo(1, 2)
      }
    }
  })

  it('has converged: a ten times finer step changes nothing that matters', () => {
    for (const s of [...all, sturmtiger, hydra]) {
      const coarse = end(s, 5), fine = end(s, 5, { dt: 0.002 })
      expect(Math.abs(coarse.x - fine.x)).toBeLessThan(s.rocket ? 0.5 : 0.001)
    }
  })

  it('stops at maxX, minY and the distance at which the game deletes the round', () => {
    expect(end(br412b, 10, { maxX: 1234 }).x).toBeCloseTo(1234, 6)
    expect(end(br412b, 0, { minY: -5 }).y).toBeCloseTo(-5, 6)
    const p = end(dm53, 20)
    expect(Math.hypot(p.x, p.y)).toBeCloseTo(10000, 3)
  })
})

describe('against War Thunder', () => {
  // wiki.warthunder.com unit pages, read 2026-12-24: penetration at 10, 100, 500, 1000, 1500 and 2000 m.
  // With the De Marre exponent from the game files, P(d)/P(10 m) = (v(d)/v(10 m))^1.43, so each row gives the speed at range.
  const cards: [Shell, number[]][] = [
    [shell('BR-412', 895, 15.88, 0.1, 0.658), [218, 212, 189, 164, 142, 123]],
    [br412b, [218, 215, 201, 184, 169, 155]],
    [br412d, [239, 236, 220, 202, 185, 170]],
    [shell('BR-471', 795, 25, 0.122, 0.59469), [205, 201, 182, 161, 143, 126]],
    [shell('BR-471D', 800, 25, 0.122, 0.35), [230, 227, 215, 200, 186, 173]],
    [shell('BR-472, no Cx stated', 950, 25, 0.122, 0.35), [295, 292, 275, 256, 239, 222]],
  ]
  it.each(cards.map(([s, p]) => [s.name, s, p] as const))('%s loses speed as on the stat card', (_n, s, p) => {
    const v = (x: number) => end(s, 0, { maxX: x, minY: -1000 }).v
    ;[100, 500, 1000, 1500, 2000].forEach((d, i) => {
      const predicted = p[0]! * (v(d) / v(10)) ** 1.43
      expect(Math.abs(predicted - p[i + 1]!)).toBeLessThan(1.6) // both ends of the ratio are rounded to 1 mm
    })
  })

  it('PG-9 drop agrees with range marks measured in the game to 0.25 mil', () => {
    // github.com/andrewandjelic/wt-ranging-sights, MEASURED_DROPS, read off in-game screenshots.
    const marks: Record<number, number> = { 200: 2.43, 400: 4.98, 600: 7.85, 800: 10.88, 1000: 14.28, 1200: 17.99, 1400: 22.1, 1600: 26.6 }
    for (const row of rangeTable(pg9, 1600, 200)) expect(Math.abs(row.mil - marks[row.range]!)).toBeLessThan(0.25)
  })
})

describe('solve', () => {
  it('round trips through simulate for both arcs, over many shells, ranges and heights', () => {
    let arcs = 0
    for (const s of all) for (const range of [5, 50, 400, 1200, 2500, 4000]) for (const dh of [-150, -20, 0, 20, 150]) {
      const q = solve(s, { range, dh })
      if (q.status !== 'ok') continue
      for (const arc of [q.low, q.high]) {
        if (!arc) continue
        arcs++
        const p = end(s, arc.elevationDeg, { maxX: range, minY: -Infinity })
        // Near-vertical high arcs turn a rounding error in angle into metres of height, so compare the miss square to the path.
        const slope = Math.cos(arc.impactAngleDeg / deg)
        expect(Math.abs(p.x - range) + Math.abs(p.y - dh) * slope, `${s.name} ${range} m ${dh} m`).toBeLessThan(0.02)
        expect(p.t).toBeCloseTo(arc.tof, 2)
      }
    }
    expect(arcs).toBeGreaterThan(250)
  })

  it('finds a solution exactly when a brute-force sweep of the gun does', () => {
    for (const s of [mortar, howitzer, mg]) for (const dh of [-200, 0, 300]) for (const range of [300, 1200, 1700, 3000, 5200]) {
      let best = -Infinity
      for (let e = -60; e < 90; e += 0.25) {
        const p = end(s, e, { maxX: range, minY: -1000 })
        if (p.x > range - 1e-6) best = Math.max(best, p.y - dh)
      }
      if (Math.abs(best) > 2) expect(solve(s, { range, dh }).status, `${s.name} ${range} ${dh}`).toBe(best > 0 ? 'ok' : 'out-of-range')
    }
  })

  it('gives the vacuum pair of angles', () => {
    const s = shell('vacuum', 100, 10, 0.1, 0, null)
    const q = solve(s, { range: 800, dh: 0 })
    const e = (Math.asin((G * 800) / 100 ** 2) / 2) * deg
    expect(q.low!.elevationDeg).toBeCloseTo(e, 6)
    expect(q.high!.elevationDeg).toBeCloseTo(90 - e, 6)
    expect(q.maxRange).toBeCloseTo(100 ** 2 / G, 1)
    expect(q.low!.apex).toBeCloseTo((100 * Math.sin(e / deg)) ** 2 / 2 / G, 3)
  })

  it('separates the line of sight from the holdover uphill and downhill', () => {
    const flat = solve(br412b, { range: 1500, dh: 0 })
    const up = solve(br412b, { range: 1500, dh: 100 })
    const down = solve(br412b, { range: 1500, dh: -100 })
    expect(up.lineOfSightDeg).toBeCloseTo(-down.lineOfSightDeg, 9)
    expect(up.low!.elevationDeg).toBeGreaterThan(flat.low!.elevationDeg)
    expect(down.low!.elevationDeg).toBeLessThan(flat.low!.elevationDeg)
    for (const q of [flat, up, down]) {
      expect(q.holdoverMil).toBeCloseTo((q.low!.elevationDeg - q.lineOfSightDeg) * MIL.perDegree, 9)
      expect(Math.abs(q.sightRange - 1500)).toBeLessThan(15)
    }
    expect(flat.sightRange).toBeCloseTo(1500, 2)
  })

  it('reports out of range and names the limit', () => {
    const q = solve(mortar, { range: 5000, dh: 0 })
    expect(q.status).toBe('out-of-range')
    expect(q.low ?? q.high).toBeUndefined()
    expect(q.sightRange).toBeNaN()
    expect(solve(mortar, { range: q.maxRange - 1, dh: 0 }).status).toBe('ok')
    expect(solve(mortar, { range: q.maxRange + 1, dh: 0 }).status).toBe('out-of-range')
    expect(solve(dm53, { range: 10001, dh: 0 }).status).toBe('out-of-range')
    expect(solve(dm53, { range: 3000, dh: 0 }).maxRange).toBeCloseTo(10000, 0)
  })

  it('offers no high arc that the game would delete on the way up', () => {
    expect(solve(dm53, { range: 2000, dh: 0 }).high).toBeUndefined()
    expect(solve({ ...dm53, maxDistance: null }, { range: 2000, dh: 0 }).high).toBeDefined()
  })

  it('respects gun elevation limits', () => {
    const pitch: [number, number] = [-5, 18]
    expect(solve(br412b, { range: 1500, dh: 0, pitch }).status).toBe('ok')
    expect(solve(br412b, { range: 1500, dh: 0, pitch }).high).toBeUndefined()
    const steep = solve(br412b, { range: 200, dh: 150, pitch })
    expect(steep.status).toBe('gun-limit')
    expect(steep.low!.elevationDeg).toBeGreaterThan(18)
    expect(solve(br412b, { range: 200, dh: -100, pitch }).status).toBe('gun-limit')
    // A mortar that cannot depress below 45 degrees only has its high arc.
    const q = solve(mortar, { range: 1000, dh: 0, pitch: [45, 85] })
    expect(q.status).toBe('ok')
    expect(q.low).toBeUndefined()
    expect(q.high!.elevationDeg).toBeGreaterThan(45)
    expect(q.sightRange).toBeNaN()
    // The maximum range is what the gun can lay, not what the shell could do.
    const limited = solve(howitzer, { range: 500, dh: 0, pitch: [-10, 10] }).maxRange
    expect(solve(howitzer, { range: limited - 1, dh: 0, pitch: [-10, 10] }).status).toBe('ok')
    expect(solve(howitzer, { range: limited + 1, dh: 0, pitch: [-10, 10] }).status).toBe('gun-limit')
  })

  it('stays finite at zero and very short range', () => {
    for (const range of [0, 0.2, 1, 3]) for (const dh of [0, 1, -1]) {
      const q = solve(br412b, { range, dh })
      expect(q.status).toBe('ok')
      expect(Number.isFinite(q.low!.elevationDeg)).toBe(true)
      expect(Math.abs(q.holdoverMil)).toBeLessThan(1)
      expect(Number.isFinite(q.sightRange)).toBe(true)
    }
  })
})

describe('range table and sight', () => {
  it('is monotonic for every shell', () => {
    for (const s of all) {
      const rows = rangeTable(s, 4000, 160)
      expect(rows[0]!.range).toBe(160)
      for (let i = 1; i < rows.length; i++) {
        const [a, b] = [rows[i - 1]!, rows[i]!]
        expect(b.elevationDeg).toBeGreaterThan(a.elevationDeg)
        expect(b.tof).toBeGreaterThan(a.tof)
        expect(b.drop).toBeGreaterThan(a.drop)
        if (s !== mortar && s !== howitzer && s !== mg) expect(b.v).toBeLessThan(a.v)
      }
    }
    expect(rangeTable(br412b, 4000, 160)).toHaveLength(25)
    expect(rangeTable(mortar, 4000, 160).at(-1)!.range).toBeLessThan(1700)
  })

  it('agrees with solve', () => {
    for (const row of rangeTable(pg9, 2000, 250)) expect(solve(pg9, { range: row.range, dh: 0 }).low!.elevationDeg).toBeCloseTo(row.elevationDeg, 6)
  })

  it('sight setting and elevation are inverse', () => {
    for (const s of [...all, sturmtiger]) for (const [range, dh] of [[300, 0], [1000, 40], [1300, -60]] as const) {
      const q = solve(s, { range, dh })
      if (q.low) expect(elevationForSight(s, q.sightRange, q.lineOfSightDeg)).toBeCloseTo(q.low.elevationDeg, 6)
    }
    expect(elevationForSight(br412b, 0, 3)).toBeCloseTo(3, 9)
  })
})

describe('fire', () => {
  it('hits when laid by solve', () => {
    for (const s of all) for (const dh of [-40, 0, 40]) {
      const q = solve(s, { range: 900, dh })
      for (const arc of [q.low, q.high]) if (arc) {
        const r = fire(s, { gunElevationDeg: arc.elevationDeg, range: 900, dh, targetHeight: 2.4 })
        expect(r.outcome, `${s.name} ${dh}`).toBe('hit')
        expect(r.impact.t).toBeCloseTo(arc.tof, 2)
        expect(r.missAlong).toBe(0)
      }
    }
  })

  it('one sight correction turns any wrong setting into a centred hit', () => {
    for (const s of [br412b, dm53, pg9, howitzer, mg]) for (const [range, dh] of [[600, 0], [1300, 60], [1300, -60], [2200, 5]] as const) for (const set of [0, 300, 800, 2600]) {
      const los = solve(s, { range, dh }).lineOfSightDeg
      const shot = (sight: number) => fire(s, { gunElevationDeg: elevationForSight(s, sight, los), range, dh, targetHeight: 2.4 })
      const first = shot(set)
      const second = shot(set + first.sightCorrection)
      expect(second.outcome, `${s.name} ${range} ${set}`).toBe('hit')
      expect(Math.abs(second.missVertical)).toBeLessThan(0.01)
      if (first.outcome === 'short') expect(first.sightCorrection).toBeGreaterThan(0)
      if (first.outcome === 'over') expect(first.sightCorrection).toBeLessThan(0)
    }
  })

  it('reads as the player would say it: set to 800, target at 1300, raise 500', () => {
    const r = fire(pg9, { gunElevationDeg: elevationForSight(pg9, 800, 0), range: 1300, dh: 0, targetHeight: 2.4 })
    expect(r.outcome).toBe('short')
    expect(r.sightCorrection).toBeCloseTo(500, 1)
    expect(r.missAlong).toBeLessThan(-300)
    expect(r.missVertical).toBeLessThan(0)
    const high = fire(pg9, { gunElevationDeg: elevationForSight(pg9, 1300, 0), range: 800, dh: 0, targetHeight: 2.4 })
    expect(high.outcome).toBe('over')
    expect(high.sightCorrection).toBeCloseTo(-500, 1)
    expect(high.missVertical).toBeGreaterThan(1.2)
    expect(high.missAlong).toBeGreaterThan(300)
  })

  it('is blocked by a ridge that a high arc clears', () => {
    const ground = (x: number) => -2 + 60 * Math.exp(-(((x - 700) / 60) ** 2))
    const q = solve(howitzer, { range: 1400, dh: -0.8 })
    const low = fire(howitzer, { gunElevationDeg: q.low!.elevationDeg, range: 1400, dh: -0.8, targetHeight: 2.4, terrain: ground })
    expect(low.outcome).toBe('blocked')
    expect(low.impact.x).toBeGreaterThan(550)
    expect(low.impact.x).toBeLessThan(700)
    expect(Math.abs(low.impact.y - ground(low.impact.x))).toBeLessThan(0.05)
    expect(low.sightCorrection).toBeCloseTo(0, 3)
    const high = fire(howitzer, { gunElevationDeg: q.high!.elevationDeg, range: 1400, dh: -0.8, targetHeight: 2.4, terrain: ground })
    expect(high.outcome).toBe('hit')
  })

  it('agrees with solve right up to the distance at which the game deletes the round', () => {
    // Sweeping the limit moves it through every position within a drawing step.
    const rifle = shell('7.7 mm ball', 835, 0.0095, 0.0077, 0.38)
    for (const s of [rifle, br412b, pg9]) for (let max = 2000; max < 2040; max++) for (const range of [max - 1, max]) {
      const limited = { ...s, maxDistance: max }
      const q = solve(limited, { range, dh: 0 })
      expect(q.status).toBe('ok')
      expect(fire(limited, { gunElevationDeg: q.low!.elevationDeg, range, dh: 0, targetHeight: 2.4 }).outcome, `${s.name} ${range} of ${max}`).toBe('hit')
    }
  })

  it('calls a round that expires in the air short, never blocked', () => {
    const far = solve({ ...dm53, maxDistance: null }, { range: 10500, dh: 0 }).low!.elevationDeg
    const r = fire(dm53, { gunElevationDeg: far, range: 10500, dh: 0, targetHeight: 2.4 })
    expect(r.outcome).toBe('short')
    expect(Math.hypot(r.impact.x, r.impact.y)).toBeCloseTo(10000, 1)
    expect(r.missAlong).toBeCloseTo(r.impact.x - 10500, 6)
    expect(r.sightCorrection).toBeNaN() // no setting reaches it
  })

  it('does not step over a thin wall and ignores missing terrain', () => {
    const wall = (x: number) => (Math.abs(x - 503) < 2 ? 20 : -2)
    const e = solve(dm53, { range: 2000, dh: -0.8 }).low!.elevationDeg
    const q = { gunElevationDeg: e, range: 2000, dh: -0.8, targetHeight: 2.4 }
    expect(fire(dm53, { ...q, terrain: wall }).outcome).toBe('blocked')
    expect(fire(dm53, { ...q, terrain: () => NaN }).outcome).toBe('hit')
  })
})

describe('rockets and missiles', () => {
  it('reaches a plausible range and never passes the stated end speed', () => {
    for (const s of [sturmtiger, hydra]) {
      const top = Math.max(...simulate(s, 20).points.map((p) => p.v))
      expect(top).toBeLessThanOrEqual(s.rocket!.endSpeed! + 1e-6)
      expect(top).toBeGreaterThan(s.rocket!.endSpeed! * 0.9)
      const q = solve(s, { range: 1500, dh: 10 })
      expect(q.status).toBe('ok')
      expect(fire(s, { gunElevationDeg: q.low!.elevationDeg, range: 1500, dh: 10, targetHeight: 2.4 }).outcome).toBe('hit')
    }
    expect(solve(sturmtiger, { range: 1000, dh: 0 }).maxRange).toBeGreaterThan(5000)
  })

  it('a rocket fired from rest sags at the muzzle, and its sight setting still converges', () => {
    const q = solve(hydra, { range: 700, dh: 15 })
    expect(elevationForSight(hydra, q.sightRange, q.lineOfSightDeg)).toBeCloseTo(q.low!.elevationDeg, 5)
    const shot = (sight: number) => fire(hydra, { gunElevationDeg: elevationForSight(hydra, sight, q.lineOfSightDeg), range: 700, dh: 15, targetHeight: 2.4 })
    expect(shot(420 + shot(420).sightCorrection).outcome).toBe('hit')
  })

  it('admits it when the data cannot give a flight time', () => {
    const noMotor = shell('SAM without motor data', 5, 72, 0.09, 1.1, 25000, { kind: 'ATGM', guided: true })
    const q = solve(noMotor, { range: 3100, dh: 80 })
    expect(q.status).toBe('ok')
    expect(q.low!.tof).toBeNaN()
  })

  it('a guided round flies to the crosshair with no holdover', () => {
    const q = solve(tow, { range: 2000, dh: 50, pitch: [-10, 20] })
    expect(q.status).toBe('ok')
    expect(q.low!.elevationDeg).toBeCloseTo(q.lineOfSightDeg, 9)
    expect(q.high).toBeUndefined()
    expect(q.holdoverMil).toBe(0)
    expect(q.sightRange).toBe(2000)
    expect(q.maxRange).toBeCloseTo(3000, -1)
    expect(q.low!.tof).toBeGreaterThan(2000 / 299)
    expect(fire(tow, { gunElevationDeg: q.lineOfSightDeg, range: 2000, dh: 50, targetHeight: 2.4 }).outcome).toBe('hit')
    expect(solve(tow, { range: 3100, dh: 0 }).status).toBe('out-of-range')
    expect(solve(tow, { range: 500, dh: 400, pitch: [-10, 20] }).status).toBe('gun-limit')
  })
})

describe('penetration', () => {
  it('interpolates the table and invents nothing past its end', () => {
    const s = shell('x', 900, 10, 0.1, 0.4, null, { pen: [[10, 200], [1000, 150], [2000, 100]] })
    expect(penAt(s, 0)).toBe(200)
    expect(penAt(s, 1500)).toBe(125)
    expect(penAt(s, 2000)).toBe(100)
    expect(penAt(s, 2500)).toBeUndefined()
    expect(penAt(br412b, 500)).toBeUndefined()
    expect(penAt({ ...s, pen: [[0, 400], [2000, 400]] }, 3500)).toBe(400) // shaped charge: the same at any range
    expect(penAt({ ...s, pen: [[0, 390]] }, 3500)).toBe(390)
    expect(rangeTable(s, 1000, 500).map((r) => r.pen)).toEqual([penAt(s, 500), 150])
  })
})

describe('speed', () => {
  it('solves and builds a 25-row table well inside one 16 ms frame', () => {
    const slow: string[] = []
    for (const s of [...all, sturmtiger]) {
      const run = (dh: number) => { solve(s, { range: 1400, dh, pitch: [-10, 85] }); rangeTable({ ...s }, 4000, 160) }
      for (let i = 0; i < 5; i++) run(i)
      const t = performance.now()
      for (let i = 0; i < 10; i++) run(i + 0.5)
      const ms = (performance.now() - t) / 10
      if (ms > 8) slow.push(`${s.name} ${ms.toFixed(1)} ms`)
    }
    expect(slow).toEqual([])
  })
})
