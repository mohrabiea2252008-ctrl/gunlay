// Builds public/data/aircraft.json (Aircraft[] in src/types2.ts) from a War Thunder datamine checkout.
// Usage: node scripts/data/aircraft.mjs <datamine folder> [report.json]
//
// Files needed inside the folder (sparse-checkout patterns):
//   aces.vromfs.bin_u/gamedata/flightmodels/{*,fm/*,weaponpresets/*}.blkx
//   aces.vromfs.bin_u/gamedata/weapons/{*,containers/*,rocketguns/*}.blkx
//   aces.vromfs.bin_u/gamedata/sensors/*.blkx
//   char.vromfs.bin_u/config/{shop,wpcost,unittags}.blkx
//   lang.vromfs.bin_u/lang/{units,units_weaponry}.csv
//
// What the numbers mean ("rivals" in strengths and weaknesses: same class, same propulsion, within 1.0 realistic battle rating)
//   speed, climb, turn, ceiling: the game's own stat card for realistic battles with every modification fitted
//     ("Reference" on wiki.warthunder.com). Stock aircraft are worse, arcade battles are better.
//   massT, wingLoading, thrustToWeight, gLimit: full internal tanks, no weapons on the pylons.
//   rip: indicated air speed at which the airframe breaks. Swing-wing aircraft: wings fully swept.
//   guns: what is on the aircraft in its first loadout. rounds is the total for that gun type.
//   thrustToWeight: static, at sea level, with afterburner where there is one.
//   flares: cartridges in the built-in dispensers that can be loaded with flares, or in pods when nothing is built in. Chaff shares the same slots.
//   aam name: also the key in missiles.json. rangeKm and g: the launch range and overload the missile file states. A real shot reaches far less.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const src = process.argv[2]
if (!src) throw new Error('usage: node scripts/data/aircraft.mjs <datamine folder> [report.json]')
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/data')

const readJson = (p) => JSON.parse(fs.readFileSync(path.join(src, p), 'utf8'))
const list = (x) => (x == null ? [] : Array.isArray(x) ? x : [x])
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
const lowerKeys = (o) => new Map(Object.entries(o).map(([k, v]) => [k.toLowerCase(), v]))
const round = (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d
const GAMEDATA = 'aces.vromfs.bin_u/gamedata'

/** Reads "gamedata/a/b.blk" references. File names in the clone are lower case. */
const cache = new Map()
function blk(ref) {
  const p = `${GAMEDATA}/${ref.toLowerCase().replaceAll('\\', '/').replace(/^\/?gamedata\//, '').replace(/(\.blk)?$/, '.blkx')}`
  if (!cache.has(p)) cache.set(p, fs.existsSync(path.join(src, p)) ? readJson(p) : null)
  const v = cache.get(p)
  if (!v) (report.missingFiles ??= new Set()).add(p)
  return v
}

// ---------------------------------------------------------------- names (same rules as build.mjs)

const LOOKALIKE = Object.fromEntries([...'\u0410\u0412\u0421\u0415\u041d\u041a\u041c\u041e\u0420\u0422\u0425\u0430\u0435\u043e\u0440\u0441\u0443\u0445'].map((c, i) => [c, 'ABCEHKMOPTXaeopcyx'[i]]))
const latin = (s) => ([...s].every((c) => LOOKALIKE[c] || !/[\u0400-\u04ff]/.test(c)) ? s.replace(/[\u0400-\u04ff]/g, (c) => LOOKALIKE[c]) : s)
const clean = (s) => latin(s)
  .replace(/[\u2400-\u243f\u2500-\u25ff\ue000-\uf8ff\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\u00ad\u0000-\u001f\u007f-\u009f]/g, '')
  .replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()
function readLang(file) {
  const m = new Map()
  for (const line of fs.readFileSync(path.join(src, 'lang.vromfs.bin_u/lang', file), 'utf8').split('\n')) {
    const x = line.match(/^"((?:[^"]|"")*)";"((?:[^"]|"")*)"/)
    if (!x) continue
    // A few keys differ only in letter case (fw-190a-5 and fw-190A-5 are two aircraft), so the exact key is kept too.
    const text = clean(x[2].replaceAll('""', '"'))
    m.set(x[1], text)
    if (!m.has(x[1].toLowerCase())) m.set(x[1].toLowerCase(), text)
  }
  return m
}
const unitNames = readLang('units.csv')
const weaponNames = readLang('units_weaponry.csv')
const refId = (ref) => ref.toLowerCase().split(/[\\/]/).pop().replace(/\.blk$/, '')
function weaponName(id) {
  return weaponNames.get(`weapons/${id}`) || weaponNames.get(`weapons/${id.replace(/_default$/, '')}`) || weaponNames.get(`weapons/${id}/short`)
}

// ---------------------------------------------------------------- what is on the aircraft

const report = { excluded: {}, noName: new Set() }

/** Every weapon of a preset block, following { slot, preset } references into WeaponSlots. */
function resolve(unit, weapons) {
  const slots = list(unit.WeaponSlots?.WeaponSlot)
  return list(weapons).flatMap((w) => {
    if (w.slot === undefined) return [w]
    const slot = slots.find((s) => s.index === w.slot)
    return list(slot?.WeaponPreset).filter((p) => p.name === w.preset).flatMap((p) => list(p.Weapon))
  })
}

const presetWeapons = (unit, p) => (p?.blk ? resolve(unit, blk(p.blk)?.Weapon) : [])

/** Built-in weapons plus the first loadout, which is where some jets carry their gun pods. */
const stockWeapons = (unit) => [...resolve(unit, unit.commonWeapons?.Weapon), ...presetWeapons(unit, list(unit.weapon_presets?.preset)[0])]

/** Everything it can carry, in any loadout. */
function allWeapons(unit) {
  const fromSlots = list(unit.WeaponSlots?.WeaponSlot).flatMap((s) => list(s.WeaponPreset)).flatMap((p) => list(p.Weapon))
  const fromPresets = unit.WeaponSlots ? [] : list(unit.weapon_presets?.preset).flatMap((p) => presetWeapons(unit, p))
  return [...resolve(unit, unit.commonWeapons?.Weapon), ...fromSlots, ...fromPresets]
}

const isGun = (w) => w.blk && !w.dummy && /^gamedata\/weapons\/[^/]+$/i.test(w.blk) && !/dummy/i.test(w.blk)
const isTurret = (w) => /^gunner/.test(w.trigger ?? '')

function guns(unit) {
  const by = new Map()
  let seconds = 0
  for (const w of stockWeapons(unit)) {
    if (!isGun(w)) continue
    const id = refId(w.blk)
    const file = blk(w.blk)
    const rounds = list(w.bullets ?? file?.bullets)[0]
    if (!rounds) continue
    let name = weaponName(id)?.replace(/( machine gun)?( \(secondary\))?$/, '')
    if (!name) { report.noName.add(id); continue }
    if (isTurret(w)) name += ' (turret)'
    else if (file?.shotFreq > 0) seconds = Math.max(seconds, rounds / file.shotFreq)
    const g = by.get(name) ?? { name, count: 0, rounds: 0 }
    g.count++
    g.rounds += rounds
    by.set(name, g)
  }
  return { guns: [...by.values()], seconds }
}

/** optical seekers with a front-aspect band lock from any side. A radar seeker that is not semi-active guides itself. */
function guidance(r) {
  const g = r.guidance ?? {}
  if (g.opticalSeeker) return g.opticalSeeker.rangeBand1 > 0 ? 'ir-all' : 'ir'
  if (g.radarSeeker) return g.radarSeeker.semiActive === false ? 'arh' : 'sarh'
  return 'other'
}

function missiles(unit) {
  const by = new Map()
  for (const w of allWeapons(unit)) {
    if (!w.blk || !/\/(rocketguns|containers)\//i.test(w.blk) || w.trigger === 'countermeasures') continue
    let ref = w.blk
    let file = blk(ref)
    for (let i = 0; i < 3 && file?.container && typeof file.blk === 'string'; i++) file = blk((ref = file.blk))
    const r = list(file?.rocket)[0]
    if (r?.bulletType !== 'aam') continue
    const id = refId(ref)
    const full = weaponName(id)
    if (/anti-radiation/i.test(full) || !(r.guidance || r.guidanceType || r.operated)) continue
    const name = full?.replace(/( air-to-air)? missiles?/i, '')
    if (!name) { report.noName.add(id); continue }
    if (by.has(name)) continue
    const m = { name, guidance: guidance(r) }
    if (r.rangeMax > 0) m.rangeKm = round(r.rangeMax / 1000, 1)
    if (r.loadFactorMax > 0) m.g = round(r.loadFactorMax, 1)
    by.set(name, m)
  }
  return [...by.values()]
}

const isFlare = (w) => w.trigger === 'countermeasures' && !!w.blk && !/chaff_only|only_chaff/i.test(w.blk)

function flares(unit) {
  let n = 0
  for (const w of stockWeapons(unit)) {
    if (isFlare(w)) n += w.bullets ?? 0
  }
  if (n) return n
  // None built in: the pods it can hang, one per pylon.
  for (const s of list(unit.WeaponSlots?.WeaponSlot)) {
    n += Math.max(0, ...list(s.WeaponPreset).map((p) => list(p.Weapon).filter(isFlare).reduce((a, w) => a + (w.bullets ?? 0), 0)))
  }
  return n
}

/** A radar that can search or follow an aircraft. Ranging-only gunsight radars, heat trackers and radar-warning gear do not count. */
function hasRadar(unit) {
  return list(unit.sensors?.sensor).some((s) => {
    const j = s.external ? null : blk(s.blk)
    if (!j || !list(j.type).includes('radar')) return false
    const emits = Object.values(j.transivers ?? {}).some((t) => !t.targetSignatureType && t.active !== false)
    return emits && Object.values(j.scanPatterns ?? {}).some((p) => p.type !== 'no')
  })
}

// ---------------------------------------------------------------- flight model

const G = 9.81

/** Static thrust at sea level in kgf, with afterburner where the aircraft has one. Gives the engine card of the wiki. */
function staticThrust(f) {
  let sum = 0
  for (const [k, e] of Object.entries(f)) {
    if (!/^Engine\d+$/.test(k)) continue
    const m = e.Main?.ThrustMax ? e.Main : f[`EngineType${e.Type ?? 0}`]?.Main
    const t = m?.ThrustMax
    if (m?.Type !== 'Jet' || !(t?.ThrustMax0 > 0)) continue
    const modes = Object.entries(m).filter(([n]) => /^Mode\d/.test(n)).map(([, v]) => v)
    const top = m.AfterburnerBoost > 1 ? modes.at(-1) : modes.filter((x) => x.Throttle <= 1).at(-1)
    const wet = m.AfterburnerBoost > 1 ? m.AfterburnerBoost * (t.ThrAftMaxCoeff_0_0 ?? 1) : 1
    sum += t.ThrustMax0 * (t.ThrustMaxCoeff_0_0 ?? 1) * wet * (top?.ThrustMult ?? 1)
  }
  return sum
}
function airframe(unit, id) {
  const f = blk(`flightmodels/${(unit.fmFile ?? `fm/${id}.blk`).toLowerCase().replace(/^.*fm\//, 'fm/')}`)
  const a = f.Aerodynamics ?? {}
  // Swing wings have one block per sweep position, forward first.
  const planes = a.WingPlane ? [a.WingPlane] : Object.keys(a).filter((k) => /^WingPlaneSweep\d$/.test(k)).sort().map((k) => a[k])
  const area = (o) => Object.entries(o ?? {}).reduce((s, [k, v]) => s + (/^(Wing)?(Left|Right)(In|Mid|Out)$/.test(k) ? v : 0), 0)
  const m = f.Mass
  const base = m.EmptyMass + (m.OilMass ?? 0) + (m.MaxNitro ?? 0) + 90 * (f.Crew ?? 1)
  let fuel = 0
  for (const [k, v] of Object.entries(m.Parts ?? {})) {
    const t = k.match(/^(tank\d+)_capacity$/)?.[1]
    if (t && !m.Parts[`${t}_external`]) fuel += v
  }
  if (!fuel) fuel = m.MaxFuelMass0 ?? m.MaxFuelMass ?? 0
  const full = base + fuel
  const strength = planes.map((p) => p.Strength ?? {})
  const vne = strength.map((s) => s.VNE).filter((x) => x > 0)
  if (!vne.length && f.Vne > 0) vne.push(f.Vne)
  const crit = strength[0]?.CritOverload ?? m.WingCritOverload
  const wing = area(planes[0]?.Areas ?? f.Areas)
  const engines = Object.entries(f).filter(([k]) => /^Engine/.test(k)).map(([, v]) => v?.Main?.Type).filter(Boolean)
  return {
    crew: f.Crew, full, wing, vne, engines, thrust: staticThrust(f),
    g: crit && [round((2 * crit[0]) / full / G), round((2 * crit[1]) / full / G)],
  }
}

// ---------------------------------------------------------------- which aircraft

const shop = readJson('char.vromfs.bin_u/config/shop.blkx')
const wpcost = lowerKeys(readJson('char.vromfs.bin_u/config/wpcost.blkx'))
const unitTags = lowerKeys(readJson('char.vromfs.bin_u/config/unittags.blkx'))
const battleRating = (r) => Math.round((r / 3 + 1) * 10) / 10

function copyReason(id, cost) {
  if (cost.isPresentInShop === false) return 'flagged isPresentInShop=false (event copy)'
  if (/_killstreak$/.test(id)) return 'copy flown only as an in-battle reward'
  if (/_event$/.test(id)) return 'event copy'
  if (/_yt_cup_\d+$/.test(id)) return 'tournament copy'
  if (/_tutorial$/.test(id)) return 'tutorial copy'
  if (/^nt_/.test(id)) return 'event copy with a hidden battle rating, the normal version is listed'
  if (/^uav_|_recon_micro/.test(id)) return 'scout drone launched from a vehicle'
  if (id === 'ju_88g_1_mistel') return 'second half of the Mistel, listed as fw_190a_8_mistel'
  if (id === 'zeppelin') return 'joke unit'
}
function* shopUnits(node) {
  for (const [k, v] of Object.entries(node)) {
    if (!isObj(v) && !Array.isArray(v)) continue
    if (isObj(v) && 'rank' in v) yield [k, v]
    else yield* shopUnits(v)
  }
}

/**
 * The stat card in unittags leaves out the better-fuel modification (150 octane, B-95, B-100) of these 32 aircraft.
 * km/h, m/s and seconds with it fitted, from their pages on wiki.warthunder.com ("Reference", realistic, game 2.63, read 24 December 2026).
 */
const BETTER_FUEL = {
  'db_3b': [411, 9.8, 33.8],
  'hornet_mk3': [797, 32.2, 23.8],
  'i-16_type10': [453, 19.8, 16.7],
  'i-16_type10_china': [453, 19.8, 16.7],
  'i-16_type18': [466, 19.4, 16.3],
  'i-16_type24': [467, 19.3, 16.4],
  'il-2i': [426, 8.6, 24.9],
  'il-2m': [408, 8.6, 47.8],
  'il-2m_mstitel': [408, 8.6, 47.8],
  'il-4': [410, 9.7, 33.8],
  'il_2_1941': [425, 8.6, 24.9],
  'il_2_37_1943': [390, 8.6, 39.8],
  'il_2_m82': [398, 7.1, 22.9],
  'il_2m_1943': [400, 8.6, 34.8],
  'il_8_1944': [473, 9.7, 20.9],
  'seafire_fr47': [742, 25.6, 20.1],
  'spitfire_f24': [777, 28.3, 17.6],
  'spitfire_ix': [690, 31.7, 14.8],
  'spitfire_ix_plagis': [690, 31.7, 14.8],
  'spitfire_ix_usa': [690, 31.7, 14.8],
  'spitfire_ix_ussr': [690, 31.7, 14.8],
  'spitfire_lf_mk9c_cw_greece': [688, 31.8, 14.6],
  'spitfire_lf_mk9e_iaf': [688, 31.7, 14.6],
  'spitfire_lf_mk9e_weisman': [690, 31.7, 14.8],
  'welkin_fmk1': [659, 17.3, 18.7],
  'yak-3': [654, 21.3, 17.4],
  'yak-3_eremin': [655, 21.3, 17.4],
  'yak-3_france': [654, 21.3, 17.4],
  'yak-3_vk107': [719, 23.6, 18.9],
  'yak-3p': [643, 21.1, 17.5],
  'yak-3t': [646, 21.1, 18.9],
  'yak-9u': [675, 18.8, 19.1],
}

const hasBetterFuel = (unit) => Object.entries(unit.modifications ?? {}).some(([k, m]) => /^ussr_fuel_b|octan/.test(k) && m.invertEnableLogic !== true)

const CLASS = { exp_fighter: 'fighter', exp_assault: 'attacker', exp_bomber: 'bomber', exp_helicopter: 'helicopter' }
const aircraft = []
for (const [country, tree] of Object.entries(shop)) {
  const nation = country.replace('country_', '')
  for (const [rawId, entry] of [...shopUnits(tree.aviation ?? {}), ...shopUnits(tree.helicopters ?? {})]) {
    const id = rawId.toLowerCase()
    const cost = wpcost.get(id)
    const why = copyReason(id, cost)
    if (why) { (report.excluded[why] ??= []).push(id); continue }
    const card = unitTags.get(id).Shop
    const unit = blk(`flightmodels/${id}`)
    const fm = airframe(unit, id)
    const cls = CLASS[cost.unitClass]
    const heli = cls === 'helicopter'
    const jet = !heli && fm.engines.length > 0 && fm.engines.every((e) => e === 'Jet' || e === 'Rocket')
    const fuel = BETTER_FUEL[id]
    if (hasBetterFuel(unit) !== !!fuel) (report.checkFuel ??= []).push(id)
    const v = {
      id,
      name: unitNames.get(`${rawId}_shop`) || unitNames.get(`${id}_shop`) || unitNames.get(`${id}_1`) || unitNames.get(`${id}_0`) || id,
      nation,
      br: { ab: battleRating(cost.economicRankArcade), rb: battleRating(cost.economicRankHistorical), sb: battleRating(cost.economicRankSimulation) },
      cls, jet,
      speed: [fuel?.[0] ?? round(card.maxSpeed * 3.6), round(card.maxSpeedAlt)],
      climb: fuel?.[1] ?? round(card.climbSpeed, 1),
    }
    if (cost.costGold > 0 || cost.gift || entry.gift || entry.marketplaceItemdefId) v.premium = true
    v.ceiling = round(card.maxAltitude)
    if (cost.crewTotalCount ?? fm.crew) v.crew = fm.crew ?? cost.crewTotalCount
    v.massT = round(fm.full / 1000, 2)
    // The stat card of a helicopter holds placeholders for these.
    if (!heli) {
      v.turn = fuel?.[2] ?? round(card.turnTime, 1)
      if (fm.wing > 0) v.wingLoading = round(fm.full / fm.wing)
      if (jet && fm.thrust > 0) v.thrustToWeight = round(fm.thrust / fm.full, 2)
      if (fm.vne.length) v.rip = round(Math.max(...fm.vne))
      if (fm.g && fm.g[1] <= 40) v.gLimit = fm.g // the O3U-1 has a placeholder of 199,820 G
    }
    const g = guns(unit)
    v.guns = g.guns
    v.aam = missiles(unit)
    const f = flares(unit)
    if (f) v.flares = f
    if (hasRadar(unit)) v.radar = true
    const stock = Object.values(cost.weapons ?? {})[0]
    const turret = v.guns.some((x) => x.name.endsWith('(turret)'))
    const load = unit.WeaponSlots?.maxloadMass ?? Math.max(0, ...Object.values(cost.weapons ?? {}).map((w) => w.totalBombRocketMass ?? 0))
    v.x = { load: round(load), turrets: v.guns.reduce((s, x) => s + (x.name.endsWith('(turret)') ? x.count : 0), 0), rank: entry.rank, forward: fm.vne.length > 1 ? round(fm.vne[0]) : 0, seconds: g.seconds, burst: turret ? 0 : stock?.mass_per_sec ?? 0 }
    aircraft.push(v)
  }
}

// Same short name twice in one nation: use the long names, else say what sets them apart.
for (const group of Map.groupBy(aircraft, (v) => `${v.nation}|${v.name}`).values()) {
  if (group.length < 2) continue
  const long = group.map((v) => unitNames.get(`${v.id}_0`))
  if (new Set(long).size === group.length && long.every(Boolean)) group.forEach((v, i) => (v.name = long[i]))
  else group.slice(1).forEach((v) => (v.name += v.premium ? ' (premium)' : ` (rank ${v.x.rank})`))
}

// ---------------------------------------------------------------- compared with its rivals

/** Rivals: same class and same propulsion within 1.0 realistic battle rating. Under 10 of them: any class of that propulsion. */
const kind = (v) => (v.cls === 'helicopter' ? 'helicopters' : v.jet ? 'jets' : 'propeller aircraft')
function rivals(v) {
  const near = aircraft.filter((o) => o !== v && kind(o) === kind(v) && Math.abs(o.br.rb - v.br.rb) < 1.05)
  const same = near.filter((o) => o.cls === v.cls)
  return same.length >= 10 ? same : near
}

const n = (x) => x.toLocaleString('en-GB')
// value, whether more is better, text when it leads, text when it trails. The text ends before the comparison.
const METRICS = [
  ['turn', (v) => v.turn, -1, (v) => `Full turn in ${v.turn} s, quicker than`, (v) => `Full turn takes ${v.turn} s, slower than`],
  ['climb', (v) => v.climb, 1, (v) => `Climbs at ${v.climb} m/s, faster than`, (v) => `Climbs at ${v.climb} m/s, slower than`],
  ['speed', (v) => v.speed[0], 1, (v) => `Reaches ${n(v.speed[0])} km/h, faster than`, (v) => `Tops out at ${n(v.speed[0])} km/h, slower than`],
  ['thrust', (v) => v.thrustToWeight, 1, (v) => `Thrust-to-weight of ${v.thrustToWeight}, above`, (v) => `Thrust-to-weight of ${v.thrustToWeight}, below`],
  ['rip', (v) => v.rip, 1, (v) => `Airframe holds to ${n(v.rip)} km/h, higher than`, (v) => `Airframe breaks at ${n(v.rip)} km/h, earlier than`],
  ['g', (v) => v.gLimit?.[1], 1, (v) => `Wings take about ${v.gLimit[1]} G, more than`, (v) => `Wings break at about ${v.gLimit[1]} G, sooner than`],
  ['burst', (v) => v.x.burst || undefined, 1, (v) => `Guns throw ${round(v.x.burst, 1)} kg a second, more than`, (v) => `Guns throw ${round(v.x.burst, 1)} kg a second, less than`],
  ['seconds', (v) => v.x.seconds || undefined, 1, (v) => `Guns fire for ${round(v.x.seconds)} s, longer than`, (v) => `Guns run dry after ${round(v.x.seconds)} s, sooner than`],
  ['load', (v) => (v.cls === 'bomber' || v.cls === 'attacker' ? v.x.load || undefined : undefined), 1, (v) => `Lifts ${n(v.x.load)} kg of weapons, more than`, (v) => `Lifts ${n(v.x.load)} kg of weapons, less than`],
  ['turrets', (v) => (v.cls === 'bomber' ? v.x.turrets : undefined), 1, (v) => `${v.x.turrets} turret guns cover you, more than`, (v) => `${v.x.turrets || 'No'} turret gun${v.x.turrets === 1 ? '' : 's'}, fewer than`],
  ['flares', (v) => v.flares, 1, (v) => `Carries ${v.flares} flares or chaff, more than`, (v) => `Carries ${v.flares} flares or chaff, fewer than`],
]
const LEAD = 0.8
const has = (g) => (v) => v.aam.some((m) => m.guidance === g)

function judge(v) {
  const set = rivals(v)
  const pct = (x) => (x === 1 ? 'all rivals' : `${Math.floor(x * 100)}% of rivals`)
  const share = (f) => set.filter(f).length / set.length
  const up = []
  const down = []
  const lead = {}
  for (const [key, get, sign, good, bad] of METRICS) {
    const mine = get(v)
    const others = set.map(get).filter((x) => x !== undefined)
    if (mine === undefined || others.length < 5) continue
    const beats = others.filter((x) => (mine - x) * sign > 0).length / others.length
    const loses = others.filter((x) => (x - mine) * sign > 0).length / others.length
    lead[key] = beats
    up.push([beats, `${good(v)} ${pct(beats)}`])
    down.push([loses, `${bad(v)} ${pct(loses)}`])
  }
  const best = (g) => v.aam.filter((m) => m.guidance === g).sort((a, b) => (b.rangeKm ?? 0) - (a.rangeKm ?? 0) || (b.g ?? 0) - (a.g ?? 0))[0]
  const rare = (f, text) => { const s = share(f); if (s <= 1 - LEAD) up.push([1 - s, `${text}. ${s < 0.01 ? 'None of its rivals' : `Only ${pct(s)}`} can do that`]) }
  if (best('arh')) rare(has('arh'), `${best('arh').name} guides itself with its own radar, so you can turn away early`)
  else if (best('ir-all')) rare((o) => has('ir-all')(o) || has('arh')(o), `${best('ir-all').name} can lock from any side, nose-on included`)
  const lacks = (f, text) => { const s = share(f); if (!f(v) && s >= 0.5) down.push([Math.max(s, LEAD), `${text}, while ${pct(s)} have`]) }
  lacks((o) => o.aam.length > 0, 'No air-to-air missiles')
  lacks((o) => o.flares > 0, 'No flares against heat-seeking missiles')
  if (v.jet) lacks((o) => o.radar, 'No search radar')
  if (v.x.forward) down.push([LEAD, `With the wings forward the airframe breaks at ${n(v.x.forward)} km/h indicated. Sweep them before you dive`])
  const pick = (a) => {
    a.sort((p, q) => q[0] - p[0])
    const clear = a.filter(([s]) => s >= LEAD)
    // Fewer than two stand out: fill up with what still beats, or trails, two rivals in three. Average aircraft may have none.
    return (clear.length >= 2 ? clear.slice(0, 2) : a.filter(([s]) => s >= 0.65).slice(0, 2)).map(([, t]) => t)
  }
  v.strengths = pick(up)
  v.weaknesses = pick(down)
  v.style = style(v, lead)
}

/** Missiles beyond 25 km with a radar to use them come first. Otherwise the number it leads its rivals in decides. */
function style(v, lead) {
  if (v.cls === 'helicopter') return 'hover'
  if (v.cls === 'bomber') return 'bomb'
  if (v.cls === 'attacker') return 'strike'
  if (v.radar && v.aam.some((m) => (m.guidance === 'arh' || m.guidance === 'sarh') && m.rangeKm >= 25)) return 'missile'
  const { turn = 0, climb = 0, speed = 0 } = lead
  if (turn >= 0.6 && turn >= speed && turn >= climb - 0.25) return 'turn'
  if (turn < 0.25 && speed >= 0.5) return 'boom-and-zoom'
  if (climb >= speed && climb >= turn - 0.25) return 'energy'
  return speed >= turn ? 'boom-and-zoom' : 'turn'
}

aircraft.forEach(judge)
aircraft.sort((a, b) => (a.id < b.id ? -1 : 1))
if (process.argv[3]) {
  const plain = (x) => (x instanceof Set ? [...x] : x)
  fs.writeFileSync(process.argv[3], JSON.stringify({ ...Object.fromEntries(Object.entries(report).map(([k, v]) => [k, plain(v)])), extra: Object.fromEntries(aircraft.map((v) => [v.id, v.x])) }, null, 1))
}
for (const v of aircraft) delete v.x

const json = JSON.stringify(aircraft)
fs.mkdirSync(out, { recursive: true })
const target = path.join(out, 'aircraft.json')
fs.writeFileSync(`${target}.tmp`, json)
fs.renameSync(`${target}.tmp`, target)
const tally = (f) => Object.fromEntries([...Map.groupBy(aircraft, f)].map(([k, v]) => [k, v.length]))
console.log(`${aircraft.length} aircraft, ${aircraft.filter((v) => v.jet).length} jets, ${Math.round(Buffer.byteLength(json) / 1000)} KB`)
console.log(tally((v) => v.nation), tally((v) => v.cls), tally((v) => v.style))
console.log('excluded', report.excluded, 'without a name', [...report.noName], 'missing files', [...(report.missingFiles ?? [])])
