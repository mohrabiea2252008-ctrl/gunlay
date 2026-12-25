import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { battleScene, topOf } from '../src/ascii/battle'
import { simulate } from '../src/sim/engine'
import { SCENARIOS } from '../src/sim/scenarios'
import type { ScenarioId, SimInput } from '../src/sim/types'
import type { Vehicle, Weapon } from '../src/types'

const read = (f: string) => JSON.parse(readFileSync(`public/data/${f}.json`, 'utf8'))
const vehicles: Vehicle[] = read('vehicles')
const data: SimInput['data'] = { weapons: Object.fromEntries((read('weapons') as Weapon[]).map((w) => [w.id, w])), stats: read('tank-stats'), armour: read('armour') }
const ids = Object.keys(SCENARIOS) as ScenarioId[]

it('lets every vehicle fight, and draws the fight', () => {
  const bad: string[] = []
  vehicles.forEach((me, i) => {
    const foe = vehicles[(i * 541 + 97) % vehicles.length]!, scenario = ids[i % ids.length]!
    try {
      const run = simulate({ me, foe, scenario, seed: i + 1, data })
      const text = [run.why, ...run.events.map((e) => e.text)]
      if (!run.frames.length || !(run.seconds > 0) || text.some((t) => !t || /NaN|undefined|null|Infinity/.test(t))) bad.push(`${me.id} against ${foe.id}: ${text.find((t) => !t || /NaN|undefined|null/.test(t))}`)
      const last = run.frames.at(-1)!
      if (![...last.me.at, ...last.foe.at].every(Number.isFinite)) bad.push(`${me.id} left the map`)
      const s = battleScene(run, SCENARIOS[scenario], { me: me.name, foe: foe.name }, { me: topOf(me, data.stats[me.id], data.weapons), foe: topOf(foe, data.stats[foe.id], data.weapons) })
      if (!(s.duration > 0) || Math.abs(s.secondsAt(1) - run.seconds) > 0.2) bad.push(`${me.id}: clock`)
    } catch (e) { bad.push(`${me.id} against ${foe.id} in ${scenario}: ${String(e).slice(0, 80)}`) }
  })
  expect(bad.slice(0, 12)).toEqual([])
}, 60000)
