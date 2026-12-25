import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { lessonFor } from '../src/content/lesson'
import type { Vehicle } from '../src/types'
const read = (f: string) => JSON.parse(readFileSync(`public/data/${f}.json`, 'utf8'))
const [vehicles, stats, armour] = [read('vehicles') as Vehicle[], read('tank-stats'), read('armour')]
const of = (id: string) => lessonFor(vehicles.find((v) => v.id === id)!, stats[id], armour[id])
it('shows angling only for tanks that should angle', () => {
  expect(of('germ_pzkpfw_vi_ausf_h1_tiger').scene).toBe('angle')
  for (const id of ['us_m18_hellcat', 'ussr_t_80b', 'us_m1a1_abrams', 'ussr_is_3', 'germ_pzkpfw_v_ausf_g_panther']) expect(of(id).scene, id).not.toBe('angle')
  expect(of('us_m18_hellcat').scene).toBe('flank')
})
it('has a lesson for every vehicle', () => {
  const n: Record<string, number> = {}
  for (const v of vehicles) { const l = of(v.id); expect(l.why, v.id).not.toMatch(/NaN|undefined/); n[l.scene] = (n[l.scene] ?? 0) + 1; }
  console.log(n, vehicles.filter((v) => of(v.id).scene === 'angle').map((v) => v.name).join(', '))
})
