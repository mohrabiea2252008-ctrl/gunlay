/** Shared contract between the data scripts, the engine and the interface. Metres, kilograms, seconds, degrees. */

export type ShellKind =
  | 'APFSDS' | 'APDS' | 'APCR' | 'AP' | 'APHE' | 'HEAT' | 'HEATFS' | 'HESH' | 'HE'
  | 'SHRAPNEL' | 'SMOKE' | 'ATGM' | 'ROCKET' | 'BELT' | 'OTHER'

export interface Shell {
  id: string
  name: string
  kind: ShellKind
  /** Raw bulletType from the game files. */
  rawType: string
  /** Bore or body diameter, m. */
  caliber: number
  /** Diameter the drag acts on, m. Differs from caliber for sub-calibre rounds. */
  dragCaliber: number
  mass: number
  /** Muzzle (or launch) velocity, m/s. */
  v0: number
  cx: number
  /** The game deletes the round past this distance, m. */
  maxDistance: number | null
  explosiveMass?: number
  /** The same filler as kilograms of TNT, by the game's own strength table. */
  tnt?: number
  /** [distance m, penetration mm] at 0 degrees, only when the game files state or determine it. */
  pen?: [number, number][]
  /** Powered rounds. Guided rounds fly to the crosshair, so they need no holdover. */
  rocket?: { thrust: number; burnTime: number; endSpeed?: number; massEnd?: number }
  guided?: boolean
}

export interface Weapon {
  id: string
  name: string
  kind: 'cannon' | 'autocannon' | 'machinegun' | 'mortar' | 'rocket' | 'atgm' | 'other'
  shells: Shell[]
  /** Dispersion half-angle, degrees, from maxDeltaAngle. */
  dispersion?: number
}

export interface VehicleGun {
  weapon: string
  /** Shell ids this vehicle can really load. Subset of the weapon's shells. */
  shells: string[]
  role: 'main' | 'secondary' | 'coaxial' | 'machinegun' | 'special'
  /** [min, max] elevation, degrees. */
  pitch: [number, number]
}

export interface Vehicle {
  id: string
  name: string
  /** usa, germany, ussr, britain, japan, china, italy, france, sweden, israel */
  nation: string
  rank: number
  br: { ab: number; rb: number; sb: number }
  cls: 'light' | 'medium' | 'heavy' | 'td' | 'spaa' | 'other'
  /** What players call it, where the game's own class says less. */
  type?: 'mbt' | 'ifv' | 'atgm'
  premium?: boolean
  /** Event, tournament or unshopped vehicle that most players cannot get. */
  rare?: boolean
  guns: VehicleGun[]
}

export interface BattleMap {
  id: string
  name: string
  /** Served path, e.g. /maps/avg_poland.webp. North (+z) is up, +x is right. */
  image: string
  thumb: string
  px: number
  /** World coordinates [x, z] of the image's south-west and north-east corners, m. */
  sw: [number, number]
  ne: [number, number]
  grid: { zero: [number, number]; step: [number, number]; size: [number, number] }
  /** Smaller play areas in world coordinates, if the level defines them. */
  areas?: { name: string; sw: [number, number]; ne: [number, number] }[]
  height?: HeightField
}

export interface HeightField {
  /** Packed heights, row 0 = south, col 0 = west. The format is described in scripts/height/codec.py. */
  file: string
  w: number
  h: number
  min: number
  max: number
  sw: [number, number]
  ne: [number, number]
}
