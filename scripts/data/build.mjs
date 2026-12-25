// Builds public/data/vehicles.json and public/data/weapons.json from a War Thunder datamine checkout.
// Usage: node scripts/data/build.mjs <datamine folder> [report.json]
//
// Files needed inside the folder:
//   aces.vromfs.bin_u/gamedata/units/tankmodels/*.blkx
//   aces.vromfs.bin_u/gamedata/weapons/{groundmodels_weapons,rocketguns}/*.blkx
//   aces.vromfs.bin_u/gamedata/damage_model/explosive.blkx
//   char.vromfs.bin_u/config/{shop,wpcost,unittags,modifications}.blkx
//   lang.vromfs.bin_u/lang/{units,units_weaponry}.csv
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { blastModel, penTable } from './penetration.mjs'

const src = process.argv[2]
if (!src) throw new Error('usage: node scripts/data/build.mjs <datamine folder> [report.json]')
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/data')

/** The game's own drag coefficient for a shell whose file states none. Fits the wiki's penetration tables to the millimetre (M79 shot, PB-35, HE rounds). */
const DEFAULT_CX = 0.35

/** Kinds whose penetration is at least the blast of their filler. OTHER with filler is anti-air missiles. */
const EXPLOSIVE = ['HE', 'ROCKET', 'ATGM', 'OTHER']
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(src, p), 'utf8'))
const list = (x) => (x == null ? [] : Array.isArray(x) ? x : [x])
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined)
const sig = (x, n = 5) => Number(x.toPrecision(n))
const lowerKeys = (o) => new Map(Object.entries(o).map(([k, v]) => [k.toLowerCase(), v]))

// ---------------------------------------------------------------- names

function readLang(file) {
  const m = new Map()
  for (const line of fs.readFileSync(path.join(src, 'lang.vromfs.bin_u/lang', file), 'utf8').split('\n')) {
    const x = line.match(/^"((?:[^"]|"")*)";"((?:[^"]|"")*)"/)
    if (x) m.set(x[1].toLowerCase(), clean(x[2].replaceAll('""', '"')))
  }
  return m
}
// Some English names are typed with Cyrillic lookalikes (9\u041c113), which breaks search.
const LOOKALIKE = Object.fromEntries([...'\u0410\u0412\u0421\u0415\u041d\u041a\u041c\u041e\u0420\u0422\u0425\u0430\u0435\u043e\u0440\u0441\u0443\u0445'].map((c, i) => [c, 'ABCEHKMOPTXaeopcyx'[i]]))
const latin = (s) => ([...s].every((c) => LOOKALIKE[c] || !/[\u0400-\u04ff]/.test(c)) ? s.replace(/[\u0400-\u04ff]/g, (c) => LOOKALIKE[c]) : s)
// The game font draws nation badges with block-element, control-picture and private-use characters.
function clean(s) {
  return latin(s)
    .replace(/[\u2400-\u243f\u2500-\u25ff\ue000-\uf8ff\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\u00ad\u0000-\u001f\u007f-\u009f]/g, '')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const unitNames = readLang('units.csv')
const weaponNames = readLang('units_weaponry.csv')

// ---------------------------------------------------------------- which vehicles

const shop = readJson('char.vromfs.bin_u/config/shop.blkx')
const wpcost = lowerKeys(readJson('char.vromfs.bin_u/config/wpcost.blkx'))
const unitTags = lowerKeys(readJson('char.vromfs.bin_u/config/unittags.blkx'))
const mods = lowerKeys(readJson('char.vromfs.bin_u/config/modifications.blkx').modifications)

const excluded = {}
const drop = (why, id) => (excluded[why] ??= []).push(id)

/** Joke, minigame and tutorial copies. Never listed. */
function copyReason(id, tags) {
  if (tags.type_football_tank || /_(football|snowball|animal_version|cat_race)$/.test(id)) return 'joke or minigame version'
  if (/_tutorial$/.test(id)) return 'tutorial copy'
}

/** Real vehicles most players never see: event, biathlon and tournament copies, and units with an economy entry the shop does not offer. Listed with rare: true. The text tells a copy from its original. */
function rareLabel(id, cost, shopped) {
  const cup = id.match(/_yt_cup_(\d+)$/)
  if (cup) return `${cup[1]} cup`
  if (/_race$/.test(id)) return 'biathlon'
  if (/_event$/.test(id)) return 'event'
  if (!shopped || cost.isPresentInShop === false) return 'not in shop'
}

function* shopUnits(node) {
  for (const [k, v] of Object.entries(node)) {
    if (!isObj(v) && !Array.isArray(v)) continue
    if (isObj(v) && 'rank' in v) yield [k, v]
    else yield* shopUnits(v)
  }
}

const CLASS = [
  ['type_spaa', 'spaa'], ['type_tank_destroyer', 'td'], ['type_missile_tank', 'td'],
  ['type_heavy_tank', 'heavy'], ['type_medium_tank', 'medium'], ['type_light_tank', 'light'],
]
/** Rank V tanks that their armies called main battle tanks. From rank VI on, every medium tank counts as one. */
const EARLY_MBT = /leopard|amx_30|_m60|t95e1|type_74|stb|magach|strv_10[13]|vickers_mbt|vijayanta|of_40|chieftain|turm_iii|type_69|t_55|t_62/
/** The game files main battle tanks as medium tanks and infantry fighting vehicles as light tanks. Players do not. */
function typeOf(id, rank, tags, cls, guns) {
  if (tags.type_missile_tank) return 'atgm'
  if (cls === 'medium' && (rank >= 6 || (rank === 5 && EARLY_MBT.test(id)))) return 'mbt'
  const main = guns.find((g) => g.role === 'main')
  if (cls === 'light' && rank >= 5 && main && weaponKind(main.w, [...main.w.used.values()]) === 'autocannon') return 'ifv'
}

const battleRating = (r) => Math.round((r / 3 + 1) * 10) / 10

// ---------------------------------------------------------------- shells

const explosive = readJson('aces.vromfs.bin_u/gamedata/damage_model/explosive.blkx')
const strength = explosive.explosiveTypes
const blast = blastModel(explosive)
const stats = { dropped: {}, defaultCx: [], listedCx: [], unnamedShells: [], unnamedWeapons: [], noPen: {} }
const lose = (why, what) => (stats.dropped[why] ??= new Set()).add(what)

function kindOf(type, b, isRocket) {
  const t = type.replace(/_tank$/, '')
  if (/^atgm/.test(t)) return 'ATGM'
  if (/^(sam|aam)/.test(t)) return 'OTHER'
  if (/^apds_fs/.test(t)) return 'APFSDS'
  if (/^apds/.test(t)) return 'APDS'
  if (/^apcr/.test(t)) return 'APCR'
  if (/^heat_(fs|mp)/.test(t)) return 'HEATFS'
  if (/^heat/.test(t)) return 'HEAT'
  if (/^hesh/.test(t)) return 'HESH'
  if (/^smoke/.test(t)) return 'SMOKE'
  if (/^(shrapnel|ahead)/.test(t)) return 'SHRAPNEL'
  if (/^rocket/.test(t) || (isRocket && !t)) return 'ROCKET'
  if (/^(aphe|sap|ac_shell)/.test(t)) return 'APHE'
  if (/^(apc|apbc|apcbc)/.test(t)) return b.explosiveMass > 0 ? 'APHE' : 'AP'
  if (/^ap(t)?(_|$)/.test(t)) return 'AP'
  if (/^(he|frag)(_|$)/.test(t)) return 'HE'
  return 'OTHER'
}

function shellName(b, type) {
  for (const n of [...list(b.bulletName), ...list(b.rocket?.bulletName)]) {
    const s = weaponNames.get(n.toLowerCase()) ?? weaponNames.get(`weapons/${n.toLowerCase()}/short`) ?? weaponNames.get(`weapons/${n.toLowerCase()}`)
    if (s) return s
  }
  const first = type.toLowerCase()
  return weaponNames.get(`${first}/name`) || weaponNames.get(`${first}/name/short`)
}

/** Returns a Shell without its id, or undefined with the reason recorded. */
function makeShell(raw, where) {
  const r = isObj(raw.rocket) ? raw.rocket : raw.force !== undefined || raw.startSpeed !== undefined ? raw : undefined
  const b = r && r !== raw ? { ...raw, ...r } : raw
  const type = String(list(raw.bulletType ?? r?.bulletType)[0] ?? '')
  const label = `${where}:${list(raw.bulletName)[0] ?? type}`
  if (b.smokeShell && r) return void lose('smoke grenade launcher', label)
  if (/^napalm/.test(type) || b.sonicDamage) return void lose('not a ballistic round (flame or sonic)', label)

  const caliber = num(b.caliber)
  const mass = num(b.mass)
  if (!caliber || !mass) return void lose('no mass or calibre', label)
  const guided = !!r && !!(r.guidanceType || r.operated || r.guidance)
  const v0 = r ? num(r.startSpeed) ?? 0 : num(b.speed)
  if (v0 === undefined || (!r && !(v0 > 0))) return void lose('no muzzle velocity', label)
  if (r && !(v0 > 0) && !(r.force > 0 && r.timeFire > 0) && !r.propulsion0) return void lose('rocket with neither launch speed nor motor', label)

  let cx
  if (r) {
    cx = num(r.CxK)
    if (cx === undefined) return void lose('rocket without CxK', label)
  } else if (Array.isArray(b.Cx)) {
    // The game flies the first value: the wiki's M82 table fits 0.276611, not the mean or the second.
    cx = b.Cx[0]
    stats.listedCx.push(label)
  } else if (num(b.Cx) === undefined) {
    cx = DEFAULT_CX
    stats.defaultCx.push(label)
  } else cx = b.Cx

  const kind = kindOf(type, b, !!r)
  const dragCaliber = num(b.ballisticCaliber) ?? caliber
  let name = shellName(raw, type)
  if (!name) {
    stats.unnamedShells.push(label)
    name = `${Math.round(caliber * 1000)} mm round`
  }
  const s = { name, kind, rawType: type, caliber: sig(caliber), dragCaliber: sig(dragCaliber), mass: sig(mass), v0: sig(v0), cx: sig(cx), maxDistance: num(b.maxDistance) ?? null }
  if (b.explosiveMass > 0) s.explosiveMass = sig(b.explosiveMass, 4)
  const tnt = b.explosiveMass * strength[b.explosiveType]?.strengthEquivalent
  if (tnt > 0) s.tnt = sig(tnt, 4)
  const pen = kind === 'SMOKE' ? undefined : penTable(b, { mass, v0, cx, dragCaliber, isRocket: !!r, blast: EXPLOSIVE.includes(kind) ? blast : undefined })
  if (pen) s.pen = pen
  else (stats.noPen[type] ??= new Set()).add(label)
  if (r) {
    const motor = rocketMotor(r, mass)
    if (motor) s.rocket = motor
    if (guided) s.guided = true
  }
  return s
}

/** The contract holds one motor stage. Boost plus sustain is folded into one stage of equal total impulse. */
function rocketMotor(r, mass) {
  const stages = []
  for (const n of ['', '1', '2']) if (r[`force${n}`] > 0 && r[`timeFire${n}`] > 0) stages.push([r[`force${n}`], r[`timeFire${n}`]])
  for (const i of Object.values(r.propulsion0 ?? {})) if (i?.force > 0 && i.time > 0) stages.push([i.force, i.time])
  if (!stages.length) return undefined
  const burnTime = stages.reduce((a, s) => a + s[1], 0)
  const thrust = stages.reduce((a, s) => a + s[0] * s[1], 0) / burnTime
  const lost = Object.values(r.propulsion0 ?? {}).reduce((a, i) => a + (i?.massLost ?? 0), 0)
  const massEnd = num(r.massEnd1) ?? num(r.massEnd) ?? (lost ? mass - lost : undefined)
  const endSpeed = num(r.maxSpeed) ?? num(r.endSpeed)
  return { thrust: sig(thrust), burnTime: sig(burnTime), ...(endSpeed > 0 && { endSpeed: sig(endSpeed) }), ...(massEnd > 0 && massEnd <= mass && { massEnd: sig(massEnd) }) }
}

// ---------------------------------------------------------------- weapons

const weaponDirs = ['groundmodels_weapons', 'rocketguns']
const weaponFiles = new Map()
for (const d of weaponDirs) {
  const dir = `aces.vromfs.bin_u/gamedata/weapons/${d}`
  for (const f of fs.readdirSync(path.join(src, dir))) if (f.endsWith('.blkx')) weaponFiles.set(`${d}/${f.slice(0, -5).toLowerCase()}`, `${dir}/${f}`)
}

const weapons = new Map()
/** Weapon with every ammo set turned into shells, keyed '' for the default set. */
function getWeapon(blk) {
  const parts = blk.toLowerCase().replace(/\.blk$/, '').split('/')
  const key = parts.slice(-2).join('/')
  if (weapons.has(key)) return weapons.get(key)
  const file = weaponFiles.get(key)
  let w = null
  if (file) {
    const raw = readJson(file)
    const id = parts.at(-1)
    const sets = new Map()
    const add = (setId, node) => {
      const shells = []
      for (const b of list(node.bullet ?? node.rocket)) {
        const s = isObj(b) && makeShell(b, id)
        if (s) shells.push(s)
      }
      sets.set(setId.toLowerCase(), shells)
    }
    if (raw.bullet ?? raw.rocket) add('', raw)
    for (const [k, v] of Object.entries(raw)) if (isObj(v) && (v.bullet ?? (k !== 'bullet' && v.rocket))) add(k, v)
    let name = weaponNames.get(`weapons/${id}`) || weaponNames.get(`weapons/${id}/short`)
    if (!name) {
      // Variants such as "..._cockpit" or a bare launcher name share the entry of the base weapon.
      const base = id.replace(/_user_(cannon|machinegun)$/, '')
      name = weaponNames.get(`weapons/${base}`) || weaponNames.get(`weapons/${base}/short`) || weaponNames.get(`weapons/${base}_user_cannon`)
    }
    w = { id, key, raw, sets, name, used: new Map() }
  }
  weapons.set(key, w)
  return w
}

function weaponKind(w, shells) {
  if (/machinegun/.test(w.id)) return 'machinegun'
  if (/mortar/.test(w.id) || /mortar/i.test(w.name ?? '')) return 'mortar'
  if (shells.every((s) => s.guided)) return shells.some((s) => s.kind === 'ATGM') ? 'atgm' : 'other'
  if (shells.every((s) => s.rocket)) return 'rocket'
  const cal = Math.max(...shells.map((s) => s.caliber))
  if (cal < 0.0151 && !w.raw.cannon) return 'machinegun'
  return w.raw.isBulletBelt !== false || cal < 0.0205 || (w.raw.shotFreq > 1 && cal <= 0.0761) ? 'autocannon' : 'cannon'
}

// Adding a shell to a weapon: identical rounds share one entry, different rounds of one name get told apart.
const physics = (s) => JSON.stringify([s.name, s.rawType, s.caliber, s.dragCaliber, s.mass, s.v0, s.cx, s.maxDistance, s.explosiveMass, s.rocket, s.guided])
const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'round'
function shellId(w, s) {
  const k = physics(s)
  let hit = w.used.get(k)
  if (!hit) {
    const ids = new Set([...w.used.values()].map((x) => x.id))
    let id = slug(s.name)
    for (let i = 2; ids.has(id); i++) id = `${slug(s.name)}-${i}`
    w.used.set(k, (hit = { id, ...s }))
  }
  return hit.id
}

// ---------------------------------------------------------------- vehicles

const ROLE = { coaxial: 'coaxial', machinegun: 'machinegun', special: 'special', secondary: 'secondary', primary: 'main' }

/** Which ammo sets the vehicle's modifications switch on. */
function ammoSets(unit) {
  const on = new Set()
  for (const [m, own] of Object.entries(unit.modifications ?? {})) {
    for (const e of [mods.get(m.toLowerCase())?.effects, own?.effects]) {
      for (const x of [...list(e?.additiveBulletMod), ...list(e?.bulletMod)]) on.add(String(x).toLowerCase())
    }
  }
  return on
}

function buildGuns(id, unit) {
  const on = ammoSets(unit)
  const mounts = [...list(unit.commonWeapons?.Weapon)]
  for (const m of Object.values(unit.modifications ?? {})) mounts.push(...list(m?.effects?.commonWeapons?.Weapon))
  const guns = []
  let mainPitch
  for (const m of mounts) {
    if (!m.blk || m.dummy || /dummy_weapon/i.test(m.blk) || m.triggerGroup === 'smoke' || m.trigger === 'countermeasures') continue
    const w = getWeapon(m.blk)
    if (!w) {
      lose('weapon file missing', m.blk)
      continue
    }
    const sets = [...w.sets].filter(([k]) => k && on.has(k)).map(([, v]) => v)
    // Some launchers list a copy of the default round as a modification and hide the default.
    const def = w.sets.get('')
    if (def?.length && !(w.raw.notUseDefaultBulletInGui && sets.some((s) => s.length))) sets.unshift(def)
    const shells = [...new Set(sets.flat().map((s) => shellId(w, s)))]
    if (!shells.length) continue
    let pitch = list(m.limits?.pitch).slice(0, 2)
    if (pitch.length < 2) pitch = [0, 0]
    pitch = [Math.min(...pitch), Math.max(...pitch)]
    let role = ROLE[m.triggerGroup] ?? (m.trigger === 'gunner0' ? 'main' : 'secondary')
    if (role === 'main' && m.trigger !== 'gunner0' && guns.some((g) => g.role === 'main' && g.w !== w)) role = 'secondary'
    if (role === 'main') mainPitch ??= pitch
    // No travel of its own means it rides on the main gun's mount (coaxial guns, BMP-3 100 mm, turret missile rails).
    else if (role !== 'machinegun' && pitch[0] === pitch[1] && mainPitch) pitch = mainPitch
    const same = guns.find((g) => g.w === w && g.role === role)
    if (same) {
      same.pitch = [Math.min(same.pitch[0], pitch[0]), Math.max(same.pitch[1], pitch[1])]
      for (const s of shells) if (!same.shells.includes(s)) same.shells.push(s)
    } else guns.push({ w, shells, role, pitch })
  }
  return guns
}

const vehicles = []
const noGun = []
const nations = {}
const rareText = new Map()

function addVehicle(id, nation, rank, cost, entry, rare) {
  const tags = unitTags.get(id)?.tags ?? {}
  const unit = readJson(`aces.vromfs.bin_u/gamedata/units/tankmodels/${id}.blkx`)
  const guns = buildGuns(id, unit)
  if (!guns.length) return void noGun.push(id)
  const v = {
    id,
    name: unitNames.get(`${id}_shop`) || unitNames.get(`${id}_1`) || unitNames.get(`${id}_0`) || id,
    nation,
    rank,
    br: { ab: battleRating(cost.economicRankArcade), rb: battleRating(cost.economicRankHistorical), sb: battleRating(cost.economicRankSimulation) },
    cls: CLASS.find(([t]) => tags[t])?.[1] ?? 'other',
  }
  if (cost.costGold > 0 || cost.gift || entry.gift || entry.marketplaceItemdefId) v.premium = true
  if (rare) {
    v.rare = true
    rareText.set(v, rare)
  }
  v.guns = guns.map((g) => ({ weapon: g.w, shells: g.shells, role: g.role, pitch: g.pitch }))
  const type = typeOf(id, rank, tags, v.cls, guns)
  if (type) v.type = type
  vehicles.push(v)
  nations[nation] = (nations[nation] ?? 0) + 1
}

// Rare units wait until the end, so that the shell ids of the regular ones never depend on them.
const rareUnits = []
const shopIds = new Set()
for (const [country, tree] of Object.entries(shop)) {
  const nation = country.replace('country_', '')
  for (const [rawId, entry] of shopUnits(tree.army ?? {})) {
    const id = rawId.toLowerCase()
    shopIds.add(id)
    const cost = wpcost.get(id)
    if (!cost) { drop('no economy entry in wpcost', id); continue }
    const why = copyReason(id, unitTags.get(id)?.tags ?? {})
    if (why) { drop(why, id); continue }
    const rare = rareLabel(id, cost, true)
    if (rare) rareUnits.push([id, nation, entry.rank, cost, entry, rare])
    else addVehicle(id, nation, entry.rank, cost, entry)
  }
}

// Units with a model file that the shop never offers.
for (const f of fs.readdirSync(path.join(src, 'aces.vromfs.bin_u/gamedata/units/tankmodels'))) {
  const id = f.replace(/\.blkx$/, '').toLowerCase()
  if (!f.endsWith('.blkx') || shopIds.has(id)) continue
  const cost = wpcost.get(id)
  const why = copyReason(id, unitTags.get(id)?.tags ?? {}) ?? (/tutorial/.test(id) ? 'tutorial copy' : cost ? undefined : 'scenery, AI-only or dummy unit (no economy or shop entry)')
  if (why) drop(why, id)
  else rareUnits.push([id, cost.country.replace('country_', ''), cost.rank, cost, {}, rareLabel(id, cost, false)])
}
for (const u of rareUnits) addVehicle(...u)

// The short names repeat inside a tree once the nation badges are gone. Use the long name for those.
const byName = Map.groupBy(vehicles.filter((v) => !v.rare), (v) => `${v.nation}|${v.name}`)
for (const group of byName.values()) {
  if (group.length < 2) continue
  const long = group.map((v) => unitNames.get(`${v.id}_0`))
  if (new Set(long).size === group.length && long.every(Boolean)) group.forEach((v, i) => (v.name = long[i]))
  else group.slice(1).forEach((v) => (v.name += v.id.endsWith('_promo') ? ' (promo)' : v.premium ? ' (premium)' : ` (rank ${v.rank})`))
}

// A rare copy keeps its plain name unless another vehicle of the tree has it.
const taken = new Set(vehicles.filter((v) => !v.rare).map((v) => `${v.nation}|${v.name}`))
for (const [v, text] of rareText) {
  if (taken.has(`${v.nation}|${v.name}`)) v.name += ` (${text})`
  taken.add(`${v.nation}|${v.name}`)
}

// ---------------------------------------------------------------- write

const usedWeapons = [...weapons.values()].filter((w) => w?.used.size)
const idCount = Map.groupBy(usedWeapons, (w) => w.id)
for (const w of usedWeapons) if (idCount.get(w.id).length > 1 && !w.key.startsWith('groundmodels')) w.id = w.key.replace('/', '-')
const outWeapons = usedWeapons.map((w) => {
  const shells = [...w.used.values()]
  // Two different rounds under one name: add what sets them apart.
  for (const group of Map.groupBy(shells, (s) => s.name).values()) {
    if (group.length < 2) continue
    const tell = [(s) => weaponNames.get(`${s.rawType.toLowerCase()}/name/short`), (s) => `${s.v0} m/s`, (s) => `${s.mass} kg`, (s) => `${s.v0} m/s, ${s.mass} kg`]
      .map((f) => group.map(f)).find((t) => t.every(Boolean) && new Set(t).size === group.length) ?? group.map((_, i) => String(i + 1))
    group.forEach((s, i) => (s.name = `${s.name} (${tell[i]})`))
  }
  if (!w.name) {
    stats.unnamedWeapons.push(w.id)
    w.name = `${Math.round(Math.max(...shells.map((s) => s.caliber)) * 10000) / 10} mm weapon`
  }
  const o = { id: w.id, name: w.name, kind: weaponKind(w, shells), shells }
  const d = num(w.raw.maxDeltaAngle)
  if (d > 0) o.dispersion = d
  return o
}).sort((a, b) => (a.id < b.id ? -1 : 1))
for (const v of vehicles) for (const g of v.guns) g.weapon = g.weapon.id
vehicles.sort((a, b) => (a.id < b.id ? -1 : 1))

fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, 'vehicles.json'), JSON.stringify(vehicles))
fs.writeFileSync(path.join(out, 'weapons.json'), JSON.stringify(outWeapons))

const plain = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v instanceof Set ? [...v] : v]))
const report = { nations, vehicles: vehicles.length, rare: vehicles.filter((v) => v.rare).map((v) => v.id), noGun, excluded, ...stats, dropped: plain(stats.dropped), noPen: plain(stats.noPen) }
if (process.argv[3]) fs.writeFileSync(process.argv[3], JSON.stringify(report, null, 1))
const shellCount = outWeapons.reduce((a, w) => a + w.shells.length, 0)
console.log(`${vehicles.length} vehicles, ${outWeapons.length} weapons, ${shellCount} shells (${outWeapons.reduce((a, w) => a + w.shells.filter((s) => s.pen).length, 0)} with penetration)`)
console.log('by nation', nations)
console.log('rare', vehicles.filter((v) => v.rare).map((v) => `${v.id} (${v.name})`))
console.log('without a usable gun', noGun)
console.log('excluded', Object.fromEntries(Object.entries(excluded).map(([k, v]) => [k, v.length])))
console.log('dropped rounds', Object.fromEntries(Object.entries(stats.dropped).map(([k, v]) => [k, v.size])))
