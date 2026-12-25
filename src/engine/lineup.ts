import { bestShot, type DuelData, type Zone } from '../duel/engine'
import type { Vehicle } from '../types'
import type { Aircraft } from '../types2'

export const SLOTS = 5
/** A vehicle this far under the lineup's rating is out of its depth in most matches. */
const DEEP = 1
export type Member = { tank: Vehicle; plane?: undefined } | { plane: Aircraft; tank?: undefined }
export const rated = (m: Member) => (m.tank ?? m.plane!).br.rb
export const named = (m: Member) => (m.tank ?? m.plane!).name

/** Realistic battles take the highest vehicle in the lineup, aircraft and helicopters included. */
export const effective = (all: Member[]) => (all.length ? Math.max(...all.map(rated)) : null)

export type RoleKey = 'front' | 'fast' | 'spaa' | 'cas'
interface Role { key: RoleKey; name: string; why: string; fits: (m: Member) => boolean }
const cls = (m: Member, ...c: string[]) => !!m.tank && c.includes(m.tank.cls)
export const ROLES: Role[] = [
  { key: 'front', name: 'Tank for the front line', why: 'Nothing here can hold a cap', fits: (m) => cls(m, 'medium', 'heavy') },
  { key: 'fast', name: 'Fast vehicle or scout', why: 'Nobody to take the first cap or mark targets', fits: (m) => cls(m, 'light') || (m.tank?.type === 'mbt') },
  { key: 'spaa', name: 'Anti-air (SPAA)', why: 'You can’t answer aircraft', fits: (m) => cls(m, 'spaa') },
  { key: 'cas', name: 'Aircraft or helicopter (CAS)', why: 'Your spawn points have no aircraft to go to', fits: (m) => !!m.plane },
]
/** Filled, filled only by something too low to matter, or missing. */
export function roles(all: Member[]) {
  const top = effective(all) ?? 0
  return ROLES.map((r) => {
    const who = all.filter(r.fits).sort((a, b) => rated(b) - rated(a))[0]
    return { ...r, who, state: !who ? 'missing' as const : top - rated(who) >= DEEP - 0.01 ? 'low' as const : 'ok' as const }
  })
}
export const outOfDepth = (all: Member[]) => all.filter((m) => (effective(all) ?? 0) - rated(m) >= DEEP - 0.01)

/** What the same nation has for a missing role without raising the rating, highest first. */
export function candidates(key: RoleKey, nation: string, top: number, all: Member[], tanks: Vehicle[], planes: Aircraft[]): Member[] {
  const role = ROLES.find((r) => r.key === key)!
  const pool: Member[] = key === 'cas' ? planes.filter((p) => p.cls === 'attacker' || p.cls === 'helicopter' || p.style === 'strike').map((plane) => ({ plane })) : tanks.filter((t) => !t.rare).map((tank) => ({ tank }))
  const has = new Set(all.map((m) => (m.tank ?? m.plane!).id))
  return pool.filter((m) => (m.tank ?? m.plane!).nation === nation && !has.has((m.tank ?? m.plane!).id) && role.fits(m) && rated(m) <= top + 0.01)
    .sort((a, b) => rated(b) - rated(a)).slice(0, 3)
}

const FRONT: Zone[] = ['hullFront', 'hullLower', 'turretFront', 'mantlet']
const SIDE: Zone[] = ['hullSide', 'turretSide']
export type Reach = 'front' | 'maybe' | 'side' | 'none'
/** Where the best round of one tank gets through another. */
export function reach(from: Vehicle, to: Vehicle, data: DuelData, range = 500): Reach {
  const zones = bestShot(from, to, range, data)?.zones ?? []
  const has = (z: Zone[], r: string) => zones.some((x) => z.includes(x.zone) && x.result === r)
  return has(FRONT, 'through') ? 'front' : has(FRONT, 'maybe') ? 'maybe' : has(SIDE, 'through') || has(SIDE, 'maybe') ? 'side' : 'none'
}
const WORTH: Record<Reach, number> = { front: 3, maybe: 2, side: 1, none: 0 }

export interface Threat { foe: Vehicle; theirs: Reach; ours: Reach; with: Vehicle }
/** Every tank rated above the lineup in a full uptier, the hardest to deal with first. */
export function threats(all: Member[], tanks: Vehicle[], data: DuelData): Threat[] {
  const mine = all.flatMap((m) => (m.tank && m.tank.cls !== 'spaa' ? [m.tank] : []))
  const top = effective(all)
  if (!mine.length || top === null) return []
  const lead = [...mine].sort((a, b) => b.br.rb - a.br.rb)[0]!
  return tanks.filter((t) => t.br.rb > top + 0.01 && t.br.rb <= top + 1.01 && t.cls !== 'spaa' && !t.rare).map((foe) => {
    const shots = mine.map((v) => ({ v, r: reach(v, foe, data) })).sort((a, b) => WORTH[b.r] - WORTH[a.r])
    return { foe, theirs: reach(foe, lead, data), ours: shots[0]!.r, with: shots[0]!.v }
  }).sort((a, b) => (WORTH[b.theirs] - WORTH[b.ours]) - (WORTH[a.theirs] - WORTH[a.ours]) || b.foe.br.rb - a.foe.br.rb || a.foe.name.localeCompare(b.foe.name))
}
