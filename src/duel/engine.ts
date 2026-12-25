import type { Shell, Vehicle, Weapon } from '../types'
import type { Armour, DuelPlan, Plate, TankStats } from '../types2'
import { penAt } from '../engine'

export interface DuelData {
  weapons: Record<string, Weapon>
  stats: Record<string, TankStats | undefined>
  armour: Record<string, Armour | undefined>
}

export type Zone = keyof Armour
export type Result = 'through' | 'maybe' | 'no'
type Row = DuelPlan['mine']['zones'][number]
export interface Shot { shell: Shell; gun: number; weapon: Weapon; zones: Row[]; reaches: boolean }

/**
 * How many times thicker a plate acts, per shell family. Columns: angle between path and plate surface, 5 to 90 degrees in
 * steps of 5 (90 is square on). First number of a row: shell calibre over plate thickness.
 * Resampled from gamedata/damage_model/slope_effect.blkx.
 */
const SLOPE: Record<string, number[][]> = {
  ap: [
    [0.5, 84.0, 49.54, 28.94, 17.36, 3.59, 2.96, 2.37, 2.16, 1.94, 1.73, 1.6, 1.39, 1.24, 1.13, 1.07, 1.02, 1.0, 1.0],
    [1.0, 34.4, 21.8, 13.75, 8.64, 3.25, 2.69, 2.17, 1.98, 1.79, 1.6, 1.37, 1.21, 1.11, 1.03, 1.0, 1.0, 1.0, 1.0],
    [1.33, 23.8, 15.57, 10.09, 6.47, 3.15, 2.61, 2.1, 1.92, 1.74, 1.56, 1.29, 1.15, 1.06, 1.0, 1.0, 1.0, 1.0, 1.0],
    [1.5, 20.6, 13.63, 8.94, 5.78, 3.06, 2.54, 2.05, 1.87, 1.7, 1.52, 1.25, 1.12, 1.04, 1.0, 1.0, 1.0, 1.0, 1.0],
    [2.0, 14.13, 9.65, 6.53, 4.3, 2.95, 2.45, 1.98, 1.81, 1.65, 1.48, 1.17, 1.06, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
    [2.5, 10.6, 7.42, 5.13, 3.44, 2.8, 2.33, 1.89, 1.73, 1.58, 1.42, 1.12, 1.01, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
  ],
  apbc: [
    [0.5, 1689.65, 331.8, 92.36, 33.35, 14.69, 7.36, 3.12, 2.18, 1.7, 1.47, 1.31, 1.21, 1.14, 1.1, 1.07, 1.05, 1.0, 1.0],
    [1.0, 221.3, 56.2, 20.22, 9.47, 5.33, 3.49, 2.11, 1.68, 1.44, 1.31, 1.21, 1.15, 1.1, 1.07, 1.05, 1.03, 1.0, 1.0],
    [1.33, 95.1, 26.89, 10.76, 5.62, 3.5, 2.56, 1.79, 1.5, 1.34, 1.25, 1.17, 1.12, 1.09, 1.06, 1.04, 1.03, 1.0, 1.0],
    [1.5, 68.37, 20.14, 8.4, 4.58, 2.97, 2.27, 1.68, 1.44, 1.3, 1.22, 1.16, 1.11, 1.08, 1.06, 1.04, 1.03, 1.0, 1.0],
    [2.0, 28.98, 9.51, 4.42, 2.69, 1.93, 1.66, 1.42, 1.29, 1.21, 1.16, 1.12, 1.09, 1.06, 1.05, 1.03, 1.02, 1.0, 1.0],
    [2.5, 15.06, 5.37, 2.71, 1.79, 1.39, 1.3, 1.25, 1.18, 1.15, 1.12, 1.09, 1.07, 1.05, 1.04, 1.03, 1.02, 1.0, 1.0],
  ],
  apc: [
    [0.5, 17.57, 12.06, 8.79, 6.46, 5.05, 3.64, 3.0, 2.42, 2.01, 1.72, 1.49, 1.32, 1.21, 1.13, 1.07, 1.04, 1.0, 1.0],
    [1.0, 12.82, 9.05, 6.74, 5.08, 4.0, 3.07, 2.53, 2.1, 1.79, 1.56, 1.39, 1.26, 1.17, 1.1, 1.05, 1.02, 1.0, 1.0],
    [1.33, 11.24, 8.04, 6.04, 4.59, 3.63, 2.87, 2.36, 1.98, 1.7, 1.5, 1.35, 1.24, 1.15, 1.08, 1.04, 1.01, 1.0, 1.0],
    [1.5, 10.68, 7.67, 5.78, 4.41, 3.5, 2.79, 2.3, 1.94, 1.67, 1.47, 1.33, 1.23, 1.14, 1.08, 1.03, 1.01, 1.0, 1.0],
    [2.0, 9.35, 6.8, 5.17, 3.99, 3.17, 2.59, 2.14, 1.82, 1.59, 1.42, 1.29, 1.21, 1.13, 1.06, 1.02, 1.0, 1.0, 1.0],
    [2.5, 8.44, 6.2, 4.74, 3.69, 2.94, 2.46, 2.03, 1.74, 1.54, 1.37, 1.27, 1.19, 1.11, 1.05, 1.02, 1.0, 1.0, 1.0],
  ],
  apds: [
    [1.0, 30.0, 10.36, 6.13, 4.48, 3.32, 2.62, 2.1, 1.64, 1.31, 1.18, 1.12, 1.09, 1.06, 1.05, 1.03, 1.02, 1.01, 1.0],
  ],
  apds_early: [
    [1.0, 17.0, 15.0, 8.76, 6.08, 4.64, 3.58, 2.89, 2.37, 1.98, 1.58, 1.41, 1.24, 1.17, 1.09, 1.06, 1.02, 1.01, 1.0],
  ],
  apds_l15: [
    [1.0, 15.0, 5.0, 3.73, 2.75, 2.2, 1.84, 1.59, 1.44, 1.34, 1.27, 1.2, 1.15, 1.1, 1.05, 1.01, 1.0, 1.0, 1.0],
  ],
  apds_fs: [
    [1.0, 12.85, 5.7, 4.2, 2.7, 2.33, 1.96, 1.8, 1.63, 1.47, 1.3, 1.26, 1.22, 1.19, 1.17, 1.11, 1.06, 1.03, 1.0],
  ],
  apds_fs_full_body_steel: [
    [1.0, 12.05, 4.1, 3.3, 2.51, 2.04, 1.76, 1.58, 1.45, 1.35, 1.26, 1.21, 1.15, 1.1, 1.06, 1.04, 1.03, 1.02, 1.0],
  ],
  apds_fs_tungsten_small_core_tank: [
    [1.0, 13.45, 6.9, 5.5, 3.5, 3.05, 2.6, 2.24, 1.88, 1.76, 1.64, 1.43, 1.22, 1.19, 1.17, 1.11, 1.06, 1.03, 1.0],
  ],
  apds_fs_tungsten_l10_l15_tank: [
    [1.0, 14.28, 6.16, 4.62, 3.07, 2.6, 2.13, 1.9, 1.68, 1.55, 1.46, 1.38, 1.29, 1.18, 1.06, 1.04, 1.01, 1.0, 1.0],
  ],
  apds_fs_long: [
    [1.0, 12.65, 5.3, 3.85, 2.4, 2.06, 1.73, 1.64, 1.55, 1.43, 1.3, 1.25, 1.19, 1.12, 1.06, 1.04, 1.01, 1.01, 1.0],
  ],
  apcr: [
    [0.5, 17.0, 16.0, 14.0, 11.0, 7.4, 4.5, 3.4, 2.9, 2.3, 1.77, 1.55, 1.35, 1.2, 1.13, 1.08, 1.04, 1.02, 1.0],
    [1.0, 17.0, 15.0, 13.2, 10.0, 7.0, 4.3, 3.3, 2.85, 2.25, 1.76, 1.5, 1.3, 1.2, 1.13, 1.08, 1.04, 1.02, 1.0],
  ],}

/** Angle to the surface at which a bounce becomes an even chance: [calibre over thickness, degrees]. From ricochet.blkx. */
const BOUNCE: Record<string, [number, number][]> = {
  ap: [[1, 30], [1.3, 29], [1.5, 23], [1.65, 22], [3, 17], [6, 15]],
  apbc: [[0.9, 28.7], [1, 26.8], [1.3, 26.6], [1.5, 22.3], [1.65, 18], [3, 16], [6, 10]],
  apcr: [[0.5, 14.5], [1, 20]],
  apds: [[0.5, 19], [1, 12.2], [1.5, 8.7]],
  apds_fs: [[1, 13], [4, 13], [6, 6]],
  apds_fs_long: [[1, 10], [2, 10], [2.5, 6]],
  apds_fs_full_body_steel: [[1, 14], [4, 14], [6, 6]],
  heat: [[1, 21.4]], heat_fs: [[1, 18]], atgm: [[1, 8]], he: [[1, 10]],
}
/** At this ratio of calibre to thickness the game drops slope and ricochet altogether. */
const OVERMATCH = 7

type Family = 'kinetic' | 'heat' | 'hesh' | 'he'

export function family(s: Shell): Family {
  if (s.kind === 'HESH') return 'hesh'
  if (s.kind === 'HEAT' || s.kind === 'HEATFS') return 'heat'
  if (s.kind === 'ATGM') return s.rawType.includes('_ke_') ? 'kinetic' : /_he_|_vt_/.test(s.rawType) ? 'he' : 'heat'
  if (s.kind === 'HE' || s.kind === 'ROCKET' || s.kind === 'SHRAPNEL' || s.rawType === 'sam_tank') return 'he'
  return 'kinetic'
}

/** Which slope table a shell uses. */
function preset(s: Shell): string {
  const r = s.rawType
  if (s.kind === 'APCR') return 'apcr'
  if (s.kind === 'APDS') return r.includes('early') ? 'apds_early' : r.includes('l15') ? 'apds_l15' : 'apds'
  if (s.kind === 'APFSDS') {
    if (r.includes('full_body')) return 'apds_fs_full_body_steel'
    if (r.includes('small_core')) return 'apds_fs_tungsten_small_core_tank'
    if (r.includes('l10_l15')) return 'apds_fs_tungsten_l10_l15_tank'
    return r.includes('long') ? 'apds_fs_long' : 'apds_fs'
  }
  if (/^(aphebc|apbc_tank)/.test(r)) return 'apbc'
  if (/^(apc|sapcbc)/.test(r)) return 'apc'
  return 'ap'
}

const RAD = Math.PI / 180
const between = (a: number, b: number, f: number) => a + (b - a) * f

/** Value at x on a list of [x, y], held flat past both ends. */
function along(list: [number, number][], x: number): number {
  const i = list.findIndex((p) => p[0] >= x)
  if (i === 0) return list[0]![1]
  if (i < 0) return list.at(-1)![1]
  const [p, q] = [list[i - 1]!, list[i]!]
  return between(p[1], q[1], (x - p[0]) / (q[0] - p[0]))
}

/** Thickness multiplier when the path meets the plate at `surface` degrees from its face. Infinity is a bounce. */
export function slopeEffect(shell: Shell, mm: number, surface: number): number {
  const kind = family(shell)
  const ratio = (shell.caliber * 1000) / Math.max(mm, 0.1)
  if (kind === 'hesh' || ratio >= OVERMATCH) return 1
  const a = Math.min(Math.max(surface, 5), 90)
  if (kind === 'heat' || kind === 'he') {
    const fuse = kind === 'he' ? 'he' : shell.kind === 'ATGM' ? 'atgm' : shell.kind === 'HEAT' ? 'heat' : 'heat_fs'
    return a < along(BOUNCE[fuse]!, 1) ? Infinity : 1 / Math.sin(a * RAD)
  }
  const key = preset(shell)
  const bounce = key === 'apc' ? 'apbc' : key.startsWith('apds_fs_tungsten') ? 'apds_fs' : key === 'apds_early' || key === 'apds_l15' ? 'apds' : key
  if (a < along(BOUNCE[bounce]!, ratio)) return Infinity
  const i = Math.min(Math.floor(a / 5) - 1, 16)
  const rows = SLOPE[key]!.map((r): [number, number] => [r[0]!, between(r[i + 1]!, r[i + 2]!, a / 5 - 1 - i)])
  return along(rows, ratio)
}

const FRONT: Zone[] = ['hullFront', 'hullLower', 'turretFront', 'mantlet']
const FLANK: Zone[] = ['hullSide', 'turretSide', 'hullRear', 'turretRear']
const ZONES: Zone[] = [...FRONT, ...FLANK]

/**
 * The files give thickness without slope, so each zone gets the least and the most slope (degrees from upright) usual
 * there. A round that beats the plate at its most is "through", one that fails at its least is "no".
 */
const LEAN: Partial<Record<Zone, [number, number]>> = {
  hullFront: [10, 60], hullLower: [10, 55], hullSide: [0, 30], hullRear: [0, 30],
  turretFront: [0, 35], mantlet: [0, 25], turretSide: [0, 30], turretRear: [0, 20],
}
/** Upper front plates whose slope is published (Wikipedia or the War Thunder wiki), give or take 3 degrees. */
const GLACIS: [RegExp, number][] = [
  [/pzkpfw_vi_ausf_[eh]/, 10], [/pzkpfw_v_ausf/, 55], [/tiger_ii|kungstiger/, 50], [/(^|_)t_34_(?!100)/, 60], [/m4a3e[28]/, 47], [/(^|_)t_5[45]/, 60],
  [/(^|_)t_62/, 60], [/m26_pershing/, 46], [/m60a[13]/, 65], [/m48a/, 60], [/chieftain_mk/, 72], [/ussr_is_3/, 55],
  [/m10_achilles/, 55], [/leopard_i(_|$)/, 60], [/strv_103/, 77],
]
/** Composite glacis of the T-64 family and its relatives: laid back 60 to 70 degrees. */
const LAID_BACK = /(^|_)(t_(64|72|80|90)|ztz_9|vt_4|al_khalid)/

export interface Known { mm: number; ke?: number; ce?: number; era?: Plate['era']; lean: [number, number]; behind?: boolean }
export type Known3 = Partial<Record<Zone, Known>>

/** Composite, as opposed to steel of a better or worse grade. */
const layered = (p?: Plate): p is Plate & { ke: number; ce: number } => !!p && p.ke !== undefined && p.ce !== undefined && (p.ke > p.mm * 1.3 || Math.abs(p.ce - p.ke) > p.ke * 0.1)
const RAW = new WeakMap<Armour, Known3>()

/**
 * The armour of a vehicle, made fit to reason with:
 * - a front, side or rear plate under 40 % of the game's own armour card is an inner or minor part: the card counts instead;
 * - a lower front plate under 40 % of the upper one is dropped for the same reason;
 * - on a tank with composite in front, thin steel listed for the hull or turret front lies almost flat or sits over the
 *   composite (`behind`), so nothing is promised about it.
 */
export function known(v: Vehicle, data: DuelData): Known3 {
  const a = data.armour[v.id]
  if (!a) return {}
  const seen = RAW.get(a)
  if (seen) return seen
  const s = data.stats[v.id]
  const card: Partial<Record<Zone, number>> = { hullFront: s?.hull?.[0], hullSide: s?.hull?.[1], hullRear: s?.hull?.[2], turretFront: s?.turret?.[0], turretSide: s?.turret?.[1], turretRear: s?.turret?.[2] }
  const composite = layered(a.hullFront) || layered(a.hullLower) || layered(a.turretFront)
  const glacis = GLACIS.find(([re]) => re.test(v.id))?.[1]
  const out: Known3 = {}
  for (const z of ZONES) {
    const p = a[z]
    if (!p) continue
    const lean: [number, number] = z !== 'hullFront' ? LEAN[z]! : glacis !== undefined ? [glacis - 3, glacis + 3] : composite && LAID_BACK.test(v.id) ? [60, 70] : layered(p) ? [0, 45] : LEAN[z]!
    if (layered(p)) {
      out[z] = { mm: p.mm, ke: p.ke, ce: p.ce, era: p.era, lean }
      continue
    }
    let mm = p.ke ?? p.mm
    if (mm < (card[z] ?? 0) * 0.4) mm = card[z]!
    if (z === 'hullLower' && mm < (out.hullFront && out.hullFront.ke === undefined ? out.hullFront.mm : (card.hullFront ?? 0)) * 0.4) continue
    const behind = composite && ((z === 'hullFront' && mm < 100) || (z === 'turretFront' && mm < 100) || (z === 'hullLower' && mm < 60))
    out[z] = { mm, era: p.era, lean, ...(behind && { behind }) }
  }
  // The mantlet hangs in front of the turret face, so a round has to get through at least as much steel there.
  if (out.mantlet && out.turretFront && out.turretFront.ke === undefined && !out.turretFront.behind) out.mantlet.mm = Math.max(out.mantlet.mm, out.turretFront.mm)
  RAW.set(a, out)
  return out
}

/** Least and most a zone stops, mm of penetration at 0 degrees. */
function protection(shell: Shell, zone: Zone, all: Known3): [number, number] {
  const p = all[zone]!
  const kind = family(shell)
  const chemical = kind !== 'kinetic'
  const extra = p.era ? (chemical ? (shell.rawType.includes('tandem') ? 0 : p.era.ce) : p.era.ke) : 0
  const stated = chemical ? p.ce : p.ke
  const base = stated ?? p.mm
  const at = (lean: number) => base * (kind === 'hesh' ? 1 : slopeEffect(shell, base, 90 - lean))
  const [a, b] = p.lean
  // Past its bounce angle a round never bites, so take the steepest lean that still does and half as much again.
  let hi = at(b)
  for (let lean = b; !Number.isFinite(hi) && lean >= 0; lean--) hi = at(lean) * 1.5
  let lo = Math.min(at(a), hi)
  // A composite figure is summed from its layers, so it is good to about 15 %.
  if (stated !== undefined) [lo, hi] = [lo * 0.9, hi * 1.15]
  else if (kind === 'hesh') [lo, hi] = [lo * 0.9, hi * 1.1]
  if (p.behind) hi = Math.max(hi, ...(['hullFront', 'hullLower', 'turretFront'] as Zone[]).filter((z) => all[z]?.ke !== undefined).map((z) => protection(shell, z, all)[1] - extra))
  return [lo + extra, hi + extra]
}

/**
 * Penetration one plate asks of a round that arrives `yaw` degrees off square, seen from above. `spot` runs from 0, the
 * plate's most upright part, to 1, its steepest. Infinity is a bounce. For the battle simulation, which knows the real angle.
 */
export function resistance(shell: Shell, zone: Zone, all: Known3, yaw: number, spot: number): number {
  const p = all[zone]
  if (!p) return 0
  const kind = family(shell)
  const chemical = kind !== 'kinetic'
  const extra = p.era ? (chemical ? (shell.rawType.includes('tandem') ? 0 : p.era.ce) : p.era.ke) : 0
  const stated = chemical ? p.ce : p.ke
  const base = stated ?? p.mm
  const lean = between(p.lean[0], p.lean[1], spot)
  const slope = kind === 'hesh' ? 1 : slopeEffect(shell, base, Math.asin(Math.cos(lean * RAD) * Math.cos(yaw * RAD)) / RAD)
  let need = base * slope * (stated !== undefined ? 0.9 + 0.25 * spot : 1)
  if (p.behind && spot > 0.3) for (const z of ['hullFront', 'hullLower', 'turretFront'] as Zone[]) if (all[z]?.ke !== undefined) need = Math.max(need, resistance(shell, z, all, yaw, spot) - extra)
  return need + extra
}

function judge(shell: Shell, pen: number, zone: Zone, all: Known3): Row {
  const [lo, hi] = protection(shell, zone, all).map(Math.round) as [number, number]
  const p = Math.round(pen)
  const result: Result = p >= hi ? 'through' : p < lo ? 'no' : 'maybe'
  return { zone, result, pen: p, need: result === 'no' ? lo : hi }
}

const SCORE: Record<Result, number> = { through: 2, maybe: 1, no: 0 }
const WEIGHT: Partial<Record<Zone, number>> = { hullFront: 3, turretFront: 3, hullLower: 2, mantlet: 1.5, hullSide: 1.5, turretSide: 1, hullRear: 0.5, turretRear: 0.5 }
/** What a hit does inside, used only between shells that get through equally well. */
const DAMAGE: Record<string, number> = { APHE: 3, APFSDS: 2.5, HEATFS: 2, ATGM: 2, APDS: 1.8, AP: 1.8, HESH: 1.5, HEAT: 1.3, HE: 1, ROCKET: 1, APCR: 0.8, SHRAPNEL: 0.2, OTHER: 0.2 }

/** The most steel anywhere on the front or side, mm. */
const thickest = (a: Known3) => Math.max(0, ...ZONES.map((z) => a[z]?.ke ?? a[z]?.mm ?? 0))

/** Shells with a proper bang or a heavy core. When one of these gets through somewhere, APCR stays in the rack: it does too little inside. */
const FULL = new Set(['APHE', 'AP', 'APDS', 'APFSDS', 'HEATFS'])

/** The round to load against this armour at this range, and what it does to each zone. */
export function bestShot(v: Vehicle, target: Vehicle, range: number, data: DuelData): Shot | null {
  const full = choose(v, target, range, data, (s) => FULL.has(s.kind))
  if (full?.reaches && full.zones.some((r) => r.result === 'through' || (r.result === 'maybe' && r.zone !== 'hullLower' && !r.zone.endsWith('Rear')))) {
    const any = choose(v, target, range, data, (s) => s.kind !== 'APCR')
    return any ?? full
  }
  return choose(v, target, range, data, () => true)
}

/** The round that does most behind one plate: of those that go through with a little to spare, the one with the most filler. */
function loadFor(shot: Shot, v: Vehicle, target: Vehicle, zone: Zone, range: number, data: DuelData): Shot {
  if (!['APHE', 'AP', 'APCR'].includes(shot.shell.kind)) return shot
  const armour = known(target, data), all = v.guns[shot.gun]!.shells
  const worth = (s: Shell) => (DAMAGE[s.kind] ?? 0) + Math.min(s.tnt ?? 0, 0.3) * 4
  const fit = shot.weapon.shells.filter((s) => all.includes(s.id) && ['APHE', 'AP'].includes(s.kind) && s.pen?.length && (s.maxDistance === null || range <= s.maxDistance))
    .map((s) => ({ s, row: judge(s, penAt(s, range) ?? 0, zone, armour) })).filter(({ row }) => row.result === 'through' && row.pen >= row.need * 1.08)
    .sort((a, b) => worth(b.s) - worth(a.s))[0]
  if (!fit || worth(fit.s) <= worth(shot.shell)) return shot
  const pen = penAt(fit.s, range) ?? 0
  return { ...shot, shell: fit.s, zones: ZONES.flatMap((z) => (armour[z] ? [judge(fit.s, pen, z, armour)] : [])) }
}

function choose(v: Vehicle, target: Vehicle, range: number, data: DuelData, may: (s: Shell) => boolean): Shot | null {
  const armour = known(target, data)
  const soft = thickest(armour) <= 20
  let best: (Shot & { score: number }) | null = null
  const armed = v.guns.some((g) => g.role !== 'machinegun' && g.role !== 'coaxial')
  v.guns.forEach((g, gun) => {
    const weapon = data.weapons[g.weapon]
    if (!weapon || (armed && (g.role === 'machinegun' || (g.role === 'coaxial' && weapon.kind === 'machinegun')))) return
    for (const id of g.shells) {
      const shell = weapon.shells.find((s) => s.id === id)
      if (!shell || shell.kind === 'SMOKE' || !shell.pen?.length || !may(shell)) continue
      const pen = shell.maxDistance !== null && range > shell.maxDistance ? undefined : penAt(shell, range)
      const zones = ZONES.flatMap((z) => (armour[z] ? [judge(shell, pen ?? 0, z, armour)] : []))
      const goes = zones.reduce((n, r) => n + SCORE[r.result] * WEIGHT[r.zone]!, 0)
      // High explosive takes a thin-skinned vehicle apart, solid shot can pass clean through it.
      const damage = soft && shell.kind === 'HE' && shell.caliber >= 0.07 ? 4 : (DAMAGE[shell.kind] ?? 0.2)
      const score = (pen === undefined ? -100 : 0) + goes + damage * 0.6 + Math.min(pen ?? 0, 1000) / 1000
      if (!best || score > best.score) best = { shell, gun, weapon, zones, reaches: pen !== undefined, score }
    }
  })
  return best
}

const pick = (rows: Row[], zones: Zone[]) => rows.filter((r) => zones.includes(r.zone))
const level = (rows: Row[], zones: Zone[]) => Math.max(0, ...pick(rows, zones).map((r) => SCORE[r.result]))
/** The same for my own shots: a "maybe" with under three quarters of the penetration is not worth planning on. */
const odds = (rows: Row[], zones: Zone[]) => level(rows.filter((r) => r.result !== 'maybe' || r.pen >= r.need * 0.75), zones)
/** What a shot does to the front as a whole, 0 to 2. No plates in the files counts as open, nothing to shoot counts as 0. */
export const frontLevel = (shot: Shot | null, own: boolean): 0 | 1 | 2 => (!shot || !shot.reaches ? 0 : !shot.zones.length ? 2 : (own ? odds : level)(shot.zones, FRONT)) as 0 | 1 | 2
/** The best zone to hit: sure before unsure, then big before small. Past 15 % to spare, more changes nothing. */
const SIZE: Partial<Record<Zone, number>> = { hullFront: 0.35, hullLower: 0.3, turretFront: 0.2, hullSide: 0.35, turretSide: 0.2, hullRear: 0.2, turretRear: 0.1 }
function weakest(rows: Row[], zones: Zone[]): Row | null {
  const value = (r: Row) => SCORE[r.result] * 10 + Math.min(r.pen / Math.max(r.need, 1), 1.15) * 2 + (SIZE[r.zone] ?? 0)
  const open = pick(rows, zones).filter((r) => r.result !== 'no')
  return open.sort((a, b) => value(b) - value(a))[0] ?? null
}

/**
 * Hull angle that holds front and side against one round, and how far past it the side still holds. Null when there is no gain: the front already holds square on,
 * the round goes through at every angle, the plates are thin, or the front is composite and turning only shows the side.
 */
export function hullAngle(a: Known3, shell: Shell, pen: number): { deg: number; limit: number } | null {
  const { hullFront: f, hullSide: s } = a
  const kind = family(shell)
  if (!f || !s || f.mm < 40 || s.mm < 25 || kind === 'hesh' || kind === 'he' || f.ke !== undefined || f.behind) return null
  const chemical = kind === 'heat' && !shell.rawType.includes('tandem')
  const extra = (p: Known) => (p.era ? (chemical ? p.era.ce : kind === 'kinetic' ? p.era.ke : 0) : 0)
  const plate = (p: Known, deg: number) => p.mm * slopeEffect(shell, p.mm, Math.asin(Math.cos(p.lean[0] * RAD) * Math.cos(deg * RAD)) / RAD) + extra(p)
  // The hull front is as good as the weaker of its two plates.
  const front = (deg: number) => Math.min(plate(f, deg), a.hullLower ? plate(a.hullLower, deg) : Infinity)
  const side = (deg: number) => s.mm * slopeEffect(shell, s.mm, deg) + extra(s)
  const square = front(0)
  if (square >= pen * 1.1) return null
  const holds = (deg: number) => Math.min(front(deg), side(deg))
  const angles = Array.from({ length: 26 }, (_, i) => 15 + i)
  const top = Math.max(...angles.map(holds))
  if (top < pen || top <= square * 1.05) return null
  const from = angles.find((x) => holds(x) >= pen)!
  let limit = from
  while (limit < 60 && side(limit + 1) >= pen) limit++
  // Nobody holds an angle to the degree in a fight. Halfway leaves room both ways, but never more than 5 past what is needed.
  if (limit - from < 6) return null
  return { deg: Math.min(from + 5, Math.round((from + limit) / 2), 40), limit }
}

/** Tanks with upright plates and thick sides. Only these gain from turning the hull. On a sloped front the side opens first. */
const BOXY = /pzkpfw_vi_(ausf_[eh]|p)|vk_45_?01|(^|_)kv_(1|2|85|220)|churchill|matilda/
export const boxy = (v: Vehicle) => BOXY.test(v.id)
/** The game's wiki names the commander's cupola as a weak spot of both Tigers. */
const CUPOLA = /pzkpfw_vi_(ausf_[beh]|b_)|tiger_ii|kungstiger/

export const NAME: Record<Zone, string> = {
  hullFront: 'upper front plate', hullLower: 'lower front plate', hullSide: 'hull side', hullRear: 'hull rear',
  turretFront: 'turret front', mantlet: 'gun mantlet', turretSide: 'turret side', turretRear: 'turret rear', roof: 'roof',
}
const sec = (n: number) => `${Math.round(n * 10) / 10} s`
const m = (n: number) => `${Math.round(n)} m`

/** How to fight `foe` in `me`, both facing each other at `range` metres. */
export function duel(me: Vehicle, foe: Vehicle, range: number, data: DuelData): DuelPlan {
  let mine = bestShot(me, foe, range, data)
  const theirs = bestShot(foe, me, range, data)
  const cupola = CUPOLA.test(foe.id) && mine?.weapon.kind === 'cannon' && mine.shell.caliber >= 0.07 && family(mine.shell) === 'kinetic'
  const [A, S, T] = [known(me, data), data.stats[me.id], data.stats[foe.id]]
  let out = mine?.zones ?? []
  const back = theirs?.zones ?? []
  const unknownFoe = !out.length
  const unknownMe = !back.length
  // No plates in the files means a truck or a launcher, so count it as open.
  const front = unknownFoe ? 2 : odds(out, FRONT)
  const flank = unknownFoe ? 2 : odds(out, FLANK)
  const shut = !unknownFoe && level(out, ZONES) === 0
  const hurt = unknownMe ? 2 : level(back, FRONT)

  const power = (s?: TankStats) => (s?.powerHp && s.massT ? s.powerHp / s.massT : undefined)
  const quick = (S?.speed ?? 0) >= 45 || (power(S) ?? 0) >= 18
  const faster = (power(S) ?? 0) > (power(T) ?? Infinity) * 1.15
  const paper = !unknownMe && thickest(A) <= 20
  const gun = mine ? me.guns[mine.gun]! : me.guns[0]
  const dip = gun ? -gun.pitch[0] : 0
  const burst = mine?.weapon.kind === 'autocannon'
  const missile = mine?.shell.kind === 'ATGM'

  // Reload times belong to the main gun. Mine with a new crew, theirs with an aced one, so the window is never too long.
  const timed = (v: Vehicle, shot: Shot | null, s?: TankStats) => (shot && s?.reload && v.guns[shot.gun]!.role === 'main' && shot.weapon.kind === 'cannon' ? s.reload : undefined)
  /** A sloped front that has a chance, with sides that have none. */
  const sloped = hurt === 1 && !boxy(me) && !paper && !!A.hullFront && level(back, ['hullSide']) === 2
  const [reloadMine, reloadTheirs] = [timed(me, mine, S)?.[0], timed(foe, theirs, T)?.[1]]

  const penNow = theirs?.reaches ? (penAt(theirs.shell, range) ?? 0) : 0
  const turn = theirs && hurt > 0 && boxy(me) ? hullAngle(A, theirs.shell, penNow) : null
  const angle = turn?.deg ?? null
  const against = (z: Zone) => SCORE[back.find((r) => r.zone === z)?.result ?? 'through']
  const head = Math.max(against('turretFront'), A.mantlet ? against('mantlet') : 0)
  const hullDown = !!A.turretFront && dip >= 7 && head < Math.max(against('hullFront'), A.hullLower ? against('hullLower') : 0)
  /** Nearest range at which a front zone goes from shut to open, if closing in does that. */
  const nearer = (() => {
    if (!mine || front === 2) return null
    for (const r of [1000, 800, 600, 500, 400, 300, 200, 100]) if (r < range && odds(bestShot(me, foe, r, data)?.zones ?? [], FRONT) > front) return r
    return null
  })()
  /** Range past which their round no longer goes through my front for certain. */
  const further = (() => {
    if (!theirs || hurt < 2) return null
    for (const r of [400, 600, 800, 1000, 1200, 1500]) if (r > range && r <= range + 600 && level(bestShot(foe, me, r, data)?.zones ?? [], FRONT) < 2) return r
    return null
  })()
  // On composite tanks the lower plate is a known soft spot. If the files do not list mine, only a much weaker round is safe.
  const lowerGap = A.hullFront?.ke !== undefined && !A.hullLower && penNow > 0.7 * (back.find((r) => r.zone === 'hullFront')?.need ?? 0)
  const safeClose = hurt === 0 && !lowerGap && level(bestShot(foe, me, 100, data)?.zones ?? [], FRONT) === 0

  // Going round is work: only worth it when the front takes real aim, and with a gun that can fire again soon.
  const thick = !unknownFoe && !pick(out, FRONT).some((r) => r.result === 'through' && r.pen >= r.need * 2)
  const nimble = (reloadMine ?? 0) <= 12
  const antiAir = mine?.shell.rawType === 'sam_tank'

  let approach: DuelPlan['approach']
  if (!mine || (!front && !flank) || (antiAir && front < 2)) approach = 'avoid'
  else if (front === 0) approach = !flank ? 'avoid' : safeClose && !unknownMe ? 'close-in' : quick || faster ? 'flank' : 'avoid'
  else if (paper) approach = flank && quick && nimble && front < 2 ? 'flank' : 'peek-and-reverse'
  else if (missile) approach = 'peek-and-reverse'
  else if (safeClose && !unknownMe) approach = 'close-in'
  else if (angle !== null) approach = range <= 300 && A.turretFront && head < 2 ? 'side-scrape' : 'angle'
  else if (hullDown) approach = 'hull-down'
  else if (front < 2 && hurt === 2 && flank === 2 && (quick || faster) && thick && nimble && range <= 1000) approach = 'flank'
  else approach = 'peek-and-reverse'

  const trusted = out.filter((r) => r.result !== 'maybe' || r.pen >= r.need * 0.75)
  let target = approach === 'avoid' ? null : approach === 'flank' ? (weakest(trusted, ['hullSide', 'turretSide']) ?? weakest(trusted, FLANK)) : (weakest(trusted, FRONT) ?? weakest(trusted, FLANK))
  const aim = target?.zone ?? null
  // The plate is chosen, so load what does most behind it.
  if (mine && aim) {
    const load = loadFor(mine, me, foe, aim, range, data)
    if (load !== mine) { mine = load; out = load.zones; target = out.find((r) => r.zone === aim) ?? target }
  }

  return {
    range,
    mine: { shell: mine?.shell.id ?? '', gun: mine?.gun ?? 0, zones: out },
    theirs: { shell: theirs?.shell.id ?? '', gun: theirs?.gun ?? 0, zones: back },
    angle: approach === 'angle' || approach === 'side-scrape' ? angle : null,
    approach,
    aim,
    reload: { ...(reloadMine !== undefined && { mine: reloadMine }), ...(reloadTheirs !== undefined && { theirs: reloadTheirs }) },
    ...words(),
  }

  function words(): Pick<DuelPlan, 'headline' | 'steps' | 'caveats'> {
    const ammo = mine ? mine.shell.name.replace(/\.$/, '') : ''
    const zone = target ? NAME[target.zone] : ''
    const sure = target?.result === 'through'
    const guard = back.length ? weakest(back, FRONT) : null
    const steps: string[] = []

    const load = `Load ${ammo}.`
    const shoot = !target
      ? `${load} Fire at the middle of the hull.`
      : sure
        ? `${load} Aim at the ${zone}: ${target.pen} mm of penetration against ${target.need} mm at most.`
        : `${load} Aim at the ${zone} and hit it as square as you can. It stops up to ${target.need} mm and you have ${target.pen} mm, so expect some bounces.`
    const window = reloadTheirs === undefined
      ? theirs?.weapon.kind === 'autocannon'
        ? 'Its gun fires in bursts with no reload to wait for. Keep each look short.'
        : null
      : reloadMine !== undefined && reloadMine >= 15 && reloadMine > reloadTheirs
        ? `You need ${sec(reloadMine)} to reload and it needs ${sec(reloadTheirs)}. Take one shot, then stay hidden until you’re loaded.`
      : reloadTheirs < 3
        ? `It reloads in as little as ${sec(reloadTheirs)}, so there’s no real gap to move in. Break line of sight instead.`
        : reloadMine !== undefined && reloadMine <= reloadTheirs * 0.8
          ? `You reload in ${sec(reloadMine)}, it needs at least ${sec(reloadTheirs)}. Bait its shot, then fire and move before the next.`
          : `Once it fires you have about ${sec(reloadTheirs)}. Come out then, shoot, and be back in cover before it reloads.`
    const pull = S?.reverse !== undefined && S.reverse < 10 ? `You reverse at only ${Math.round(S.reverse)} km/h, so stop close to cover.` : null

    switch (approach) {
      case 'avoid': {
        steps.push(antiAir ? `Your missiles are for aircraft. ${ammo} has ${out[0]?.pen ?? 0} mm of penetration, too little for a tank.` : !mine ? 'You carry nothing that can hurt it. Stay out of its sight.' : shut ? `Don’t shoot. Your best round, ${ammo}, has ${out[0]?.pen ?? 0} mm of penetration here and no side of it’s that thin.` : `Don’t duel it from the front. Your best round, ${ammo}, doesn’t get through there often enough.`)
        if (nearer) steps.push(`If you have to fight, get within ${m(nearer)}. Below that the front starts to open.`)
        else if (flank) {
          const w = weakest(trusted, FLANK)!
          steps.push(`Only shoot if it shows you its ${NAME[w.zone]}: ${w.pen} mm of penetration against ${w.need} mm.`)
        }
        if (cupola) steps.push('If it only shows its front, the commander’s cupola on top of the turret is the soft spot. Get close first.')
        steps.push(S?.smoke ? 'Drop smoke and break line of sight.' : 'Put a building or a ridge between you and it.')
        steps.push('Mark it on the map for your team and go and cap or find a softer target.')
        break
      }
      case 'flank': {
        steps.push(hurt === 2 ? 'Don’t meet it head on. Its round goes through your front.' : 'Leave its front alone and go round.')
        steps.push(`Break line of sight and drive wide${S?.speed ? `, you do ${Math.round(S.speed)} km/h` : ''}. Come back in from the side.`)
        steps.push(shoot)
        if (cupola) steps.push('Can’t get round? Close in and hit the commander’s cupola on top of the turret.')
        else if (T?.turretTraverse !== undefined && T.turretTraverse < 15) steps.push(`Its turret turns ${Math.round(T.turretTraverse)} degrees a second, so keep moving round it.`)
        else if (reloadTheirs !== undefined && reloadTheirs >= 3) steps.push(`If it fires and misses, you have about ${sec(reloadTheirs)} to cross open ground.`)
        steps.push('Leave the way you came once it turns towards you.')
        break
      }
      case 'close-in': {
        steps.push(`Point your front at it and keep it there. ${theirs?.shell.name ?? 'Its round'} doesn’t get through your front, even at 100 m.`)
        if (level(back, ['hullSide']) > 0) steps.push('Don’t angle. It can’t get through your front, but it can get through your side.')
        if (front === 0) steps.push(`Drive up and round it. Its front holds against you, its ${zone} doesn’t.`)
        else if (nearer) steps.push(`Close to ${m(nearer)}, where your round does more.`)
        else steps.push('Push at your own pace and stop to shoot.')
        steps.push(shoot)
        break
      }
      case 'angle':
      case 'side-scrape': {
        if (approach === 'angle') steps.push(`Turn your hull ${angle} degrees off its line. Front and side then both hold against ${theirs!.shell.name}.`, turn!.limit >= 60 ? 'Don’t turn much further, or you hand it a flat side.' : `Don’t turn past ${turn!.limit} degrees, or your side opens up.`)
        else steps.push('Back up behind a corner so only your side and turret come out first.', `Reverse out with the hull about ${angle} degrees off its line. ${theirs!.shell.name} skids off or stops at that angle.`)
        steps.push(shoot)
        if (head === 2 && A.turretFront) steps.push('Your turret front doesn’t hold, so don’t sit still between shots.')
        if (window) steps.push(window)
        break
      }
      case 'hull-down': {
        steps.push(`Find a ridge and show only the turret. Your gun dips ${Math.round(dip)} degrees.`)
        steps.push(head === 0 ? 'Your turret front holds against its round. Your hull doesn’t.' : 'Your turret front may hold against its round. Your hull is the easier target.')
        steps.push(shoot)
        if (window) steps.push(window)
        break
      }
      default: {
        const far = range >= 800
        steps.push(missile ? `Fire from ${m(range)} or more, with cover right next to you.` : unknownMe ? 'Stay in cover until its gun looks away.' : guard?.result === 'through' ? `Stay in cover until its gun looks away. Its round goes through your ${NAME[guard.zone]}.` : 'Work from the edge of cover. Your front may stop its round, so don’t count on it.')
        steps.push(shoot)
        const sure = target?.result === 'maybe' ? weakest(trusted, ['hullSide', 'turretSide']) : null
        if (sure?.result === 'through') steps.push(`If it turns, the ${NAME[sure.zone]} is the sure shot: ${sure.need} mm at most.`)
        if (missile) steps.push('Stay still until the missile lands, then back off.')
        else if (burst) steps.push('Fire a burst, then move before it finds you.')
        else if (window) steps.push(window)
        if (further) steps.push(`Past ${m(further)} its round no longer goes through your front every time.${far ? '' : ' Keep that distance if you can.'}`)
        else if (nearer) steps.push(`Within ${m(nearer)} your round gets through more often.`)
        if (sloped) steps.push('Don’t angle. Your front is stronger straight on, and turning only shows it your side.')
        else if (pull) steps.push(pull)
        else steps.push(S?.reverse && S.reverse >= 20 ? `Reverse at up to ${Math.round(S.reverse)} km/h and come out somewhere else.` : 'Come out somewhere else for the next shot.')
      }
    }

    const headline = {
      avoid: shut || !mine ? 'You can’t get through, so stay away' : 'Don’t take this fight head on',
      flank: front === 0 ? 'Go round, the front is too thick' : 'Get to its side before it sees you',
      'close-in': front === 0 ? 'Push up and take its side' : 'It can’t stop you, so push',
      angle: `Angle ${angle} degrees and trade shots`,
      'side-scrape': 'Side-scrape round a corner',
      'hull-down': 'Show only your turret',
      'peek-and-reverse': missile ? 'Fire from far off, then hide' : hurt === 2 && front === 2 ? 'Whoever shoots first wins' : 'Peek, shoot, back into cover',
    }[approach]

    const caveats: string[] = []
    if (unknownFoe) caveats.push('The files list no armour for this enemy, so it’s treated as open.')
    if (unknownMe) caveats.push('The files list no armour for your vehicle, so it’s treated as open.')
    const plate = target && known(foe, data)[target.zone]
    if (target?.result === 'maybe' && plate?.ke !== undefined) caveats.push('The composite figure is added up from its layers, so it’s a range.')
    else if (target?.result === 'maybe' && plate && plate.lean[1] - plate.lean[0] > 10) caveats.push('Plate slope isn’t in the data, so the armour figure is a range from upright to steep.')
    if (mine && !mine.reaches) caveats.push(`${ammo} has no penetration figure at ${m(range)}.`)
    if ([data.armour[me.id], data.armour[foe.id]].some((a) => a && Object.values(a).some((p) => p.era))) caveats.push('Each block of reactive armour works once. A second hit in the same place meets bare plate.')
    if (mine && family(mine.shell) === 'hesh') caveats.push('Side skirts and gaps in the armour stop this round. The data doesn’t show where they are.')
    if (theirs?.shell.kind === 'ATGM') caveats.push('Its missile may dive on the roof. That isn’t counted here.')
    if (cupola && front < 2 && approach !== 'avoid' && !steps.some((s) => s.includes('cupola'))) steps.splice(Math.min(steps.findIndex((s) => s.startsWith('Load ')) + 1 || steps.length, 4), 0, 'If it keeps bouncing, go for the commander’s cupola on top of the turret.')
    return { headline, steps: steps.slice(0, 5), caveats }
  }
}
