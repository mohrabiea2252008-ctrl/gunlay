/**
 * A fight between two vehicles, step by step. Both sides run the same code: look, decide, drive, lay the gun, fire, reload.
 * Neither knows where the other is until it has spotted it, only the end of the map the enemy comes from.
 *
 * From the game files: speed, reverse, power, turret traverse, gun arc, gun dip, reload, fire rate, crew, stabiliser, armour,
 * penetration and flight time. Everything under ESTIMATES is ours: the files hold no such figure.
 */
import type { Shell, Vehicle, Weapon } from '../types'
import type { DuelPlan } from '../types2'
import { rangeTable } from '../engine'
import { NAME, bestShot, boxy, duel, hullAngle, known, resistance, type Known3, type Zone } from '../duel/engine'
import { around, crestAhead, free, groundOf, pushOut, ridged, route, sees, wall, type Ground } from './ground'
import { SCENARIOS } from './scenarios'
import { FIRE_RATE, GUN_ARC } from './tables'
import type { How, Odds, ShellState, Side, SimEvent, SimInput, SimRun, Survey, TankState, Win, XY } from './types'

const STEP = 0.05
const LIMIT = 150
/** Past the far corner of every scenario, metres. */
const FAR = 2000
const RAD = Math.PI / 180
const { sin, cos, abs, min, max, hypot, atan2, sqrt, PI } = Math
const clamp = (x: number, lo: number, hi: number) => min(max(x, lo), hi)
/** Into -PI to PI. */
const turn = (a: number) => a - 2 * PI * Math.round(a / (2 * PI))

// ESTIMATES
/** Hull, metres, from the mass: about 7 by 3.6 by 3 for a Tiger. */
const sizeOf = (t: number) => ({ L: 2.2 + 0.35 * Math.cbrt(t), W: 0.55 + 0.32 * Math.cbrt(t), H: 1.35 + 0.43 * Math.cbrt(t) })
/** Hull turn, degrees a second, from power per tonne. The files give every tank the same limit. */
const hullTurn = (hpPerTonne: number) => clamp(18 + 0.9 * hpPerTonne, 20, 50)
/** Off the road a vehicle keeps this much of its listed speed. */
const OFF_ROAD = 0.8
/** Chance that a round which gets in takes out one crew member near it, for a calibre of 75 mm. */
const KILL: Record<string, number> = { APHE: 0.72, APFSDS: 0.52, HEATFS: 0.48, ATGM: 0.52, APDS: 0.4, AP: 0.42, HESH: 0.42, HEAT: 0.34, HE: 0.6, ROCKET: 0.5, APCR: 0.32, SHRAPNEL: 0.15 }
const NORM = 75
/** That chance for this round, grown or shrunk with its calibre. */
function violence(shell: Shell): number {
  const size = clamp((shell.caliber * 1000) / NORM, 0.1, 1.8)
  return (shell.kind === 'HE' && shell.caliber < 0.06 ? 0.3 : (KILL[shell.kind] ?? 0.2)) * (size < 1 ? size ** 1.3 : 0.7 + 0.3 * size)
}
/** Share of that chance for the crew in the turret and in the hull, by the plate that was hit. */
const REACH: Record<Zone, [turret: number, hull: number]> = {
  hullFront: [0.75, 1.1], hullLower: [0.7, 1.1], hullSide: [1, 0.8], hullRear: [0.4, 0.1],
  turretFront: [1.15, 0.2], mantlet: [1.05, 0.15], turretSide: [1.15, 0.2], turretRear: [1.1, 0.1], roof: [1, 0.3],
}
/** Chance that the same round sets off the ammunition, and that it starts a fire. */
const AMMO: Record<Zone, number> = { hullFront: 0.05, hullLower: 0.08, hullSide: 0.11, hullRear: 0.05, turretFront: 0.04, mantlet: 0.03, turretSide: 0.07, turretRear: 0.09, roof: 0.03 }
const FIRE: Record<Zone, number> = { hullFront: 0.04, hullLower: 0.06, hullSide: 0.13, hullRear: 0.4, turretFront: 0.02, mantlet: 0.01, turretSide: 0.03, turretRear: 0.04, roof: 0.02 }
/** Seconds to mend a gun and a track, and how long a fire burns. */
const MEND = { gun: 18, tracks: 12, fire: 8 }
/** What a crew misjudges on the first shot: the distance, and the lead on a moving target. Each shot after that halves it. */
const MISJUDGE = { range: 0.07, lead: 0.2 }
/** Spread at rest in radians: a single shot, a burst, an unguided rocket. */
const SPREAD = { gun: 0.0004, burst: 0.0012, rocket: 0.006 }
/** Gun wobble in radians for each m/s, by stabiliser. */
const WOBBLE = { none: 0.0016, vertical: 0.0006, both: 0.0001 }
/** A crew hears a moving vehicle this near, metres, and knows roughly where it is. */
const HEARING = 110
/** Seconds a shot out of a wood gives the vehicle away. */
const FLASH = 6
/** m/s, for a guided round whose motor is not in the files. */
const MISSILE_SPEED = 250

interface Flight { tof: number[]; slope: number[]; pen: number[] }
const FLIGHTS = new WeakMap<Shell, Flight>()
const GRID = 100
/** Time, fall angle and penetration every 100 m. The arrays end where the round no longer arrives. */
function flight(shell: Shell): Flight {
  const seen = FLIGHTS.get(shell)
  if (seen) return seen
  const rows = rangeTable(shell, 1700, GRID)
  const f: Flight = { tof: [0], slope: [0], pen: [shell.pen?.[0]?.[1] ?? 0] }
  for (const r of rows) {
    f.tof.push(r.tof)
    f.slope.push(shell.guided ? 0 : r.drop / r.range)
    f.pen.push(r.pen ?? 0)
  }
  if (shell.guided && rows.length < 15) for (let r = f.tof.length * GRID; r <= min(1700, shell.maxDistance ?? 1700); r += GRID) {
    f.tof.push(r / MISSILE_SPEED)
    f.slope.push(0)
    f.pen.push(f.pen.at(-1)!)
  }
  FLIGHTS.set(shell, f)
  return f
}
const reachOf = (f: Flight) => (f.tof.length - 1) * GRID
function read(list: number[], r: number): number {
  const x = min(r / GRID, list.length - 1), i = Math.floor(x)
  return i + 1 < list.length ? list[i]! + (list[i + 1]! - list[i]!) * (x - i) : list[i]!
}

interface Gun {
  shell: Shell; weapon: Weapon; flight: Flight; guided: boolean; spread: number
  /** Seconds between rounds of a belt, and rounds in it. One round and its reload for everything else. */
  gap: number; belt: number; reload: [number, number]
  burst: boolean
}
/** Everything about one side that does not change from fight to fight. */
interface Kit {
  v: Vehicle; foe: Vehicle; name: string; the: string
  armour: Known3; L: number; W: number; H: number; r: number
  top: number; back: number; power: number; spin: number; traverse: number; arc: number; dip: boolean
  stab: 'none' | 'vertical' | 'both'; crew: number; gun: Gun | null
  plans: DuelPlan[]
  /** Hull angle that protects best against the round the enemy really loads, per range, null when angling does not help. */
  angles: (number | null)[]
  /** Per range: the front stops that round and the side does not. */
  faces: boolean[]
}
export interface Setup { input: Omit<SimInput, 'seed'>; ground: Ground; kits: Record<Side, Kit> }

const PLAN_RANGES = [100, 250, 500, 900, 1300]
const isSam = (w: Weapon | undefined) => w?.kind === 'other' && w.shells.some((s) => s.guided)

function gunOf(v: Vehicle, foe: Vehicle, data: SimInput['data'], range: number): Gun | null {
  const shot = bestShot(v, foe, range, data) ?? bestShot(v, foe, 100, data)
  if (!shot || isSam(shot.weapon)) return null
  const { weapon } = shot
  // The plan picks a round for its penetration. A fight is won by what the round does once it is in, so weigh both, over the
  // plates this vehicle will meet.
  const armour = known(foe, data)
  const side = duel(v, foe, 500, data).approach === 'flank' ? 2 : 1
  let shell = shot.shell, most = 0
  for (const id of v.guns[shot.gun]!.shells) {
    const s = weapon.shells.find((x) => x.id === id)
    if (!s?.pen?.length || s.kind === 'SMOKE' || (s.kind === 'APCR' && shot.shell.kind !== 'APCR')) continue
    const f = flight(s)
    let sum = 0
    for (const r of [0.4 * range, range]) if (r <= reachOf(f)) {
      for (const z of ['hullFront', 'turretFront'] as Zone[]) sum += chance(s, f, armour, z, 20 * RAD, r)
      for (const z of ['hullSide', 'turretSide'] as Zone[]) sum += (side / 2) * chance(s, f, armour, z, 35 * RAD, r)
    }
    if (sum * violence(s) > most) { most = sum * violence(s); shell = s }
  }
  const s = data.stats[v.id]
  const rate = FIRE_RATE.get(weapon.id)
  const listed = v.guns[shot.gun]?.role === 'main' ? s?.reload : undefined
  const many = weapon.kind === 'autocannon' || weapon.kind === 'machinegun'
  const f = rate?.perSecond ?? (many ? 6 : 0.12)
  const guided = !!shell.guided
  const belt = many ? (rate?.belt ?? 60) : weapon.kind === 'cannon' || listed ? 1 : (rate?.belt ?? (weapon.kind === 'rocket' && f >= 1 ? 8 : 1))
  const change = many ? (rate?.change ?? 8) : max(rate?.change ?? 0, belt > 1 ? 4 : 1 / f, 3)
  const reload: [number, number] = listed && !many ? listed : [change, change]
  return {
    shell, weapon, guided, belt, reload, flight: flight(shell), gap: max(1 / f, guided ? 2 : 0), burst: many && f >= 1,
    spread: weapon.kind === 'rocket' && !guided ? SPREAD.rocket : many ? SPREAD.burst : SPREAD.gun,
  }
}

function kitOf(side: Side, input: Omit<SimInput, 'seed'>): Kit {
  const { data } = input
  const all = input[side], foe = side === 'me' ? input.foe : input.me
  // An anti-aircraft missile does not lock on to a vehicle, so such a launcher fights with its guns.
  const v = { ...all, guns: all.guns.filter((g) => !isSam(data.weapons[g.weapon])) }
  const s = data.stats[v.id]
  const mass = s?.massT ?? 25
  const hp = (s?.powerHp ?? mass * 15) / mass
  const scenario = SCENARIOS[input.scenario]
  const gap = hypot(scenario.start.me.at[0] - scenario.start.foe.at[0], scenario.start.me.at[1] - scenario.start.foe.at[1])
  const gun = gunOf(v, foe, data, gap * 0.6)
  const main = v.guns.find((g) => data.weapons[g.weapon] === gun?.weapon) ?? v.guns[0]
  const { L, W, H } = sizeOf(mass)
  const twin = input.me.name === input.foe.name
  const arc = GUN_ARC.get(v.id)
  return {
    v, foe, L, W, H, r: min(L, 4.2), gun, armour: known(v, data),
    name: twin ? (side === 'me' ? `Your ${v.name}` : `The enemy ${v.name}`) : v.name,
    the: twin ? (side === 'me' ? `your ${v.name}` : `the enemy ${v.name}`) : v.name,
    top: max(((s?.speed ?? 40) * OFF_ROAD) / 3.6, 1.5), back: max((s?.reverse ?? 8) / 3.6, 0.8), power: hp * 745.7 * 0.65 / 1000,
    spin: hullTurn(hp) * RAD, traverse: max(s?.turretTraverse ?? 12, 3) * RAD, arc: arc === undefined ? PI : arc * RAD,
    dip: (main?.pitch[0] ?? -8) <= -5, stab: s?.stabilizer ?? 'none', crew: max(s?.crew ?? 3, 2),
    plans: PLAN_RANGES.map((r) => duel(v.guns.length ? v : all, foe, r, data)), angles: [], faces: [],
  }
}

/** The slow part, once for a pair of vehicles and a scenario. */
export function prepare(input: Omit<SimInput, 'seed'>): Setup {
  const me = kitOf('me', input), foe = kitOf('foe', input)
  for (const [k, by] of [[me, foe], [foe, me]] as const) {
    k.angles = PLAN_RANGES.map((r) => (by.gun && boxy(k.v) && r <= reachOf(by.gun.flight) ? (hullAngle(k.armour, by.gun.shell, read(by.gun.flight.pen, r))?.deg ?? null) : null))
  }
  for (const [k, by] of [[me, foe], [foe, me]] as const) {
    k.faces = PLAN_RANGES.map((r) => {
      if (!by.gun || r > reachOf(by.gun.flight) || !k.armour.hullFront) return false
      const p = (z: Zone, yaw: number) => chance(by.gun!.shell, by.gun!.flight, k.armour, z, yaw * RAD, r)
      return max(p('hullFront', 10), p('turretFront', 10)) <= 0.25 && p('hullSide', 20) >= 0.5
    })
  }
  return { input, ground: groundOf(SCENARIOS[input.scenario]), kits: { me, foe } }
}

interface Way { approach: DuelPlan['approach']; angle: number | null; faces: boolean }
interface Spot { hide: XY; peek: XY; h: number; what: string; fx: number; fy: number; t: number; ridge: boolean }
/** With track set the shot is meant for a track, because nothing gets through. */
interface Aim { zone: Zone; dx: number; dy: number; z: number; p: number; size: number; track?: boolean }
const worthIt = (a: Aim) => a.p >= 0.25 || !!a.track
type Mode = 'look' | 'hide' | 'peek' | 'flank' | 'angle' | 'close' | 'stand' | 'mend'

interface Tank {
  side: Side; k: Kit
  x: number; y: number; hull: number; gun: number; v: number
  load: number; reload: number; belt: number; next: number; shots: number
  crew: number; gunFix: number; trackFix: number; burn: number; dead: boolean; stun: number; wob: number
  /** What it knows: where the enemy is or was last, which way it faced, when it was last seen and when it last fired. */
  sees: boolean; spotting: number; bx: number; by: number; bvx: number; bvy: number; bh: number; last: number; seenAt: number; met: boolean; heard: number
  exposed: 0 | 1 | 2
  mode: Mode; doing: string; path: XY[]; face: number | null; backward: boolean; stop: boolean
  spot: Spot | null; arrived: number; bold: number; hideUntil: number; lean: number; side_: number; legs: XY[] | null; legAt: number; legX: number; legY: number; hear: number; flash: number; used: XY | null; shotsAt: number; rounded: boolean; stuck: number; hunt: number; said: number; line: string; waitFrom: number; watch: number; told: string; toldAt: number; burstAt: number; patience: number; quick: number
  aim: Aim | null; onAim: number; since: number; guiding: Shot | null
  attacker: boolean
}
interface Shot { by: Tank; to: Tank; x0: number; y0: number; h: number; speed: number; gone: number; stopAt: number; z: number; range: number; rounds: number; lost: boolean }

const TURRET: Zone[] = ['turretFront', 'mantlet', 'turretSide', 'turretRear']
/** What stands in for a zone the files do not list. */
const INSTEAD: Partial<Record<Zone, Zone[]>> = {
  turretFront: ['mantlet', 'hullFront'], mantlet: ['turretFront', 'hullFront'], turretSide: ['hullSide'], turretRear: ['hullRear', 'turretSide', 'hullSide'],
  hullLower: ['hullFront'], hullFront: ['hullLower'], hullRear: ['hullSide'], hullSide: ['hullRear'],
}
const listed = (a: Known3, z: Zone): Zone => (a[z] ? z : (INSTEAD[z]?.find((i) => a[i]) ?? z))

/** Share of hits on this plate that get in, at this angle and distance. */
function chance(shell: Shell, f: Flight, a: Known3, zone: Zone, yaw: number, range: number): number {
  const pen = read(f.pen, range), z = listed(a, zone)
  let n = 0
  for (const spot of [0.1, 0.35, 0.6, 0.85]) if (pen >= resistance(shell, z, a, yaw / RAD, spot)) n++
  return n / 4
}

function fight(setup: Setup, seed: number, keep: boolean): SimRun {
  const { ground: g, kits } = setup
  const { scenario } = g
  let state = (seed ^ 0x9e3779b9) >>> 0
  const rnd = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let r = Math.imul(state ^ (state >>> 15), 1 | state)
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
  const normal = () => sqrt(-2 * Math.log(1 - rnd())) * cos(2 * PI * rnd())
  let t = 0
  const events: SimEvent[] = []
  const frames: SimRun['frames'] = []
  const tell = (by: Tank, kind: SimEvent['kind'], text: () => string, more?: Partial<SimEvent>) => {
    if (keep) events.push({ t: Math.round(t * 100) / 100, by: by.side, kind, ...more, text: text() })
  }

  const spawn = (side: Side): Tank => {
    const k = kits[side], s = scenario.start[side], other = scenario.start[side === 'me' ? 'foe' : 'me']
    const reload = k.gun ? k.gun.reload[0] + (k.gun.reload[1] - k.gun.reload[0]) * (0.25 + 0.5 * rnd()) : 1
    return {
      side, k, x: s.at[0] + (rnd() - 0.5) * 8, y: s.at[1] + (rnd() - 0.5) * 4, hull: turn(s.heading * RAD), gun: turn(s.heading * RAD), v: 0,
      load: 1, reload, belt: k.gun?.belt ?? 0, next: 0, shots: 0, crew: k.crew, gunFix: 0, trackFix: 0, burn: 0, dead: false, stun: 0, wob: 0,
      sees: false, spotting: 0, bx: clamp(other.at[0] + normal() * 20, 12, g.w - 12), by: clamp(other.at[1] + normal() * 20, 12, g.h - 12), bvx: 0, bvy: 0, bh: turn(other.heading * RAD), last: -1, seenAt: -99, met: false, heard: -99,
      exposed: 0, mode: 'look', doing: 'Moving up', path: [], face: null, backward: false, stop: false,
      spot: null, arrived: -1, bold: 0, hideUntil: -1, lean: rnd() < 0.5 ? -1 : 1, side_: 0, legs: null, legAt: -99, legX: 0, legY: 0, hear: 0, flash: -99, used: null, shotsAt: 0, rounded: false, stuck: 0, hunt: 0, said: -9, line: '', waitFrom: 0, watch: -1, told: '', toldAt: -9, burstAt: -9,
      patience: 3 + 7 * rnd(), quick: 0.7 + 0.7 * rnd(),
      aim: null, onAim: 0, since: 0, guiding: null, attacker: scenario.attacker === 'both' || scenario.attacker === side,
    }
  }
  const me = spawn('me'), foe = spawn('foe')
  const pair: [Tank, Tank][] = [[me, foe], [foe, me]]
  const shells: Shot[] = []
  let last = ''
  let quietSince = 0
  let how: How | null = null

  /** Leaves hide a vehicle until it fires. For a few seconds after that everybody knows which bush it is. */
  const view = (a: Tank, b: Tank, x: number, y: number) => (t - b.flash < FLASH ? wall(g, a.x, a.y, x, y) === Infinity : sees(g, a.x, a.y, x, y))

  /** Does a's crew have b in sight, and how much of b shows. */
  function look(a: Tank, b: Tank) {
    const range = hypot(b.x - a.x, b.y - a.y)
    const hidden = ridged(g, a.x, a.y, b.x, b.y)
    b.exposed = hidden
    const ex = sin(b.hull) * b.k.L * 0.8, ey = cos(b.hull) * b.k.L * 0.8
    const clear = !a.dead && hidden < 2 && (view(a, b, b.x, b.y) || (hidden === 0 && (view(a, b, b.x + ex, b.y + ey) || view(a, b, b.x - ex, b.y - ey))))
    if (clear) {
      if (!a.sees) {
        // ESTIMATE: half a second close by, about three at 1200 m, longer when little shows or nobody looks that way.
        const off = abs(turn(atan2(b.x - a.x, b.y - a.y) - a.gun))
        const time = (0.5 + range / 480) * a.quick * (hidden ? 1.7 : 1) * (off > 1.2 ? 2.2 : 1) * (abs(b.v) > 2 ? 0.8 : 1) * (a.met ? 0.6 : 1)
        a.spotting += 0.1 / time
        if (a.spotting >= 1) {
          a.sees = true
          a.since = t
          if (t - a.seenAt > 6) tell(a, 'spot', () => `${a.k.name} spots ${b.k.the} at ${Math.round(range / 10) * 10} metres.`, { at: [b.x, b.y] })
          a.met = true
        }
      }
    } else {
      if (a.sees) a.spotting = 0.5
      a.sees = false
      a.spotting = max(0, a.spotting - 0.05)
    }
    if (a.sees) {
      a.bx = b.x; a.by = b.y; a.bh = b.hull; a.last = t; a.seenAt = t
      a.bvx = sin(b.hull) * b.v; a.bvy = cos(b.hull) * b.v
    } else {
      a.bvx = 0; a.bvy = 0
      // An engine near by gives itself away, roughly.
      if (range < HEARING && !b.dead && abs(b.v) > 1.5 && t >= a.hear) {
        a.hear = t + 1.5
        a.bx = clamp(b.x + normal() * range * 0.12, 8, g.w - 8)
        a.by = clamp(b.y + normal() * range * 0.12, 8, g.h - 8)
        if (a.hunt > 0 || a.rounded) a.watch = -1
      }
    }
  }

  /** The best thing to shoot at from here, given how the enemy stands. */
  function choose(a: Tank, b: Tank): Aim | null {
    const { gun } = a.k, K = b.k
    if (!gun) return null
    const dx = b.x - a.x, dy = b.y - a.y, range = hypot(dx, dy), ux = dx / range, uy = dy / range
    if (range > reachOf(gun.flight)) return null
    if (!a.k.dip && crestAhead(g, a.x, a.y, b.x, b.y) < 12) return null
    const spread = 0.12 + range * 0.0009
    let best: Aim | null = null, top = -1
    const add = (zone: Zone, ox: number, oy: number, z: number, wide: number, high: number, yaw: number) => {
      if (wide < 0.15 || !view(a, b, b.x + ox, b.y + oy)) return
      const p = chance(gun.shell, gun.flight, K.armour, zone, yaw, range)
      const hit = min(1, wide / spread) * min(1, high / spread)
      const worth = p * (REACH[zone][0] + REACH[zone][1] + 3 * AMMO[zone]) * (0.15 + hit) + hit * 0.02
      if (worth > top) { top = worth; best = { zone, dx: ox, dy: oy, z, p, size: min(wide, high) } }
    }
    const box = (h: number, L: number, W: number, front: [Zone, number, number][], side: [Zone, number, number], rear: [Zone, number, number]) => {
      const fx = sin(h), fy = cos(h), c = -(fx * ux + fy * uy), s = -(fy * ux - fx * uy) // toward the shooter, along and across the hull
      const yawF = Math.acos(clamp(abs(c), 0, 1)), yawS = PI / 2 - yawF
      for (const [zone, z, high] of c > 0 ? front : [rear]) add(zone, fx * L * Math.sign(c), fy * L * Math.sign(c), z, 2 * W * abs(c), high, yawF)
      add(side[0], fy * W * Math.sign(s), -fx * W * Math.sign(s), side[1], 2 * L * abs(s), side[2], yawS)
    }
    const H = K.H
    if (b.exposed === 0) box(b.hull, K.L, K.W, [['hullFront', 0.48 * H, 0.26 * H], ['hullLower', 0.24 * H, 0.2 * H]], ['hullSide', 0.42 * H, 0.4 * H], ['hullRear', 0.42 * H, 0.4 * H])
    box(b.gun, K.W * 0.85, K.W * 0.75, [['turretFront', 0.8 * H, 0.3 * H]], ['turretSide', 0.8 * H, 0.3 * H], ['turretRear', 0.8 * H, 0.3 * H])
    const found = best as Aim | null
    // No way through from here. A shot at the running gear holds the enemy in place, and then its side is there for the taking.
    if (found && found.p < 0.25 && b.exposed === 0 && b.trackFix <= 0 && range < 700 && gun.shell.caliber >= 0.045 && !gun.guided) {
      const c = -(sin(b.hull) * ux + cos(b.hull) * uy)
      const ox = sin(b.hull) * K.L * Math.sign(c), oy = cos(b.hull) * K.L * Math.sign(c)
      if (c > 0.3 && view(a, b, b.x + ox, b.y + oy)) return { zone: 'hullLower', dx: ox, dy: oy, z: 0.2 * H, p: found.p, size: 0.22 * H, track: true }
    }
    return found
  }

  const planOf = (a: Tank): Way => {
    const r = hypot(a.bx - a.x, a.by - a.y)
    let i = 0
    while (i + 1 < PLAN_RANGES.length && r > (PLAN_RANGES[i]! + PLAN_RANGES[i + 1]!) / 2) i++
    const { approach } = a.k.plans[i]!, angle = a.k.angles[i] ?? null
    // The plan may have ruled angling in or out for another round than the one that is coming.
    return { approach: approach === 'angle' && angle === null ? 'peek-and-reverse' : approach, angle, faces: a.k.faces[i] ?? false }
  }

  /** Places to fight from: round either end of a building or rock, or behind the crest of a ridge. */
  function findSpot(a: Tank, plan: Way, nearer: boolean): Spot | null {
    const { bx: Fx, by: Fy, k } = a
    const now = hypot(Fx - a.x, Fy - a.y)
    const want = nearer ? now * 0.6 : now
    const r = k.r + 0.3
    let best: Spot | null = null, least = Infinity
    const offer = (hide: XY, peek: XY, h: number, what: string, ridge: boolean) => {
      const R = hypot(peek[0] - Fx, peek[1] - Fy)
      if (R < 25 || (nearer && R > min(now - 20, now * 0.75))) return
      const cost = hypot(hide[0] - a.x, hide[1] - a.y) + 0.6 * abs(R - want) - (ridge && plan.approach === 'hull-down' ? 60 : 0) + (a.used && hypot(hide[0] - a.used[0], hide[1] - a.used[1]) < 22 ? 45 : 0) + (a.attacker ? 0 : 2 * max(0, now - R - 40))
      if (cost >= least || !free(g, hide[0], hide[1], r) || !free(g, peek[0], peek[1], r)) return
      if (ridge ? ridged(g, Fx, Fy, hide[0], hide[1]) < 2 && sees(g, Fx, Fy, hide[0], hide[1]) : sees(g, Fx, Fy, hide[0], hide[1])) return
      // Before anybody has been seen, a view over the ground between will do.
      if ((!sees(g, peek[0], peek[1], Fx, Fy) && (a.met || !sees(g, peek[0], peek[1], (peek[0] + Fx) / 2, (peek[1] + Fy) / 2))) || (!(ridge && !a.met) && ridged(g, peek[0], peek[1], Fx, Fy) === 2)) return
      least = cost
      best = { hide, peek, h, what, fx: Fx, fy: Fy, t, ridge }
    }
    const scrape = plan.approach === 'side-scrape'
    const lean = clamp(plan.angle ?? 32, 20, 45) * RAD
    for (const b of g.solid) {
      const word = b.cover.kind === 'rock' ? 'rock' : 'house'
      for (const s of [-1, 1]) {
        let ux = b.mid[0] - Fx, uy = b.mid[1] - Fy, l = hypot(ux, uy)
        if (l < 30) continue
        ux /= l; uy /= l
        let nx = 0, ny = 0, edge = 0, deep = 0
        for (let k2 = 0; k2 < 2; k2++) {
          nx = uy * s; ny = -ux * s
          edge = -Infinity
          let vx = 0, vy = 0
          for (const [x, y] of b.cover.at) { const e = x * nx + y * ny; if (e > edge) { edge = e; vx = x; vy = y } }
          if (k2 === 0) { ux = vx - Fx; uy = vy - Fy; l = hypot(ux, uy); ux /= l; uy /= l }
        }
        deep = -Infinity
        for (const [x, y] of b.cover.at) if (x * nx + y * ny > edge - k.W - 1.5) deep = max(deep, x * ux + y * uy)
        const slide = (1.7 + k.L * sin(lean) + k.W * cos(lean)) / sin(lean)
        const lat = edge + 1.2, away = deep + r + 0.6 + (scrape ? slide * cos(lean) : 0)
        const peek: XY = [nx * lat + ux * away, ny * lat + uy * away]
        const hx = -ux * cos(lean) + nx * sin(lean) * (scrape ? -1 : 1), hy = -uy * cos(lean) + ny * sin(lean) * (scrape ? -1 : 1)
        const m = scrape ? slide : -slide
        offer([peek[0] + hx * m, peek[1] + hy * m], peek, atan2(hx, hy), word, false)
      }
    }
    for (const b of g.ridges) {
      b.cover.at.forEach(([x, y], i) => {
        const nx = b.nx[i]!, ny = b.ny[i]!
        if (nx * (x - Fx) + ny * (y - Fy) < 0.6 * hypot(x - Fx, y - Fy)) return
        const [x2, y2] = b.cover.at[(i + 1) % b.cover.at.length]!
        const own = clamp(((a.x - x) * (x2 - x) + (a.y - y) * (y2 - y)) / ((x2 - x) ** 2 + (y2 - y) ** 2), 0.08, 0.92)
        const step = k.dip ? 5.5 : -6
        for (const f of [own, 0.15, 0.5, 0.85]) {
          const px = x + (x2 - x) * f, py = y + (y2 - y) * f
          offer([px + nx * 19, py + ny * 19], [px + nx * step, py + ny * step], atan2(-nx, -ny), 'ridge', true)
        }
      })
    }
    return best
  }

  const go = (a: Tank, to: XY, face: number | null, backward = false) => {
    const end = a.path.at(-1)
    a.face = face
    a.backward = backward
    if (end && hypot(end[0] - to[0], end[1] - to[1]) < 3) return
    a.path = route(g, [a.x, a.y], pushOut(g, to[0], to[1], a.k.r + 0.3))
  }
  const halt = (a: Tank, face: number | null) => { a.path = []; a.face = face }
  const there = (a: Tank, p: XY, near = 2.5) => hypot(a.x - p[0], a.y - p[1]) < near
  const say = (a: Tank, mode: Mode, doing: string, text?: () => string) => {
    if (keep && a.doing !== doing && text && t - a.said > 2.5) {
      const line = text()
      if (line !== a.line || t - a.said > 15) { a.said = t; a.line = line; tell(a, 'decide', () => line) }
    }
    a.mode = mode
    a.doing = doing
  }

  /** Four times a second: what to do next, from what this crew knows. */
  function think(a: Tank, b: Tank) {
    const K = a.k, B = b.k, plan = planOf(a)
    const dx = a.bx - a.x, dy = a.by - a.y, R = hypot(dx, dy), to = atan2(dx, dy)
    const left = (1 - a.load) * a.reload
    const armed = !!K.gun && a.gunFix <= 0
    a.aim = a.sees && armed ? choose(a, b) : null
    const way0 = plan.approach
    a.stop = false
    const good = a.aim ? a.aim.p : 0
    const theirs = B.gun ? (B.gun.reload[0] + B.gun.reload[1]) / 2 : 99
    /** The enemy has shot and needs a while yet. */
    const window = !!B.gun && !B.gun.burst && t - a.heard < theirs - 2
    const away = t - max(a.last, a.waitFrom)

    // Shoot first when a shot is there. Without a stabiliser that means standing still.
    if (a.aim && left < 0.8 && (worthIt(a.aim) || (t - a.since > 5 && plan.approach !== 'flank')) && a.trackFix <= 0) {
      const slow = K.stab === 'both' ? 9 : K.stab === 'vertical' ? 3 : 0
      a.stop = slow === 0 || !!K.gun!.guided || abs(a.v) > slow
    }
    // A thin vehicle does not stop in front of a gun that is laid and loaded, unless its own is laid too.
    const laid = a.sees && b.gunFix <= 0 && abs(turn(atan2(a.x - b.x, a.y - b.y) - b.gun)) < 0.2
    if (way0 === 'flank' && laid && !window && a.onAim <= 0 && R > 60) a.stop = false
    if (a.guiding) a.stop = true
    if (a.trackFix > 0) { halt(a, null); a.stop = true; a.doing = 'Mending the tracks'; return }

    const hurt = a.gunFix > 0 || a.burn > 0 || t < a.hideUntil
    let way = plan.approach
    // A side that has to come forward cannot sit still for ever.
    const pressed = a.attacker && (t > 50 || (way === 'avoid' && t > 20))
    if (pressed && way === 'avoid') way = 'flank'
    if (way === 'flank' && !a.attacker && t < 40) way = 'peek-and-reverse'
    // Whoever holds a place lets the other side do the driving.
    if (way === 'close-in' && !a.attacker && !a.sees && t < 60) way = 'peek-and-reverse'
    if (way === 'avoid' && a.sees && good >= 0.5) way = 'peek-and-reverse'

    // A minute of staring at each other settles nothing. Whoever has to win goes and finds a better angle.
    if (a.attacker && t > 50 + 2 * a.patience && good < 0.5 && R > 60) way = 'flank'

    // With a ridge at hand the first shots come from behind it, and only then does it go out.
    if (way === 'flank' && K.dip && g.ridges.length && ((a.shots < 3 && t < 45) || (good >= 0.5 && !!a.spot?.ridge && there(a, a.spot.peek, 25)))) way = 'hull-down'

    // Caught away from cover, thick armour turned to the right angle is worth more than running for it.
    if (plan.angle && a.sees && way !== 'flank' && (!a.spot || !there(a, a.spot.peek, a.spot.ridge ? 45 : 25))) way = 'angle'

    const cover = () => {
      const s = a.spot
      const stale = !s || (hypot(s.fx - a.bx, s.fy - a.by) > 30 && t - s.t > 3) || (a.mode === 'hide' && a.arrived >= 0 && a.sees && t - s.t > 2)
      if (stale && (!s || t - s.t > 1)) { a.spot = findSpot(a, plan, a.bold > 0 && !a.sees && !hurt); a.arrived = -1 }
      return a.spot
    }
    // Two shots from one place, and the gun over there is waiting for the third.
    if (a.spot && a.mode === 'hide' && there(a, a.spot.hide, 4) && a.shots - a.shotsAt >= 2 && !hurt) {
      a.used = a.spot.hide
      a.shotsAt = a.shots
      const next = findSpot(a, plan, false)
      if (next && hypot(next.hide[0] - a.x, next.hide[1] - a.y) > 15) { a.spot = next; a.arrived = -1; if (keep) tell(a, 'decide', () => `${K.name} moves to another place to fire from.`) }
    }
    const behind = (s: Spot) => (s.ridge ? 'behind the ridge' : `behind the ${s.what}`)

    if (hurt || !armed) {
      const s = cover()
      if (s) {
        go(a, s.hide, s.h, true)
        say(a, 'mend', a.gunFix > 0 ? 'Mending the gun' : 'Backing off', () => `${K.name} is damaged and backs off ${behind(s)}.`)
      } else {
        go(a, [a.x - sin(to) * 40, a.y - cos(to) * 40], null, true)
        say(a, 'mend', a.gunFix > 0 ? 'Mending the gun' : 'Backing off', () => `${K.name} is damaged and backs away.`)
      }
      return
    }

    // Nobody in sight for a while: a side that attacks goes and looks, from cover to cover at first.
    if (!a.sees && away > (a.bold ? 0.6 : 1) * a.patience + (a.attacker ? 0 : a.met ? 14 : 30) && (way !== 'flank' || a.rounded)) {
      const s = a.bold < 2 && t < 32 && way !== 'flank' ? findSpot(a, plan, true) : null
      if (s) {
        a.bold++
        a.spot = s
        a.arrived = -1
        a.waitFrom = t
      } else {
        a.bold = 2
        a.spot = null
        // Never seen: whoever comes through has to cross the middle, so look there before anywhere else.
        if (!a.met && a.hunt === 0) { a.hunt = 1; a.bx = g.w / 2; a.by = g.h / 2 }
        if (R < 30 && a.watch < 0) a.watch = t + 3 + 6 * rnd()
        if (R < 30 && t < a.watch) {
          halt(a, null)
          say(a, 'look', 'Watching')
          return
        }
        if (R < 30) {
          a.watch = -1
          // Not here. Try the middle, then where it came from, then anywhere.
          a.hunt++
          const start = scenario.start[b.side].at
          const guess: XY = a.hunt % 3 === 1 ? [g.w / 2, g.h / 2] : a.hunt % 3 === 2 ? [start[0], start[1]] : [g.w * (0.15 + 0.7 * rnd()), g.h * (0.15 + 0.7 * rnd())]
          a.bx = guess[0]; a.by = guess[1]
        }
        go(a, [a.bx, a.by], null)
        say(a, 'look', 'Searching', () => `${K.name} goes looking for ${B.the}.`)
        return
      }
    }
    if (a.sees) { a.bold = 0; if (a.rounded) { a.rounded = false; a.legs = null } }

    // It cannot turn or shoot back for now: close in, if there is something to gain from it.
    const helpless = (a.sees || (a.met && t - a.last < 18 && t - a.last > 1.5)) && (b.gunFix > 3 || b.trackFix > 4)
    if (helpless && good < 0.75 && R > 60) {
      // To whichever side of it is nearer.
      const across = Math.sign(sin(turn(atan2(a.x - b.x, a.y - b.y) - b.hull))) || 1
      const past = min(45, 0.6 * R), side: XY = [b.x + cos(b.hull) * across * past, b.y - sin(b.hull) * across * past]
      if (there(a, side, 8)) halt(a, to)
      else go(a, side, null)
      say(a, 'close', 'Pushing', () => `${K.name} pushes while ${B.the} is ${b.gunFix > 3 ? 'without a gun' : 'stuck'}.`)
      return
    }

    // Once, early on. After that it only gets there by driving on.
    if (way === 'flank' && left > 2 && a.sees && laid && t < 35 && a.shots < 2) {
      const s = cover()
      if (s && hypot(s.hide[0] - a.x, s.hide[1] - a.y) < 45) {
        go(a, s.hide, s.h, true)
        say(a, 'hide', 'Loading in cover', () => `${K.name} loads ${behind(s)}.`)
        return
      }
    }
    if (way === 'flank') {
      // Out of its sight as far as the ground allows, to where its side shows.
      const strayed = hypot(a.legX - a.bx, a.legY - a.by) > max(30, 0.12 * R)
      const end = a.legs?.at(-1)
      const over = !end || there(a, a.legs![0] ?? end, 5)
      const side = a.aim && a.aim.p >= 0.25 && /Side|Rear/.test(a.aim.zone)
      // An enemy out of sight has moved on by now: up to its ridge, or a good way nearer.
      const ahead = (): XY => {
        let e: XY = [a.bx - dx * 0.25, a.by - dy * 0.25], near = Infinity
        for (const b2 of g.ridges) { const d = hypot(b2.mid[0] - a.bx, b2.mid[1] - a.by); if (d < near && d < 0.45 * R) { near = d; e = [clamp(a.bx, b2.mid[0] - 100, b2.mid[0] + 100), b2.mid[1] + Math.sign(a.by - b2.mid[1]) * (7 + 5.5)] } }
        return e
      }
      if (!a.legs || (strayed && t - a.legAt > 3) || (over && a.sees && !side && t - a.legAt > 4) || (!over && a.path !== a.legs)) {
        const way1 = around(g, [a.x, a.y], [a.bx, a.by], a.bh, clamp(0.35 * R, 40, 220), t - a.last > 6 ? ahead() : undefined)
        a.legs = way1 ?? [pushOut(g, a.bx, a.by, K.r + 0.3)]
        if (way1) a.path = a.legs
        else a.path = a.legs = route(g, [a.x, a.y], a.legs[0]!)
        a.legAt = t; a.legX = a.bx; a.legY = a.by
        const m = a.legs[a.legs.length >> 1]!
        a.side_ = Math.sign((m[0] - a.x) * cos(to) - (m[1] - a.y) * sin(to)) || 1
      } else if (over && !a.sees) a.rounded = true // all the way round and nobody there
      a.face = null
      a.backward = false
      const shooting = side ? 'Firing at the side' : 'Stopping to fire'
      if ((R < 35 || side) && a.sees && (over || R < 35)) { a.path = []; a.legs = []; a.face = to; say(a, 'flank', shooting); return }
      const word = Math.sign(cos(a.hull) * a.side_) >= 0 ? 'right' : 'left'
      say(a, 'flank', a.stop ? shooting : 'Going round', () => `${K.name} goes round on the ${word}.`)
      return
    }
    a.legs = null

    if (way === 'close-in') {
      if (R > 70 || !a.sees) {
        go(a, [a.bx, a.by], null)
        say(a, 'close', 'Closing in', () => `${K.name} closes in on ${B.the}.`)
      } else { halt(a, to); say(a, 'close', 'Firing head-on') }
      return
    }

    if (way === 'angle' && (a.sees || (a.met && t - a.last < 5))) {
      const deg = plan.angle ?? 30
      if (abs(turn(a.hull - to)) > 0.1) a.lean = Math.sign(turn(a.hull - to))
      const face = to + a.lean * deg * RAD
      // Armour does the work while loading. With no way through from here, creep forward on the same angle.
      if (a.sees && left < 0.5 && good < 0.25 && R > 60 && t - a.since > 3) { go(a, [a.x + sin(face) * 25, a.y + cos(face) * 25], face); say(a, 'angle', 'Closing at an angle') }
      else { halt(a, face); say(a, 'angle', 'Angling the hull', () => `${K.name} turns the hull ${deg} degrees off ${B.the}.`) }
      return
    }

    // Everything else fights from cover: out to shoot, back to load.
    const s = cover()
    // A front that holds and a side that does not: turning away to reach cover would be the mistake.
    const stay = plan.faces && a.sees && (!s || !there(a, s.peek, s.ridge ? 45 : 25))
    if (!s || stay) {
      if (a.sees) {
        const face = plan.angle ? to + a.lean * plan.angle * RAD : to
        if (left > 2 && !K.gun!.burst && K.back > 2 && !(stay && s)) { go(a, [a.x - sin(to) * 30, a.y - cos(to) * 30], face, true); say(a, 'stand', 'Reversing to load', () => `${K.name} reverses while it loads.`) }
        else { halt(a, face); say(a, 'stand', stay ? 'Keeping the front to it' : 'Holding in the open') }
      } else if (a.attacker) { go(a, [a.bx, a.by], null); say(a, 'look', 'Moving up') }
      else { halt(a, to); say(a, 'stand', 'Waiting') }
      return
    }
    const travel = hypot(s.hide[0] - s.peek[0], s.hide[1] - s.peek[1]) / max(min(K.back, 4), 1)
    const out = left < (window ? travel + 1 : travel * 0.6)
    if (out && way !== 'avoid') {
      go(a, s.peek, s.h)
      if (!there(a, s.peek)) {
        if (!a.sees) a.waitFrom = t
        const near = there(a, s.hide, 25)
        say(a, 'peek', near ? 'Moving out to fire' : a.bold ? 'Moving up' : 'Taking cover', () => (near ? (window ? `${B.name} has just fired, so ${K.the} moves out.` : `${K.name} moves out to fire.`) : a.bold ? `${K.name} moves up to the next ${s.what}.` : `${K.name} heads for cover ${behind(s)}.`))
      } else {
        if (a.arrived < 0) a.arrived = t
        say(a, 'peek', a.sees ? (s.ridge && K.dip ? 'Firing hull-down' : way === 'side-scrape' ? 'Side-scraping' : plan.angle ? 'Angling the hull' : 'Firing from cover') : 'Watching')
        if (a.sees) a.since = min(a.since, t)
        // Nothing to shoot through from here.
        if (a.sees && good < 0.25 && t - a.arrived > 9) { a.spot = findSpot(a, plan, true); a.arrived = -1 }
      }
      return
    }
    a.arrived = -1
    go(a, s.hide, s.h, true)
    if (there(a, s.hide)) a.arrived = t
    say(a, 'hide', there(a, s.hide) ? (way === 'avoid' ? 'Staying hidden' : 'Loading in cover') : way === 'avoid' ? 'Hiding' : 'Reversing to load', () => (way === 'avoid' ? `${K.name} stays ${behind(s)}, away from the gun of ${B.the}.` : `${K.name} goes back ${behind(s)} to load.`))
  }

  function drive(a: Tank) {
    const K = a.k
    let want = 0, h: number | null = a.face
    if (a.path.length && a.trackFix <= 0 && !a.dead) {
      const p = a.path[0]!
      const dx = p[0] - a.x, dy = p[1] - a.y, d = hypot(dx, dy)
      if (d < (a.path.length > 1 ? 3 : 1.2)) { a.path.shift() }
      else {
        const dir = atan2(dx, dy)
        const off = turn(dir - a.hull)
        const back = abs(off) > PI / 2 && (a.backward || d < 30) && (a.backward || abs(off) > 1.9)
        h = back ? dir + PI : dir
        const err = abs(turn(h - a.hull))
        const rest = a.path.length > 1 ? d + 8 : d
        want = err > 1 ? 0 : (back ? -K.back : K.top) * cos(err) * (err > 0.35 ? 0.5 : 1)
        const brake = sqrt(2 * 2.5 * max(rest - 0.8, 0.05))
        want = clamp(want, -brake, brake)
      }
    }
    if (a.stop || a.dead) want = 0
    // A gun without a turret points where the hull points.
    if (K.arc < 1.2 && a.sees && a.stop && !a.dead) {
      const to = atan2(a.bx - a.x, a.by - a.y)
      h = abs(turn(to - a.hull)) > K.arc * 0.8 ? to : a.hull
    }
    if (h !== null && !a.dead && a.trackFix <= 0 && !(a.stop && K.arc >= 1.2)) {
      const step = clamp(turn(h - a.hull), -K.spin * STEP, K.spin * STEP)
      a.hull = turn(a.hull + step)
      a.wob += abs(step) * 0.02 * (K.stab === 'both' ? 0.1 : 1)
    }
    const dv = want - a.v
    const speeding = abs(want) > abs(a.v) && want * a.v >= 0
    const push = speeding ? min(2.5, K.power / max(abs(a.v), 1.5)) - 0.35 : 6
    a.v += clamp(dv, -max(push, 0.15) * STEP, max(push, 0.15) * STEP)
    if (a.v === 0) return
    a.x += sin(a.hull) * a.v * STEP
    a.y += cos(a.hull) * a.v * STEP
    const [x, y] = pushOut(g, a.x, a.y, K.r)
    if (x !== a.x || y !== a.y) {
      a.x = x
      a.y = y
      a.v *= 0.9
      // Two seconds against a wall and it plans again.
      a.stuck += STEP
      if (a.stuck > 2) { a.stuck = 0; a.path = []; a.spot = null; if (a.legs) a.rounded = true }
    } else a.stuck = max(0, a.stuck - STEP / 4)
  }

  function lay(a: Tank, b: Tank) {
    const K = a.k, gun = K.gun
    a.wob += (abs(a.v) * WOBBLE[K.stab] - a.wob) * min(1, STEP / 0.4)
    if (a.dead) return
    let to = atan2(a.bx - a.x, a.by - a.y)
    let ready = false
    if (gun && a.sees && a.aim) {
      const X = b.x + a.aim.dx, Y = b.y + a.aim.dy
      const tof = gun.guided ? 0 : read(gun.flight.tof, hypot(X - a.x, Y - a.y))
      to = atan2(X + a.bvx * tof - a.x, Y + a.bvy * tof - a.y)
      ready = true
    } else if (!a.sees && a.path.length && !a.met) to = a.hull
    const rel = clamp(turn(to - a.hull), -K.arc, K.arc)
    // The turret turns against the hull, so a hull that turns the other way costs time.
    const now = clamp(turn(a.gun - a.hull), -K.arc, K.arc)
    const speed = (a.stun > 0 ? 0.3 : 1) * K.traverse * STEP
    a.gun = turn(a.hull + now + clamp(K.arc < PI ? rel - now : turn(rel - now), -speed, speed))
    a.stun = max(0, a.stun - STEP)

    if (a.load < 1 && a.burn <= 0) a.load = min(1, a.load + STEP / (a.reload * (1 + 0.6 * (1 - a.crew / K.crew))))
    if (!gun || a.gunFix > 0 || a.stun > 0) { a.onAim = 0; return }
    if (a.load >= 1 && a.belt === 0) a.belt = gun.belt
    const range = hypot(b.x - a.x, b.y - a.y)
    const off = abs(turn(to - a.gun))
    if (!ready || off > max(0.004, (0.5 * a.aim!.size) / range)) { a.onAim = 0; return }
    a.onAim += STEP
    if (a.load < 1 || a.guiding || t < a.next) return
    if (gun.guided && abs(a.v) > 0.3) return
    // Settle the sight, longer for a far or small target. A crew that finds no way through fires in the end all the same.
    const steady = (a.wob + gun.spread) * range < max(0.6 * a.aim!.size, 0.35)
    const care = a.quick * (0.35 + range / 1500) * (a.shots ? 0.7 : 1)
    if (a.onAim < care || (!steady && a.onAim < care + 2) || (!worthIt(a.aim!) && t - a.since < 5)) return
    shoot(a, b, range, to)
  }

  function shoot(a: Tank, b: Tank, range: number, to: number) {
    const gun = a.k.gun!, aim = a.aim!
    const learn = 0.5 ** min(a.shots, 4)
    const rounds = gun.burst ? max(1, min(Math.round(0.4 / gun.gap), a.belt)) : 1
    const across = a.bvx * cos(to) - a.bvy * sin(to)
    const tof = max(read(gun.flight.tof, range), 0.02)
    const err = gun.guided ? 0.25 / range : gun.spread + a.wob
    const h = to + normal() * err + (gun.guided ? 0 : (across * tof * MISJUDGE.lead * learn * normal()) / range)
    const z = aim.z + normal() * err * range + (gun.guided ? 0 : normal() * MISJUDGE.range * learn * range * read(gun.flight.slope, range))
    const x1 = a.x + sin(h) * FAR, y1 = a.y + cos(h) * FAR
    const s: Shot = { by: a, to: b, x0: a.x, y0: a.y, h, speed: range / tof, gone: 0, stopAt: wall(g, a.x, a.y, x1, y1), z, range, rounds, lost: false }
    shells.push(s)
    if (gun.guided) a.guiding = s
    a.shots++
    quietSince = t
    a.flash = t
    a.belt -= rounds
    a.next = t + (gun.burst ? 0.4 : gun.gap)
    if (a.belt <= 0) { a.load = 0; a.belt = 0 }
    if (!gun.burst || t - a.burstAt > 2) tell(a, 'fire', () => (aim.track && !gun.burst ? `${a.k.name} fires at the tracks from ${Math.round(range / 10) * 10} metres.` : gun.burst ? `${a.k.name} fires a burst at ${Math.round(range / 10) * 10} metres.` : `${a.k.name} fires at the ${NAME[aim.zone]} from ${Math.round(range / 10) * 10} metres.`), { zone: aim.zone, at: [a.x, a.y] })
    if (!gun.burst || t - a.burstAt > 2) a.burstAt = t
    // A muzzle flash gives a position away to anyone who can see that far.
    if (!b.dead) {
      b.heard = t
      if (!b.sees && ridged(g, b.x, b.y, a.x, a.y) < 2 && wall(g, b.x, b.y, a.x, a.y) === Infinity) {
        b.spotting = max(b.spotting, 0.7)
        b.bx = clamp(a.x + normal() * range * 0.03, 0, g.w)
        b.by = clamp(a.y + normal() * range * 0.03, 0, g.h)
        b.last = t
      }
    }
  }

  /** One step of a round in the air. True when it is spent. */
  function fly(s: Shot): boolean {
    const a = s.by, b = s.to, gun = a.k.gun!
    const from = s.gone
    s.gone += s.speed * STEP
    if (gun.guided && !s.lost) {
      if (!a.sees || a.dead) s.lost = true
      else {
        // The operator holds the sight on the target, and the missile follows.
        const h = atan2(b.x + (a.aim?.dx ?? 0) - s.x0, b.y + (a.aim?.dy ?? 0) - s.y0)
        s.h += clamp(turn(h - s.h), -0.02, 0.02)
        s.stopAt = wall(g, s.x0, s.y0, s.x0 + sin(s.h) * FAR, s.y0 + cos(s.h) * FAR)
      }
    }
    const dx = sin(s.h), dy = cos(s.h)
    const rx = b.x - s.x0, ry = b.y - s.y0
    const along = rx * dx + ry * dy
    if (s.stopAt <= s.gone && s.stopAt < along) {
      tell(a, 'cover', () => `The shot from ${a.k.the} hits cover.`, { at: [s.x0 + dx * s.stopAt, s.y0 + dy * s.stopAt] })
      return true
    }
    if (along > s.gone || along <= 0) return s.gone > s.range + 60 || along < from - 60
    land(s, dx, dy, along)
    return true
  }

  function land(s: Shot, dx: number, dy: number, along: number) {
    const a = s.by, b = s.to, gun = a.k.gun!, K = b.k
    if (b.dead) return // it is a wreck already, and nothing more is decided there
    const hidden = ridged(g, s.x0, s.y0, b.x, b.y)
    let through = 0, stopped = 0, bounced = 0, missed = 0, cover = 0
    let zone: Zone | undefined, pen = 0, need = 0
    const before = b.crew
    // What a round breaks is found out plate by plate, but in the log the hit itself comes first.
    const first = events.length
    const result = (kind: SimEvent['kind'], text: () => string, m: Partial<SimEvent>) => {
      // A long burst says the same thing over and over.
      if (s.rounds > 1 && events.length === first && b.crew === before && a.told === kind && t - a.toldAt < 2) return
      a.told = kind
      a.toldAt = t
      tell(a, kind, text, m)
      if (keep) events.splice(first, 0, events.pop()!)
    }
    for (let i = 0; i < s.rounds && !b.dead; i++) {
      const wide = s.rounds > 1 ? normal() * gun.spread * along : 0
      const z = s.z + (s.rounds > 1 ? normal() * gun.spread * along : 0)
      if (hidden === 2 || (hidden === 1 && z < 0.62 * K.H)) { cover++; continue }
      const hit = z < 0 || z > K.H ? null : strike(b, s.x0 + dy * wide, s.y0 - dx * wide, dx, dy, z)
      if (!hit) { missed++; continue }
      const at = listed(K.armour, hit.zone)
      const p = read(gun.flight.pen, along) * (1 + 0.03 * normal())
      const n = resistance(gun.shell, at, K.armour, hit.yaw / RAD, rnd())
      if (z < 0.33 * K.H && hit.zone !== 'hullRear' && b.trackFix <= 0 && rnd() < 0.4 * min(1, (gun.shell.caliber * 1000) / 75)) {
        b.trackFix = MEND.tracks
        tell(a, 'tracks', () => `${K.name} loses a track.`, { zone: hit.zone, at: [b.x, b.y] })
      }
      const better = p >= n && !through
      if (better || !zone) { zone = at; pen = p; need = n }
      if (n === Infinity) bounced++
      else if (p < n) stopped++
      else { through++; harm(a, b, at, p, n) }
    }
    const at: XY = [b.x, b.y]
    const more: Partial<SimEvent> = { at, ...(zone && { zone, pen: Math.round(pen), ...(need !== Infinity && { need: Math.round(need) }) }) }
    const what = s.rounds > 1 ? 'burst' : 'shot'
    if (through) {
      const lost = before - b.crew
      last = `${a.k.name} got through the ${NAME[zone!]} of ${K.the}`
      result('through', () => `The ${what} from ${a.k.the} goes through the ${NAME[zone!]} of ${K.the}.`, more)
      if (lost > 0 && !b.dead) tell(a, 'crew', () => `${K.name} loses ${lost === 1 ? 'one crew member' : `${lost} crew members`}.`, { at })
    } else if (bounced) result('bounce', () => `The ${what} from ${a.k.the} bounces off the ${NAME[zone!]} of ${K.the}.`, more)
    else if (stopped) result('stopped', () => `The ${NAME[zone!]} of ${K.the} stops the ${what}: ${Math.round(pen)} mm against ${Math.round(need)} mm.`, more)
    else if (cover) result('cover', () => `The ${what} from ${a.k.the} hits the ridge.`, { at })
    else if (missed) result('miss', () => `The ${what} from ${a.k.the} misses.`, { at })
    if (!b.dead) {
      // Being hit tells a crew where it came from.
      if (!b.sees) { b.bx = clamp(s.x0 + normal() * along * 0.04, 0, g.w); b.by = clamp(s.y0 + normal() * along * 0.04, 0, g.h); b.last = t; b.met = true }
      if (b.crew <= K.crew / 2 && before > K.crew / 2) b.hideUntil = t + 8
    } else {
      how = zone === 'hullSide' ? 'side' : zone === 'hullRear' || zone === 'turretRear' ? 'rear' : zone === 'hullFront' || zone === 'hullLower' ? 'front' : 'turret'
      last = `${a.k.name} knocked out ${K.the} with a ${what} through the ${NAME[zone!]}`
      tell(a, 'out', () => `${K.name} is knocked out.`, { at })
    }
  }

  /** Which plate a level line at this height meets first, and how far off square. */
  function strike(b: Tank, x0: number, y0: number, dx: number, dy: number, z: number): { zone: Zone; yaw: number } | null {
    const K = b.k, upper = z > 0.62 * K.H
    const h = upper ? b.gun : b.hull, L = upper ? K.W * 0.85 : K.L, W = upper ? K.W * 0.75 : K.W
    const fx = sin(h), fy = cos(h)
    const px = x0 - b.x, py = y0 - b.y
    const p = px * fx + py * fy, q = px * fy - py * fx, dp = dx * fx + dy * fy, dq = dx * fy - dy * fx
    const p1 = dp ? (-Math.sign(dp) * L - p) / dp : -Infinity, p2 = dp ? (Math.sign(dp) * L - p) / dp : Infinity
    const q1 = dq ? (-Math.sign(dq) * W - q) / dq : -Infinity, q2 = dq ? (Math.sign(dq) * W - q) / dq : Infinity
    if ((!dp && abs(p) > L) || (!dq && abs(q) > W) || max(p1, q1) > min(p2, q2)) return null
    if (p1 >= q1) {
      const yaw = Math.acos(min(1, abs(dp))), across = abs(q + dq * p1)
      if (dp > 0) return { zone: upper ? 'turretRear' : 'hullRear', yaw }
      return { zone: upper ? (across < 0.35 && K.armour.mantlet ? 'mantlet' : 'turretFront') : z < 0.34 * K.H ? 'hullLower' : 'hullFront', yaw }
    }
    return { zone: upper ? 'turretSide' : 'hullSide', yaw: Math.acos(min(1, abs(dq))) }
  }

  /**
   * ESTIMATE of what a round does inside. Each crew member near the plate is lost with a chance that grows with the calibre and
   * with the penetration left over, and depends on the kind of round. The same round may set off ammunition, start a fire, or
   * break the gun when it comes in through the front of the turret. Under two crew members the vehicle is out, as in the game.
   */
  function harm(a: Tank, b: Tank, zone: Zone, pen: number, need: number) {
    const shell = a.k.gun!.shell, K = b.k
    const power = violence(shell) * (0.75 + 0.35 * min(1, (pen - need) / max(need, 20)))
    const [inTurret, inHull] = REACH[zone]
    const hull = K.crew > 3 ? 2 : 1
    let gone = 0
    for (let i = 0; i < b.crew; i++) if (rnd() < min(0.95, power * (i < b.crew - hull ? inTurret : inHull))) gone++
    b.crew -= gone
    // Somebody has to take the empty seat first.
    if (gone) b.stun = 2 + 1.5 * gone
    if (rnd() < AMMO[zone] * (power / 0.4)) { b.crew = 0; tell(a, 'fire-start', () => `The ammunition in ${K.the} goes up.`, { at: [b.x, b.y] }) }
    else if (rnd() < FIRE[zone] * (power / 0.4) && b.burn <= 0) { b.burn = MEND.fire; tell(a, 'fire-start', () => `${K.name} is on fire.`, { at: [b.x, b.y] }) }
    if (b.gunFix <= 0 && rnd() < (zone === 'mantlet' ? 0.35 : zone === 'turretFront' ? 0.2 : 0.04) * min(1, (shell.caliber * 1000) / NORM)) { b.gunFix = MEND.gun; tell(a, 'gun', () => `The gun of ${K.the} is damaged.`, { at: [b.x, b.y] }) }
    if (b.crew < 2) { b.crew = max(0, b.crew); b.dead = true }
  }

  function wear(b: Tank, a: Tank) {
    if (b.dead) return
    b.gunFix = max(0, b.gunFix - STEP)
    if (abs(b.v) < 0.2) b.trackFix = max(0, b.trackFix - STEP)
    if (b.burn <= 0) return
    b.burn = max(0, b.burn - STEP)
    if (rnd() < 0.1 * STEP) { b.crew--; tell(a, 'crew', () => `The fire costs ${b.k.the} one crew member.`, { at: [b.x, b.y] }) }
    if (b.crew < 2 || rnd() < 0.03 * STEP) {
      b.dead = true
      how = 'fire'
      last = `${b.k.name} burned out after a hit from ${a.k.the}`
      tell(a, 'out', () => `${b.k.name} is knocked out by the fire.`, { at: [b.x, b.y] })
    }
  }

  const snap = (a: Tank, b: Tank): TankState => ({
    at: [a.x, a.y], hull: (a.hull / RAD + 360) % 360, gun: (a.gun / RAD + 360) % 360, v: a.v, load: a.load, seen: b.sees, hullDown: a.exposed === 1,
    crew: a.crew, crewMax: a.k.crew, gunOut: a.gunFix > 0, tracksOut: a.trackFix > 0, burning: a.burn > 0, dead: a.dead, doing: a.dead ? 'Knocked out' : a.doing,
  })
  const record = () => {
    if (keep) frames.push({ me: snap(me, foe), foe: snap(foe, me), shells: shells.map((s): ShellState => ({ by: s.by.side, at: [s.x0 + sin(s.h) * s.gone, s.y0 + cos(s.h) * s.gone], heading: (s.h / RAD + 360) % 360 })) })
  }

  let end = -1
  for (let n = 0; ; n++) {
    t = n * STEP
    if (n % 2 === 0) {
      for (const [a, b] of pair) look(a, b)
      record()
    }
    if (n % 5 === 0) for (const [a, b] of pair) if (!a.dead && !b.dead) think(a, b)
    for (const [a] of pair) drive(a)
    const gapX = foe.x - me.x, gapY = foe.y - me.y, gap = hypot(gapX, gapY) || 1, room = (me.k.L + foe.k.L) * 0.8
    if (gap < room) for (const [a, s] of [[me, -1], [foe, 1]] as const) {
      ;[a.x, a.y] = pushOut(g, a.x + (s * gapX * (room - gap)) / gap / 2, a.y + (s * gapY * (room - gap)) / gap / 2, a.k.r)
      a.v *= 0.5
    }
    for (const [a, b] of pair) if (!b.dead) lay(a, b)
    for (let i = shells.length - 1; i >= 0; i--) if (fly(shells[i]!)) { const [s] = shells.splice(i, 1); if (s!.by.guiding === s) s!.by.guiding = null }
    for (const [a, b] of pair) wear(a, b)
    // A moment longer, so a round already in the air can still land.
    if (end < 0 && (me.dead || foe.dead)) end = t + 1.5
    if ((end >= 0 && t >= end) || t >= (g.h > 1000 ? 1.5 : 1) * LIMIT || (t > 60 && t - max(quietSince, me.last, foe.last) > (me.met || foe.met ? 45 : g.h / 12))) break
  }
  if (keep && frames.length) record()
  const winner = me.dead === foe.dead ? null : foe.dead ? 'me' : 'foe'
  const why = winner ? `${last}.` : me.dead ? 'Both knocked each other out.' : me.shots + foe.shots === 0 ? 'Neither got a shot at the other.' : 'Both were still in the fight when the time ran out.'
  return { dt: STEP * 2, frames, events, winner, seconds: Math.round(t * 10) / 10, why, how: winner ? how : null }
}

export function simulate(input: SimInput): SimRun {
  return fight(prepare(input), input.seed, true)
}

/** Fight number i of a series, without frames or log. */
const seedOf = (i: number) => Math.imul(i + 1, 0x9e3779b1) >>> 0

/** Fights `runs` duels, starting from number `first` of the series, and keeps the seed of every one that somebody won. */
export function survey(input: Omit<SimInput, 'seed'>, runs = 100, first = 0): Survey {
  const setup = prepare(input), out = { me: 0, foe: 0, none: 0 }, times: number[] = [], wins: Win[] = []
  for (let i = first; i < first + runs; i++) {
    const seed = seedOf(i), r = fight(setup, seed, false)
    out[r.winner ?? 'none']++
    times.push(r.seconds)
    if (r.winner && r.how) wins.push({ seed, side: r.winner, how: r.how })
  }
  return { odds: { runs, ...out, medianSeconds: times.sort((a, b) => a - b)[times.length >> 1] ?? 0 }, wins }
}

/** How often each side wins over a number of fights. The same input always gives the same answer. */
export const odds = (input: Omit<SimInput, 'seed'>, runs = 100): Odds => survey(input, runs).odds
