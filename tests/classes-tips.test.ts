import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { className } from '../src/content/classes'
import { lessonFor } from '../src/content/lesson'
import { AIR_STYLES, SHIP_CLASSES, TANK_ROLES } from '../src/content/roles'
import { AIR_TIPS, SHIP_TIPS, TANK_TIPS, type Pool, belongs } from '../src/content/tips'
import type { Vehicle } from '../src/types'
import type { Armour, TankStats } from '../src/types2'

const read = <T>(f: string): T => JSON.parse(readFileSync(`public/data/${f}.json`, 'utf8'))
const vehicles = read<Vehicle[]>('vehicles')
const named = (n: RegExp) => vehicles.filter((v) => n.test(v.id))

describe('classes', () => {
  it('never call a rank VI to VIII main battle tank a medium tank', () => {
    expect(vehicles.filter((v) => v.rank >= 6 && className(v) === 'Medium tank').map((v) => v.name)).toEqual([])
    for (const v of named(/t_80[bu]|abrams|leopard_2|challenger_(1|2|ii|mk)|leclerc|type_(90|10)|c1_ariete$|merkava/)) expect([v.id, className(v)]).toEqual([v.id, 'Main battle tank (MBT)'])
  })
  it('know the other kinds', () => {
    for (const [id, want] of [['ussr_bmp_2', 'Light tank / IFV'], ['us_m901_itv', 'ATGM carrier'], ['germ_pzkpfw_maus', 'Heavy tank'], ['germ_pzkpfw_V_ausf_d_panther'.toLowerCase(), 'Medium tank']]) {
      const v = vehicles.find((x) => x.id === id)
      if (v) expect(className(v)).toBe(want)
    }
  })
})

describe('tips', () => {
  const pair = (texts: string[], s: string[]) => texts.map((text, i) => ({ text, scene: s[i]! }))
  const pools: Record<Pool, { text: string; scene: string }[]> = {
    ground: Object.entries(TANK_ROLES).flatMap(([k, r]) => [...pair(r.play, TANK_TIPS[k as TankStats['role']].play), ...pair(r.brawl, TANK_TIPS[k as TankStats['role']].brawl)]),
    air: Object.entries(AIR_STYLES).filter(([k]) => k !== 'hover').flatMap(([k, r]) => [...pair(r.use, AIR_TIPS[k as 'turn'].use), ...pair(r.dogfight, AIR_TIPS[k as 'turn'].dogfight)]),
    heli: [...pair(AIR_STYLES.hover.use, AIR_TIPS.hover.use), ...pair(AIR_STYLES.hover.dogfight, AIR_TIPS.hover.dogfight)],
    naval: Object.entries(SHIP_CLASSES).flatMap(([k, r]) => pair(r.play, SHIP_TIPS[k as 'boat'])),
  }
  it('all show in their own kind of vehicle', () => {
    for (const p of Object.keys(pools) as Pool[]) expect(pools[p].filter((t) => !belongs(p, t))).toEqual([])
  })
  it('never cross from aircraft, helicopters or ships to a tank', () => {
    for (const p of ['air', 'heli', 'naval'] as Pool[]) expect(pools[p].filter((t) => belongs('ground', t) && /flare|throttle|missile|torpedo|jet/i.test(t.text))).toEqual([])
    expect(pools.ground.filter((t) => /flare|throttle|dogfight|afterburner|close-range missile/i.test(t.text))).toEqual([])
  })
  it('keep every tank\'s own lesson', () => {
    const stats = read<Record<string, TankStats>>('tank-stats'), armour = read<Record<string, Armour>>('armour')
    for (const v of vehicles) { const s = stats[v.id]; if (!s) continue; const l = lessonFor(v, s, armour[v.id]); expect(belongs('ground', { text: `${l.title}. ${l.why}`, scene: l.scene })).toBe(true) }
  })
})

it('no page credits a tip to players', () => {
  for (const f of readdirSync('src/ui')) if (f.endsWith('.tsx')) expect(readFileSync(`src/ui/${f}`, 'utf8')).not.toMatch(/From players|What a player says/)
})
