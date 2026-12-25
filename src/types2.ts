/** Shared contracts for the companion sections. Agents: propose changes in your report, do not edit. */

export type Nation = 'usa' | 'germany' | 'ussr' | 'britain' | 'japan' | 'china' | 'italy' | 'france' | 'sweden' | 'israel'
export interface Br { ab: number; rb: number; sb: number }

/** public/data/art.json: { tanks: Record<id, Art>, air: Record<id, Art>, ships: Record<id, Art>, shells: Record<kind, file> } */
export interface Art {
  /** Served path, for example /art/tanks/germ_pzkpfw_vi_ausf_h1_tiger.webp (512 x 256, transparent). */
  file: string
  /** Bounds of the drawing itself without its ground shadow, as fractions of the image: left, top, right, bottom. */
  box: [number, number, number, number]
  /** Tanks only: tip of the main gun barrel as fractions of the image, and its direction in degrees (0 = right, positive = up). Null when not sure. */
  muzzle?: { x: number; y: number; angle: number } | null
}

/** public/data/tank-stats.json: Record<vehicle id, TankStats>. Leave a field out when the files do not state it. */
export interface TankStats {
  crew?: number
  massT?: number
  powerHp?: number
  /** km/h, realistic battles */
  speed?: number
  reverse?: number
  /** Seconds, stock crew and aced crew */
  reload?: [number, number]
  /** Rounds in an autoloader or clip, and rounds carried */
  ammo?: number
  /** Degrees per second, realistic, fully upgraded */
  turretTraverse?: number
  gunVertical?: number
  /** Hull and turret plates, mm: front, side, rear. Raw thickness, not effective. */
  hull?: [number, number, number]
  turret?: [number, number, number]
  thermal?: boolean
  stabilizer?: 'none' | 'vertical' | 'both'
  smoke?: boolean
  /** How this vehicle wants to be played, derived by stated rules from the numbers above. */
  role: 'brawler' | 'sniper' | 'flanker' | 'support' | 'anti-air' | 'missile'
  /** Best shell ids per gun index, with a reason written from the numbers. */
  best: { gun: number; shell: string; use: 'main' | 'soft' | 'bunker' | 'aircraft'; why: string }[]
  /** Two to four short facts that matter in play, each true from the data. */
  strengths: string[]
  weaknesses: string[]
}

/** public/data/aircraft.json: Aircraft[] */
export interface Aircraft {
  id: string; name: string; nation: Nation; br: Br; premium?: boolean
  cls: 'fighter' | 'attacker' | 'bomber' | 'helicopter'
  jet: boolean
  /** km/h and the altitude it is reached at, m */
  speed?: [number, number]
  climb?: number // m/s
  turn?: number // seconds for a full turn
  roll?: number // degrees per second
  ceiling?: number
  wingLoading?: number
  thrustToWeight?: number
  crew?: number
  massT?: number
  /** Structural speed limits, km/h: airframe, and flaps where stated */
  rip?: number
  gLimit?: [number, number]
  guns: { name: string; count: number; rounds: number }[]
  /** Air-to-air missiles it can carry */
  aam: { name: string; guidance: 'ir' | 'ir-all' | 'sarh' | 'arh' | 'other'; rangeKm?: number; g?: number }[]
  flares?: number
  radar?: boolean
  /** How it wants to fight, derived by stated rules. */
  style: 'turn' | 'energy' | 'boom-and-zoom' | 'missile' | 'strike' | 'bomb' | 'hover'
  strengths: string[]
  weaknesses: string[]
}

/** public/data/ships.json: Ship[] */
export interface Ship {
  id: string; name: string; nation: Nation; br: Br; premium?: boolean
  cls: 'boat' | 'frigate' | 'destroyer' | 'cruiser' | 'battleship' | 'submarine' | 'other'
  crew?: number; massT?: number
  speed?: number // km/h
  belt?: number // mm
  deck?: number
  guns: { name: string; count: number; calibre: number; reload?: number; role: 'main' | 'secondary' | 'aa' }[]
  torpedoes?: number
  strengths: string[]
  weaknesses: string[]
}

/** public/data/air-maps.json, naval-maps.json and wide-maps.json (the full level around each tank map, with the same id as in maps.json) */
export interface WideMap {
  id: string; name: string; image: string; thumb: string; px: number
  /** World metres [x, z] of the south-west and north-east corners of the image */
  sw: [number, number]; ne: [number, number]
  airfields?: { side: 1 | 2; at: [number, number]; heading?: number }[]
  bases?: { side: 1 | 2; at: [number, number] }[]
  zones?: { at: [number, number]; r: number; name?: string }[]
  spawns?: { side: 1 | 2; at: [number, number] }[]
}

/** public/data/layouts.json: Record<map id, MapVersion[]>. One entry for most maps, big and small apart where the game has both. */
export interface MapVersion {
  key: string | null
  sw: [number, number]; ne: [number, number]
  zones: { name: string; at: [number, number]; r: number }[]
  spawns: { side: 1 | 2; at: [number, number] }[]
  /** "Big", "Big Poland", and the game's own name if it has one */
  label?: string; name?: string; game?: string; thumb?: string
  /** The same ground with other caps: two (each side starts with one) or a single one */
  matches?: Match[]
}

export interface Match {
  sw: [number, number]; ne: [number, number]
  zones: { at: [number, number]; r: number; side?: 1 | 2; name?: string }[]
  spawns: { side: 1 | 2; at: [number, number] }[]
}

/** public/data/spots/*.json, merged into public/data/spots.json: Spot[] */
export interface Spot {
  map: string // id in maps.json
  /** World metres [x, z] */
  at: [number, number]
  /** Radius in metres that the source supports. A grid square is half its width. */
  precision: number
  kind: 'overwatch' | 'hull-down' | 'ambush' | 'flank' | 'spawn-watch' | 'brawl'
  title: string
  note: string
  /** What it looks onto, if known */
  looks?: [number, number]
  side?: 1 | 2
  origin: 'player' | 'terrain'
  /** Players say few people know it */
  gem?: boolean
  /** Which version of the map, for maps that have more than one: a key in layouts.json */
  layout?: string
  /** How the other side gets round it, in the words of players, and points along that way */
  flank?: string
  /** How to beat a tank that sits there, in the words of players */
  beat?: string
  via?: [number, number][]
  /** Drawn by hand on the map: the way in, where to stop for five seconds, what to shoot at and where to go next */
  drawn?: true
  way?: [number, number][]
  peek?: { at: [number, number]; sights: [number, number][] }
  sights?: [number, number][]
  then?: [number, number]
  /** Required for origin "player": the page that says it */
  source?: { url: string; site: string; date?: string }
}

/** src/content/*.json: Guide[] */
export interface Guide {
  id: string
  branch: 'start' | 'tanks' | 'air' | 'ships'
  title: string
  summary: string
  minutes: number
  sections: { title: string; body: string[]; steps?: string[]; avoid?: string; scene?: string }[]
  sources: { url: string; title: string }[]
}

/** public/data/armour.json: Record<vehicle id, Armour>. One entry per aiming zone, from the vehicle's damage parts. */
export interface Plate {
  /** Raw thickness, mm. Slope is in the 3D model, which we do not have, unless the file states it. */
  mm: number
  /** Protection the file states for composite, against kinetic and shaped-charge rounds, mm */
  ke?: number
  ce?: number
  /** Explosive reactive armour on this zone, extra mm */
  era?: { ke: number; ce: number }
}
export interface Armour {
  hullFront?: Plate; hullLower?: Plate; hullSide?: Plate; hullRear?: Plate
  turretFront?: Plate; mantlet?: Plate; turretSide?: Plate; turretRear?: Plate; roof?: Plate
}

/** src/duel/engine.ts: duel(me, foe, rangeM) returns this. Every line comes from numbers, never from a guess. */
export interface DuelPlan {
  range: number
  mine: { shell: string; gun: number; zones: { zone: keyof Armour; result: 'through' | 'maybe' | 'no'; pen: number; need: number }[] }
  theirs: { shell: string; gun: number; zones: { zone: keyof Armour; result: 'through' | 'maybe' | 'no'; pen: number; need: number }[] }
  /** Hull angle in degrees that protects best without opening the side, or null when angling does not help */
  angle: number | null
  approach: 'angle' | 'hull-down' | 'side-scrape' | 'flank' | 'peek-and-reverse' | 'close-in' | 'avoid'
  aim: keyof Armour | null
  reload: { mine?: number; theirs?: number }
  headline: string
  steps: string[]
  caveats: string[]
}

/** public/data/missiles.json: Record<missile name as used in Aircraft.aam, Missile>. Only what the game files state. */
export interface Missile {
  name: string
  guidance: Aircraft['aam'][number]['guidance']
  /** Mach or m/s as stated by the game, in m/s */
  speed?: number
  rangeKm?: number
  g?: number
  /** Motor burn, s */
  burn?: number
  /** Active seeker switches on at this distance, km */
  activeKm?: number
  datalink?: boolean
  /** One plain sentence on what it is good at, from the numbers */
  use: string
}

/** src/bvr/engine.ts: bvr(aircraft, missiles, peers) returns this, or null when the aircraft carries no radar missile. */
export interface BvrPlan {
  /** Missiles this aircraft carries for long range, best first, with a reason written from the numbers */
  ranked: { name: string; why: string }[]
  /** How it compares with what it meets at the same rating, in an uptier and in a downtier */
  standing: { tier: 'same' | 'up' | 'down'; verdict: 'ahead' | 'even' | 'behind'; why: string }[]
  height: 'high' | 'low' | 'either'
  headline: string
  steps: string[]
  avoid: string[]
}

/** public/data/air-plans.json: Record<map id in air-maps.json, AirPlan[]> */
export interface AirPlan {
  side: 1 | 2 | 'both'
  role: 'fighter' | 'missile' | 'strike'
  /** Suggested route in world metres [x, z] with height in metres above the ground */
  route: { at: [number, number]; height: number; do: string }[]
  height: 'high' | 'low' | 'either'
  why: string
  /** What changes when you are in an uptier */
  uptier?: string
  origin: 'player' | 'map'
  source?: { url: string; site: string; date?: string }
}

/** public/data/routes.json: Record<key, SpotPlan>, written by scripts/spots/routes.py. Key: `${map}:${x},${z}:${kind}` */
export interface SpotPlan {
  /** From each team that can use the position, shortest way first */
  ways: {
    side: 1 | 2
    /** Metres driven, and how many of them the enemy side can see */
    m: number; open: number
    line: { open: 0 | 1; pts: [number, number][] }[]
    steps: { at: [number, number]; open: boolean; text: string; /** The five-second stop */ peek?: 1 }[]
    /** Speed that gets you over the longest open stretch before an enemy scout sees it. Null when he sees it at once. */
    beat?: { kmh: number | null }
    /** Stop here for five seconds and look before you drive on */
    peek?: { at: [number, number]; sights: [number, number][] }
  }[]
  /** Where enemies drive past in view of the position */
  sights: [number, number][]
  /** The position to move up to afterwards */
  next?: { key: string; at: [number, number]; m: number; way: string; line: [number, number][] }
  covers: string[]
  exits: [number, number][]
  /** Middle of the view, degrees clockwise from north, and how far it reaches every 3 degrees from +30 to -30 */
  dir: number; cone: number[]
  dep: number | null; range: number
  back: { at: [number, number]; m: number; way: string } | null
  counter: [number, number][]
  /** The other side's calm way to ground that sees the position from the side or from behind */
  flank?: { side: 1 | 2; m: number; line: { open: 0 | 1; pts: [number, number][] }[]; hits: 'left' | 'right' | 'back' | 'front'; range: number }
  roles: ('rush' | 'snipe' | 'flank' | 'cap')[]
}
