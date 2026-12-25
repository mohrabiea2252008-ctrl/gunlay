import type { Aircraft, Ship, TankStats } from '../types2'

/** Which drawing shows which tip. Same order as the texts in roles.ts. */
export const TANK_TIPS: Record<TankStats['role'], { play: string[]; brawl: string[] }> = {
  brawler: { play: ['near-cover', 'wait-listen', 'shoot-reload-back', 'leave-two'], brawl: ['angle', 'angle', 'shoot-breech', 'wait-their-shot'] },
  sniper: { play: ['ambush', 'hull-down', 'range-first', 'move-after-shots'], brawl: ['keep-front', 'shoot-breech', 'smoke-and-leave'] },
  flanker: { play: ['flank', 'wait-listen', 'side-only', 'move-after-shots'], brawl: ['circle-gun', 'track-then-side', 'leave-two'] },
  support: { play: ['stay-with-team', 'side-only', 'ambush', 'near-cover'], brawl: ['wait-their-shot', 'near-cover', 'leave-two'] },
  'anti-air': { play: ['stay-with-team', 'anti-air', 'lead', 'move-after-shots'], brawl: ['side-only', 'smoke-and-leave'] },
  missile: { play: ['missile-hold', 'hull-down', 'missile-hold', 'range-first'], brawl: ['near-cover', 'shoot-reload-back'] },
}
export const AIR_TIPS: Record<Aircraft['style'], { use: string[]; dogfight: string[] }> = {
  turn: { use: ['climb-side', 'dogfight-turn', 'fly-home'], dogfight: ['dogfight-turn', 'keep-speed', 'boom-zoom', 'lead'] },
  energy: { use: ['climb-side', 'one-pass', 'keep-speed'], dogfight: ['boom-zoom', 'keep-speed', 'climb-side'] },
  'boom-and-zoom': { use: ['climb-side', 'one-pass', 'fly-home'], dogfight: ['keep-speed', 'boom-zoom', 'one-pass'] },
  missile: { use: ['bvr-launch', 'bvr-crank', 'bvr-low'], dogfight: ['keep-speed', 'drop-flares', 'lead'] },
  strike: { use: ['bvr-low', 'cas-dive', 'fly-home'], dogfight: ['dogfight-turn', 'fly-home', 'lead'] },
  bomb: { use: ['climb-side', 'cas-dive', 'fly-home'], dogfight: ['keep-speed', 'lead', 'fly-home'] },
  hover: { use: ['heli-popup', 'heli-missile-hold', 'heli-popup'], dogfight: ['heli-face-jet', 'drop-flares', 'heli-air-missile'] },
}
const SALVO = 'turn-between-salvos', TORP = 'comb-torpedoes', SIDE = 'ship-broadside', RANGE = 'ship-range-first'
export const SHIP_TIPS: Record<Ship['cls'], string[]> = {
  boat: [SALVO, SALVO, TORP], frigate: [SIDE, SIDE, SALVO], destroyer: [SIDE, SALVO, TORP], cruiser: [SIDE, SIDE, TORP],
  battleship: [SALVO, RANGE, SIDE, TORP], submarine: [TORP, TORP], other: [SIDE, RANGE],
}
/** What the drawing on an aircraft page says about this way of fighting. */
export const AIR_WHY: Record<Aircraft['style'], string> = {
  turn: 'You turn tighter than most, so let them pass and pull in behind.',
  energy: 'Dive to turn height into speed, attack, then climb back up.',
  'boom-and-zoom': 'Dive, fire once and climb away. Don’t stay to turn.',
  missile: 'Fly side-on to a radar and it can lose you against the ground.',
  strike: 'Come in low, attack once, leave at an angle.',
  bomb: 'Drop everything in one pass, then go straight home.',
  hover: 'Rise, fire, drop back behind the hill before they answer.',
}

export type Pool = 'ground' | 'air' | 'heli' | 'naval'
const scenes = (all: Record<string, Record<string, string[]>>, take: (k: string) => boolean = () => true) => Object.entries(all).filter(([k]) => take(k)).flatMap(([, v]) => Object.values(v).flat())
/** Every drawing a kind of vehicle may show. */
export const POOLS: Record<Pool, Set<string>> = {
  ground: new Set([...scenes(TANK_TIPS), 'angle', 'keep-front', 'hull-down', 'peek-reverse']),
  air: new Set(scenes(AIR_TIPS, (k) => k !== 'hover')),
  heli: new Set(scenes(AIR_TIPS, (k) => k === 'hover')),
  naval: new Set(Object.values(SHIP_TIPS).flat()),
}
/** Words that only make sense in one kind of vehicle. A tip with one of them never shows anywhere else. */
const OWN: Record<Pool, RegExp> = {
  ground: /\bhull-down\b|\bbreech\b|\btracks?\b/i,
  air: /\bflares?\b|\bthrottle\b|\bdogfight|\bairframe\b|\bheat-seeking\b|\bclose-range missile|\bair-to-air\b/i,
  heli: /\bflares?\b|\bhover|\bair-to-air\b/i,
  naval: /\btorpedo|\bsalvos?\b|\bbroadside\b/i,
}
export function belongs(pool: Pool, tip: { text: string; scene: string }) {
  if (!POOLS[pool].has(tip.scene)) return false
  return (Object.keys(OWN) as Pool[]).every((p) => p === pool || !OWN[p].test(tip.text) || OWN[pool].test(tip.text))
}
