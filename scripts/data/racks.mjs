// Builds public/data/racks.json: where each vehicle keeps its main gun rounds, from the ammoStowages of its unit file.
// Usage: node scripts/data/racks.mjs <datamine folder>
//   { id: { turret, hull, safe?, belt? } }  rounds in the turret and in the hull,
//   safe: a hit on the turret rack does not kill the tank (blow-out panels), belt: an autoloader feeds the gun.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const src = path.join(process.argv[2], 'aces.vromfs.bin_u/gamedata/units/tankmodels')
const data = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/data')
const list = (x) => (x == null ? [] : Array.isArray(x) ? x : [x])
const out = {}
for (const v of JSON.parse(fs.readFileSync(path.join(data, 'vehicles.json'), 'utf8'))) {
  const unit = JSON.parse(fs.readFileSync(path.join(src, `${v.id}.blkx`), 'utf8'))
  const r = { turret: 0, hull: 0 }
  let fatal = false
  for (const s of Object.values(unit.ammoStowages ?? {})) {
    if (!s || typeof s !== 'object' || !/^gunner0?$/.test(s.weaponTrigger ?? 'gunner0')) continue
    for (const g of list(s.shells)) {
      if (g.autoLoad || s.autoLoad) r.belt = true
      for (const [k, n] of Object.entries(g)) {
        const where = /^ammo_turret/.test(k) ? 'turret' : /^ammo_body/.test(k) ? 'hull' : null
        if (!where) continue
        r[where] += n?.count ?? 1
        if (where === 'turret' && (g.fatalExplosion ?? s.fatalExplosion ?? true)) fatal = true
      }
    }
  }
  if (!r.turret && !r.hull) continue
  if (r.turret && !fatal) r.safe = true
  out[v.id] = r
}
fs.writeFileSync(path.join(data, 'racks.json'), JSON.stringify(out))
console.log(Object.keys(out).length, 'vehicles')
for (const id of ['ussr_t_80u', 'us_m1a1_abrams', 'germ_leopard_2a4', 'germ_pzkpfw_vi_ausf_h1_tiger', 'jp_type_10', 'uk_challenger_ii', 'fr_leclerc_s1', 'ussr_bmp_2']) console.log(id, JSON.stringify(out[id]))
