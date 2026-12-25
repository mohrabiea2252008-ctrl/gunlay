/** Vehicles in one match lie within this many rating steps of the lowest one. */
export const SPREAD = 1
export type Tier = 'up' | 'same' | 'down'
export const TIERS: Record<Tier, string> = { up: 'Uptier', same: 'Same rating', down: 'Downtier' }

/** What a vehicle can meet. In a full uptier it is the lowest in the match, in a full downtier the highest. */
export function meets<T extends { br: number }>(br: number, all: T[], tier: Tier): T[] {
  const top = 0.01
  const list = all.filter((e) => tier === 'same' ? Math.abs(e.br - br) < top : tier === 'up' ? e.br > br + top && e.br <= br + SPREAD + top : e.br < br - top && e.br >= br - SPREAD - top)
  return list.sort((a, b) => b.br - a.br)
}
