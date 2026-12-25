import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { DuelData } from '../src/duel/engine'
import { candidates, effective, type Member, outOfDepth, roles, threats } from '../src/engine/lineup'
import type { Vehicle, Weapon } from '../src/types'
import type { Aircraft } from '../src/types2'

const read = (f: string) => JSON.parse(readFileSync(new URL(`../public/data/${f}.json`, import.meta.url), 'utf8'))
const tanks: Vehicle[] = read('vehicles')
const planes: Aircraft[] = read('aircraft')
const data: DuelData = { weapons: Object.fromEntries((read('weapons') as Weapon[]).map((w) => [w.id, w])), stats: read('tank-stats'), armour: read('armour') }
const t = (id: string): Member => ({ tank: tanks.find((v) => v.id === id)! })
const spaa: Member = { tank: tanks.filter((v) => v.nation === 'ussr' && v.cls === 'spaa' && v.br.rb <= 12).sort((a, b) => b.br.rb - a.br.rb)[0]! }
const heli: Member = { plane: planes.filter((p) => p.nation === 'ussr' && p.cls === 'helicopter').sort((a, b) => b.br.rb - a.br.rb)[0]! }

describe('lineup', () => {
  it('takes the rating of the highest vehicle, aircraft included', () => {
    expect(effective([])).toBeNull()
    expect(effective([t('ussr_t_80u'), t('ussr_t_34_1942')])).toBe(12)
    expect(effective([t('ussr_t_34_1942'), heli])).toBe(heli.plane!.br.rb)
  })
  it('says what is missing', () => {
    const state = (all: Member[]) => Object.fromEntries(roles(all).map((r) => [r.key, r.state]))
    expect(state([t('ussr_t_80u')])).toEqual({ front: 'ok', fast: 'ok', spaa: 'missing', cas: 'missing' })
    expect(state([t('ussr_t_80u'), spaa]).spaa).not.toBe('missing')
    expect(outOfDepth([t('ussr_t_80u'), t('ussr_t_34_1942')])).toHaveLength(1)
  })
  it('suggests the same nation, and never raises the rating', () => {
    for (const n of new Set(tanks.map((x) => x.nation))) for (const k of ['front', 'fast', 'spaa', 'cas'] as const) for (const c of candidates(k, n, 9, [], tanks, planes)) {
      const v = c.tank ?? c.plane!
      expect(v.nation).toBe(n)
      expect(v.br.rb).toBeLessThanOrEqual(9)
    }
  })
  it('lists only tanks above the rating, up to one point', () => {
    const list = threats([t('germ_pzkpfw_vi_ausf_h1_tiger')], tanks, data)
    expect(list.length).toBeGreaterThan(20)
    for (const x of list) { expect(x.foe.br.rb).toBeGreaterThan(5.7); expect(x.foe.br.rb).toBeLessThanOrEqual(6.7 + 1e-6) }
    expect(threats([spaa], tanks, data)).toEqual([])
  })
})
