/**
 * A simulated fight between two vehicles. Nothing in it is scripted: both sides see, decide, drive, aim, fire and reload
 * by the same rules, from the numbers in the game files. The same input and seed always give the same fight.
 *
 * World: metres, x to the right, y up the page, headings in degrees clockwise from up. Player side starts low, enemy side high.
 */
import type { Vehicle, Weapon } from '../types'
import type { Armour, TankStats } from '../types2'

export type ScenarioId = 'open' | 'corner' | 'ridge' | 'pushed' | 'flank' | 'long' | 'crossroads'
export type Side = 'me' | 'foe'
export type XY = [number, number]

export interface Cover {
  kind: 'building' | 'rock' | 'ridge' | 'trees'
  /** Outline, metres */
  at: XY[]
  /** Blocks movement, sight and shells. A ridge blocks only the hull behind it, trees only sight. */
  blocks: { move: boolean; sight: boolean; shell: boolean; hullOnly?: boolean }
}
export interface Scenario {
  id: ScenarioId
  /** Two or three plain words */
  title: string
  /** One sentence: what the situation is */
  line: string
  size: XY
  cover: Cover[]
  /** Drawn only: middle lines of the roads and how wide they are, metres */
  roads?: { wide: number; line: XY[] }[]
  start: Record<Side, { at: XY; heading: number }>
  /** Which side attacks, or both */
  attacker: Side | 'both'
}

export interface TankState {
  at: XY
  hull: number
  /** Absolute heading of the gun */
  gun: number
  /** m/s along the hull, negative is reversing */
  v: number
  /** 0 just fired, 1 loaded */
  load: number
  /** The other side can see it now */
  seen: boolean
  /** Only the turret shows from where the enemy stands */
  hullDown: boolean
  crew: number
  crewMax: number
  gunOut: boolean
  tracksOut: boolean
  burning: boolean
  dead: boolean
  /** What it is trying to do, in two to four plain words, for example "Angling the hull" */
  doing: string
}
export interface ShellState { by: Side; at: XY; heading: number }
export interface SimEvent {
  /** Seconds */
  t: number
  by: Side
  kind: 'spot' | 'fire' | 'through' | 'stopped' | 'bounce' | 'miss' | 'cover' | 'crew' | 'gun' | 'tracks' | 'fire-start' | 'out' | 'decide'
  zone?: keyof Armour
  pen?: number
  need?: number
  at?: XY
  /** One short sentence, vehicle names included, for the log */
  text: string
}
export interface SimRun {
  /** Seconds between frames, 0.1 */
  dt: number
  frames: { me: TankState; foe: TankState; shells: ShellState[] }[]
  events: SimEvent[]
  winner: Side | null
  seconds: number
  /** One sentence: what decided it */
  why: string
  how: How | null
}
/** What finished it, by where the last round went in. A tank that burned out counts as fire. */
export type How = 'side' | 'turret' | 'front' | 'rear' | 'fire'
/** One fight somebody won: the seed plays it again, move for move. */
export interface Win { seed: number; side: Side; how: How }
export interface Survey { odds: Odds; wins: Win[] }
export interface SimInput {
  me: Vehicle
  foe: Vehicle
  scenario: ScenarioId
  seed: number
  data: { weapons: Record<string, Weapon>; stats: Record<string, TankStats>; armour: Record<string, Armour> }
}
/** src/sim/engine.ts: simulate(input): SimRun, and odds(input without seed, runs): how often each side wins. src/sim/scenarios.ts: SCENARIOS. */
export interface Odds { runs: number; me: number; foe: number; none: number; medianSeconds: number }
