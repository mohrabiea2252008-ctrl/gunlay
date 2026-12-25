import type { Cover, Scenario, ScenarioId, XY } from './types'

const box = (x0: number, y0: number, x1: number, y1: number): XY[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
const SOLID = { move: true, sight: true, shell: true }
const building = (...b: [number, number, number, number]): Cover => ({ kind: 'building', at: box(...b), blocks: SOLID })
/** Eight-sided, a little irregular. */
const rock = (x: number, y: number, r: number): Cover => ({
  kind: 'rock', blocks: SOLID,
  at: [1, 0.86, 1.05, 0.9, 1, 0.88, 1.06, 0.92].map((k, i): XY => [Math.round((x + r * k * Math.cos((i * Math.PI) / 4)) * 10) / 10, Math.round((y + r * k * Math.sin((i * Math.PI) / 4)) * 10) / 10]),
})
/** A tank can drive on to it. Behind it only the turret shows, on top of it everything does. */
const ridge = (...b: [number, number, number, number]): Cover => ({ kind: 'ridge', at: box(...b), blocks: { move: false, sight: false, shell: false, hullOnly: true } })
const trees = (...b: [number, number, number, number]): Cover => ({ kind: 'trees', at: box(...b), blocks: { move: false, sight: true, shell: false } })

/** Each piece again on the other side, turned half round the middle, so neither side has the better ground. */
const both = (size: XY, cover: Cover[]): Cover[] => [...cover, ...cover.map((c): Cover => ({ ...c, at: c.at.map(([x, y]): XY => [size[0] - x, size[1] - y]) }))]

const OPEN: XY = [280, 520]
const TOWN: XY = [230, 270]
const HILLS: XY = [380, 700]
const PLAIN: XY = [700, 1400]

export const SCENARIOS: Record<ScenarioId, Scenario> = {
  open: {
    id: 'open', title: 'Open field', line: 'You meet 440 metres apart with little to hide behind.', size: OPEN, attacker: 'both',
    // Nothing in the middle: two sides that drive alike would have it between them for the whole fight.
    cover: both(OPEN, [trees(118, 150, 168, 160), rock(85, 165, 11), rock(205, 130, 9), trees(20, 215, 70, 230)]),
    roads: [{ wide: 5, line: [[132, -40], [138, 60], [150, 170], [140, 260], [130, 350], [142, 460], [148, 560]] }],
    start: { me: { at: [140, 40], heading: 0 }, foe: { at: [140, 480], heading: 180 } },
  },
  corner: {
    id: 'corner', title: 'Street corner', line: 'You’re in a town and the enemy is a few houses away.', size: TOWN, attacker: 'both',
    cover: both(TOWN, [building(78, 62, 152, 106), building(0, 88, 44, 140), building(188, 40, 230, 84)]),
    roads: [{ wide: 12, line: [[-20, 34], [115, 30], [172, 34], [172, 240], [115, 240], [58, 236], [58, 34]] }, { wide: 12, line: [[58, 135], [172, 135]] }, { wide: 12, line: [[115, -20], [115, 30]] }, { wide: 12, line: [[115, 240], [115, 290]] }],
    start: { me: { at: [115, 22], heading: 0 }, foe: { at: [115, 248], heading: 180 } },
  },
  ridge: {
    id: 'ridge', title: 'Two ridges', line: 'You each have a ridge to shoot from, with open ground between.', size: HILLS, attacker: 'both',
    cover: both(HILLS, [ridge(60, 196, 320, 210), rock(40, 262, 12), rock(330, 128, 11)]),
    start: { me: { at: [190, 70], heading: 0 }, foe: { at: [190, 630], heading: 180 } },
  },
  pushed: {
    id: 'pushed', title: 'Being pushed', line: 'You hold two houses and the enemy drives at you.', size: [300, 480], attacker: 'foe',
    cover: [building(104, 96, 138, 118), building(178, 82, 212, 104), rock(70, 250, 10), rock(222, 268, 10), trees(120, 330, 180, 344)],
    roads: [{ wide: 8, line: [[158, -20], [158, 130], [146, 240], [150, 440], [150, 500]] }],
    start: { me: { at: [158, 60], heading: 0 }, foe: { at: [150, 440], heading: 180 } },
  },
  flank: {
    id: 'flank', title: 'Way round', line: 'The enemy holds the road and houses on the left let you go round.', size: [420, 480], attacker: 'me',
    cover: [building(118, 130, 158, 176), building(104, 226, 150, 268), building(118, 316, 160, 352), trees(210, 170, 262, 184), rock(330, 210, 11), rock(296, 392, 10)],
    roads: [{ wide: 8, line: [[230, -20], [232, 60], [280, 190], [264, 330], [262, 500]] }, { wide: 6, line: [[180, -20], [178, 110], [182, 260], [176, 380], [262, 440]] }],
    start: { me: { at: [230, 36], heading: 0 }, foe: { at: [262, 336], heading: 180 } },
  },
  long: {
    id: 'long', title: 'Long range', line: 'You see each other from 1200 metres, across a plain.', size: PLAIN, attacker: 'both',
    cover: both(PLAIN, [ridge(250, 150, 450, 164), rock(180, 230, 14), rock(520, 210, 13), trees(300, 420, 370, 436), rock(420, 560, 13)]),
    roads: [{ wide: 6, line: [[230, -30], [232, 300], [270, 560], [430, 840], [468, 1100], [470, 1430]] }],
    start: { me: { at: [350, 90], heading: 0 }, foe: { at: [350, 1310], heading: 180 } },
  },
  crossroads: {
    id: 'crossroads', title: 'Crossroads', line: 'You come up one street and the enemy comes along the other.', size: [260, 260], attacker: 'both',
    cover: [building(24, 24, 110, 110), building(150, 150, 236, 236), building(24, 150, 110, 236), building(150, 24, 236, 110)],
    roads: [{ wide: 18, line: [[130, -30], [130, 290]] }, { wide: 18, line: [[-30, 130], [290, 130]] }],
    start: { me: { at: [130, 14], heading: 0 }, foe: { at: [246, 130], heading: 270 } },
  },
}
