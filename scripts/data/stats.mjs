// Builds public/data/tank-stats.json and public/data/armour.json from a War Thunder datamine checkout.
// Run scripts/data/build.mjs first: this reads its vehicles.json and weapons.json.
// Usage: node scripts/data/stats.mjs <datamine folder> [report.json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const src = process.argv[2]
if (!src) throw new Error('usage: node scripts/data/stats.mjs <datamine folder> [report.json]')
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/data')
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(src, p), 'utf8'))
const lowerKeys = (o) => new Map(Object.entries(o).map(([k, v]) => [k.toLowerCase(), v]))
const list = (x) => (x == null ? [] : Array.isArray(x) ? x : [x])
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined)
const round = (x, d = 0) => (x === undefined ? undefined : Number(x.toFixed(d)))
/** One decimal. Callers pass single precision, as the card does: 0.65 becomes 0.6, 6.25 becomes 6.3. */
const tenth = (x) => Math.round(x * 10) / 10
const mean = (x) => (Array.isArray(x) ? x.reduce((a, b) => a + b, 0) / x.length : x)
const median = (xs) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : undefined)

const vehicles = JSON.parse(fs.readFileSync(path.join(out, 'vehicles.json'), 'utf8'))
const weapons = new Map(JSON.parse(fs.readFileSync(path.join(out, 'weapons.json'), 'utf8')).map((w) => [w.id, w]))
const wpcost = lowerKeys(readJson('char.vromfs.bin_u/config/wpcost.blkx'))
const unitTags = lowerKeys(readJson('char.vromfs.bin_u/config/unittags.blkx'))
const armourClasses = readJson('aces.vromfs.bin_u/gamedata/damage_model/armor_classes.blkx')

const weaponCache = new Map()
function weaponFile(blk) {
  const key = blk.toLowerCase().replace(/\.blk$/, '').split('/').slice(-2).join('/')
  if (!weaponCache.has(key)) {
    const p = `aces.vromfs.bin_u/gamedata/weapons/${key}.blkx`
    weaponCache.set(key, fs.existsSync(path.join(src, p)) ? readJson(p) : {})
  }
  return { id: key.split('/').at(-1), alt: key.replace('/', '-'), raw: weaponCache.get(key) }
}

// ---------------------------------------------------------------- card values

const modEffects = (unit) => Object.values(unit.modifications ?? {}).map((m) => m?.effects).filter(Boolean)

/** Top speed in the highest gear at full engine speed, km/h. Gives the card value. */
function topSpeed(engine, m, ratio) {
  if (!ratio || !m.mainGearRatio || !m.sideGearRatio) return undefined
  return Math.round((engine.maxRPM / 60 / (m.mainGearRatio * m.sideGearRatio * ratio)) * 2 * Math.PI * m.driveGearRadius * 3.6)
}

function mountsOf(unit) {
  const all = [...list(unit.commonWeapons?.Weapon)]
  for (const e of modEffects(unit)) all.push(...list(e.commonWeapons?.Weapon))
  return all.filter((m) => m.blk && !m.dummy && !/dummy_weapon/i.test(m.blk))
}

/** Aced and stock crew reload. Stock is 1.3 times aced, except that an autoloader does not depend on the crew. */
function reloadOf(kind, mount, raw, cost) {
  const auto = !!(mount.autoLoader || cost.primaryWeaponAutoLoader)
  const freq = num(mount.shotFreq) ?? num(raw.shotFreq)
  const clip = raw.bulletsCartridge > 1
  // Everything it carries sits in the launcher: nothing to reload from.
  if (clip && raw.bulletsCartridge >= mount.bullets) return undefined
  const belt = clip || kind !== 'cannon' ? num(mount.reloadTime) ?? num(raw.reloadTime) : undefined
  const s = belt ?? (clip ? undefined : freq && 1 / freq)
  if (!(s > 0)) return undefined
  return [tenth(auto ? Math.fround(s) : Math.fround(s) * Math.fround(1.3)), tenth(Math.fround(s))]
}

function cardStats(v, unit) {
  const cost = wpcost.get(v.id)
  const phys = unit.VehiclePhys
  const mods = modEffects(unit)
  const s = { crew: num(cost.crewTotalCount) }
  // The card counts every modification as fitted, so add-on armour and dozer blades weigh in.
  // Mods with inverted logic act only while they are missing.
  const added = Object.values(unit.modifications ?? {}).reduce((a, m) => a + (m?.invertEnableLogic ? 0 : num(m?.effects?.changeMass) ?? 0), 0)
  s.massT = Math.round((phys.Mass.Empty + phys.Mass.Fuel + added) / 100) / 10
  const engine = Object.assign({}, phys.engine, ...mods.map((e) => e.engine).filter(isObj))
  s.powerHp = Math.round(engine.horsePowers)
  const ratios = list(phys.mechanics?.gearRatios?.ratio)
  s.speed = topSpeed(engine, phys.mechanics, Math.min(...ratios.filter((r) => r > 0)))
  const back = ratios.filter((r) => r < 0)
  if (back.length) s.reverse = topSpeed(engine, phys.mechanics, Math.min(...back.map((r) => -r)))

  const mounts = mountsOf(unit)
  const main = v.guns.find((g) => g.role === 'main')
  const own = mounts.filter((m) => { const w = weaponFile(m.blk); return w.id === main.weapon || w.alt === main.weapon })
  const mount = own[0]
  const extra = {}
  if (mount) {
    const { raw } = weaponFile(mount.blk)
    s.reload = reloadOf(weapons.get(main.weapon).kind, mount, raw, cost)
    // The base mounts only: a modification lists them a second time.
    const name = (m) => weapons.get(weaponFile(m.blk).id)?.name
    const base = list(unit.commonWeapons?.Weapon).filter((m) => m.blk && !m.dummy && (m.blk.toLowerCase() === mount.blk.toLowerCase() || (name(m) && name(m) === name(mount) && /^gunner\d$/.test(m.trigger) && m.triggerGroup === mount.triggerGroup)))
    const rounds = (base.length ? base : [mount]).reduce((a, m) => a + (num(m.bullets) ?? 0), 0)
    if (rounds > 0) s.ammo = rounds
    if (mount.speedYaw > 0) s.turretTraverse = round(mount.speedYaw, 1)
    if (mount.speedPitch > 0) s.gunVertical = round(mount.speedPitch, 1)
    const st = mount.gunStabilizer
    s.stabilizer = st?.hasHorizontal ? 'both' : st?.hasVertical ? 'vertical' : 'none'
    extra.yaw = list(mount.limits?.yaw)
  }
  s.thermal = mods.some((e) => e.nightVision && (e.nightVision.gunnerThermal || e.nightVision.commanderViewThermal)) || !!(unit.nightVision?.gunnerThermal || unit.nightVision?.commanderViewThermal)
  s.smoke = mounts.some((m) => m.triggerGroup === 'smoke') || unit.smokeScreenActivateTime !== undefined || !!unit.modifications?.tank_engine_smoke_screen_system
  return [s, extra]
}

// ---------------------------------------------------------------- armour

/** Every damage part with the values it inherits from its group and its armour class. */
function damageParts(unit) {
  const parts = new Map()
  const KEYS = ['armorThickness', 'armorClass', 'genericArmorQuality', 'cumulativeArmorQuality', 'armorQuality', 'kineticProtectionEquivalent', 'cumulativeProtectionEquivalent']
  const walk = (node, inherited, group) => {
    const own = { ...inherited }
    for (const k of KEYS) if (node[k] !== undefined) own[k] = node[k]
    for (const [k, v] of Object.entries(node)) {
      if (!isObj(v)) continue
      if (!/_dm$/.test(k)) { walk(v, own, k); continue }
      const p = { ...own, group }
      for (const q of KEYS) if (v[q] !== undefined) p[q] = v[q]
      const c = armourClasses[p.armorClass] ?? {}
      const quality = p.armorQuality ?? c.armorQuality ?? 1
      const part = {
        id: k.slice(0, -3), group, cls: p.armorClass, mm: num(p.armorThickness) ?? 0,
        ke: p.genericArmorQuality ?? c.genericArmorQuality ?? quality,
        ce: p.cumulativeArmorQuality ?? c.cumulativeArmorQuality ?? quality,
        eqKe: p.kineticProtectionEquivalent, eqCe: p.cumulativeProtectionEquivalent,
      }
      if (!parts.has(part.id) || (group === 'turret' && /^turret/.test(k)) || (group === 'hull' && /^(body|superstructure)/.test(k))) parts.set(part.id, part)
    }
  }
  walk(unit.DamageParts ?? {}, {}, '')
  return parts
}

/** Composite filling: named so in the file, or a material that treats the two kinds of round differently or stops far less than steel. */
const isFilling = (p) => /^composite_armor/.test(p.id) || p.ke < 0.74 || Math.abs(p.ce - p.ke) > 0.05
const isAir = (p) => p.ke < 0.06 && p.ce < 0.15
/** A single plate. Protection is given only where the material is not plain armour steel. */
function plate(part, mm = part?.mm) {
  if (!part || !(mm >= 1)) return undefined
  const p = { mm: round(mm, 1) }
  if (Math.abs(part.ke - 1) > 0.1 || Math.abs(part.ce - 1) > 0.1) Object.assign(p, { ke: Math.round(mm * part.ke), ce: Math.round(mm * part.ce) })
  return p
}

/**
 * The layered packs of the game's own X-ray list: mm is all layers together without air gaps, ke and ce what the layers stop.
 * unknown marks a pack with a thick layer that states no protection (the game keeps it in the 3D model).
 */
function packsOf(unit, parts) {
  const packs = []
  for (const [key, v] of Object.entries(unit.xray_viewer_data ?? {})) {
    for (const e of Array.isArray(v) || v.xrayDmPart ? list(v) : Object.values(v)) {
      const named = list(e?.armorArrayText?.layer)
      const layers = named.map((l) => {
        const part = parts.get(String(l.dmPart).replace(/_dm$/, ''))
        return part && { part, mm: mean(l.xrayTextThickness) ?? part.mm }
      }).filter((l) => l && l.mm >= 1)
      if (!layers.some((l) => isFilling(l.part) && l.mm >= (layers.length < 2 ? 100 : 15))) continue
      const sum = (f) => layers.reduce((a, l) => a + f(l), 0)
      packs.push({
        order: packs.length, key, id: String(e.xrayDmPart), ids: layers.map((l) => l.part.id),
        unknown: named.some((l) => !parts.has(String(l.dmPart).replace(/_dm$/, ''))) || layers.some((l) => l.mm >= 100 && l.part.ke < 0.01),
        plate: { mm: round(sum((l) => (isAir(l.part) && l.part.ke > 0 ? 0 : l.mm)), 1), ke: Math.round(sum((l) => l.mm * l.part.ke)), ce: Math.round(sum((l) => l.mm * l.part.ce)) },
      })
    }
  }
  return packs
}

/**
 * One plate per zone, the one a player aims at:
 * - front: the composite pack of the hull or turret when the game lists one, otherwise the plate on the vehicle card;
 * - sides and rear: the plate on the vehicle card, or a listed turret side pack;
 * - lower hull: the body front plate, unless it is a thin floor edge or a nose beam (under 0.4 or over 2 times the card's front);
 * - mantlet: the gun mask;
 * - roof: the turret top, or the top of the superstructure on a vehicle without a turret.
 */
function armourOf(unit, card) {
  const parts = damageParts(unit)
  const all = [...parts.values()]
  const packs = packsOf(unit, parts)
  const a = {}, unknown = []
  const put = (zone, p, other) => {
    if (p?.unknown) unknown.push(zone)
    else a[zone] = p ? { ...p.plate } : other
  }
  /** The card thickness with the material of the part that has it, or the plain part when the card is empty. */
  const cardPlate = (mm, ids, like) => {
    const named = ids.map((id) => parts.get(id)).filter((p) => p?.mm >= 1)
    if (!(mm >= 1)) return plate([...named].sort((x, y) => y.mm - x.mm)[0])
    const same = [...named, ...all.filter((p) => like.test(p.id))].find((p) => Math.abs(p.mm - mm) < 1.01 && p.ke > 0.05 && p.ce > 0.05)
    return plate(same ?? named[0] ?? { ke: 1, ce: 1 }, same ? same.mm : mm)
  }
  // A pack the game can state comes before one it cannot.
  const known = (ps) => [...ps].sort((x, y) => x.unknown - y.unknown)
  const hull = known(packs.filter((p) => /composite_armor_hull/.test(p.id) && !/Side|Back/.test(p.key)))
  const turret = known(packs.filter((p) => /composite_armor_turret/.test(p.id) && !/Side|Back/.test(p.key) && !/^gun_mask/.test(p.ids[0])))
  const strongest = (ps) => [...ps].sort((x, y) => y.plate.ke - x.plate.ke)[0]

  put('hullFront', hull.find((p) => p.ids.some((x) => /^(superstructure|body)_front$/.test(x))) ?? hull[0], cardPlate(card.hull[0], ['superstructure_front', 'body_front'], /_front$/))
  a.hullSide = cardPlate(card.hull[1], ['superstructure_side', 'body_side'], /_side$/)
  a.hullRear = cardPlate(card.hull[2], ['superstructure_back', 'body_back'], /_back$/)
  const lower = parts.get('body_front')
  if (lower && parts.get('superstructure_front')?.mm >= 1 && lower.mm >= 0.4 * (card.hull[0] || lower.mm) && lower.mm <= 2 * (card.hull[0] || lower.mm) && !hull.some((p) => p.ids.includes('body_front'))) a.hullLower = plate(lower)

  if (card.turret.some((x) => x > 0) || turret.length || card.unknown) {
    // Named front packs first, then the first thick pack built on a front plate, then any thick pack. Thin ones are inner screens.
    const thick = turret.filter((p) => p.plate.mm >= 150)
    put('turretFront', strongest(thick.filter((p) => /TurretFront/.test(p.key))) ?? thick.sort((x, y) => x.order - y.order).find((p) => p.ids.some((x) => /_front$/.test(x))) ?? known(thick)[0], cardPlate(card.turret[0], ['turret_front'], /_front$/))
    a.turretSide = strongest(packs.filter((p) => /TurretSide[RL]?$/.test(p.key) && !p.unknown))?.plate ?? cardPlate(card.turret[1], ['turret_side'], /_side$/)
    a.turretRear = cardPlate(card.turret[2], ['turret_back'], /_back$/)
    a.roof = plate(parts.get('turret_top'))
    // On a few tanks the part named top is a front block.
    if (a.roof?.mm > 100) delete a.roof
  } else a.roof = plate(parts.get('superstructure_top'))

  const mask = packs.find((p) => /^gun_mask/.test(p.ids[0]))
  if (mask) put('mantlet', mask)
  else if (!turret.length) {
    const masks = all.filter((p) => /^gun_mask(_\d+)?$/.test(p.id) && p.mm >= 1)
    const front = card.turret[0] || card.hull[0]
    const plain = parts.get('gun_mask')
    // Several numbered masks are shields, trunnions and thin covers: take the one nearest to the turret front.
    a.mantlet = plate(plain && front && plain.mm >= 0.7 * front && plain.mm <= 2 * front ? plain : masks.sort((x, y) => Math.abs(x.mm - front) - Math.abs(y.mm - front))[0])
  }

  // Explosive reactive armour: the group name says where it sits. A group that names no direction is on the front.
  const groups = Map.groupBy([...parts.values()].filter((p) => /^ex_era_/.test(p.id)), (p) => p.group)
  const era = {}
  for (const [g, ps] of groups) {
    const p = ps[0]
    const ke = Math.round(p.eqKe ?? p.mm * p.ke), ce = Math.round(p.eqCe ?? p.mm * p.ce)
    if (!(ce > 0)) continue
    const where = /side|canvas|bag|box/.test(g) ? 'Side' : /top|roof/.test(g) ? 'Top' : 'Front'
    for (const body of ['hull', 'turret']) {
      const n = ps.filter((x) => x.id.startsWith(`ex_era_${body}`)).length
      const zone = where === 'Top' ? (body === 'turret' ? 'roof' : undefined) : body + where
      if (n && zone && !(era[zone]?.n >= n)) era[zone] = { n, ke, ce }
    }
  }
  for (const [zone, e] of Object.entries(era)) if (a[zone]) a[zone].era = { ke: e.ke, ce: e.ce }
  // Thick composite blocks that no pack covers: the front is more than its card plate, by an amount the files do not state.
  for (const [zone, body, found] of [['hullFront', 'hull', hull.length], ['turretFront', 'turret', turret.some((p) => p.plate.mm >= 150)]]) {
    if (a[zone] && !found && all.some((p) => p.id.startsWith(`composite_armor_${body}`) && p.mm >= 100 && isFilling(p) && !isAir(p) && p.ke >= 0.05)) { delete a[zone]; unknown.push(zone) }
  }
  return [Object.fromEntries(Object.entries(a).filter(([, p]) => p)), unknown]
}

/** Hull and turret on the card: the game's own entry, or, when it has none, the plain damage parts. */
function cardArmour(v, unit) {
  const shop = unitTags.get(v.id)?.Shop ?? {}
  const parts = damageParts(unit)
  const mm = (id, group) => (parts.get(id)?.group === group ? parts.get(id).mm : 0)
  // A side the group does not name takes the value of its neighbour, as the card does.
  const fill = ([f, s, b]) => [f || s || b, s || f || b, b || s || f]
  const hull = shop.armorThicknessHull ?? fill(['front', 'side', 'back'].map((s) => Math.max(mm(`body_${s}`, 'hull'), mm(`superstructure_${s}`, 'hull'))))
  const turret = shop.armorThicknessTurret ?? fill(['front', 'side', 'back'].map((s) => mm(`turret_${s}`, 'turret')))
  return { hull: hull.map(Math.floor), turret: turret.map(Math.floor) }
}

// ---------------------------------------------------------------- shells

const penAt = (s, d) => {
  if (!s.pen) return undefined
  let last = s.pen[0]
  for (const p of s.pen) {
    if (p[0] >= d) return p[0] === last[0] ? p[1] : last[1] + ((p[1] - last[1]) * (d - last[0])) / (p[0] - last[0])
    last = p
  }
  return last[1]
}
const CHEMICAL = ['HEAT', 'HEATFS', 'ATGM', 'HESH', 'HE']
/** Which round to load first when several go through: filler or a heavy core hurts more behind the plate than a thin core. */
const ORDER = ['APHE', 'AP', 'APFSDS', 'HEATFS', 'APDS', 'APCR', 'HEAT']
/** Plates lean back, and the lean is not in the files. A round counts as safe with half as much again as the flat plate. */
const MARGIN = 1.5
const needOf = (p, kind) => (p ? (CHEMICAL.includes(kind) ? p.ce : p.ke) ?? p.mm : undefined)
const frontNeed = (a, kind) => Math.max(...[a.hullFront, a.turretFront].map((p) => needOf(p, kind) ?? 0))

function mainRound(shells, need) {
  const rate = (s) => ({ s, p5: penAt(s, 500), p10: penAt(s, 1000), n: need(s.kind) })
  const direct = shells.filter((s) => s.pen && !s.guided && ORDER.includes(s.kind)).map(rate)
  const safe = direct.filter((r) => r.p5 >= MARGIN * r.n && r.p10 >= r.n)
  const best = safe.sort((a, b) => ORDER.indexOf(a.s.kind) - ORDER.indexOf(b.s.kind) || b.p5 - a.p5)[0]
    ?? direct.sort((a, b) => b.p5 / b.n - a.p5 / a.n)[0]
    ?? shells.filter((s) => s.pen && s.kind === 'ATGM').map(rate).sort((a, b) => b.p5 - a.p5)[0]
    ?? shells.filter((s) => s.pen && ['HESH', 'HE', 'ROCKET'].includes(s.kind)).map(rate).sort((a, b) => b.p5 - a.p5)[0]
  return best && { ...best, safe: best.p5 >= MARGIN * best.n && best.p10 >= best.n }
}
const kg = (m) => (m >= 1 ? `${round(m, 1)} kg` : `${Math.max(1, Math.round(m * 1000))} g`)

function bestShells(v, need) {
  const best = []
  v.guns.forEach((g, gun) => {
    const w = weapons.get(g.weapon)
    const shells = w.shells.filter((s) => g.shells.includes(s.id))
    const big = w.kind !== 'machinegun' || g.role === 'main'
    const main = big ? mainRound(shells, need) : undefined
    if (main) {
      const { s, p5, p10, n, safe } = main
      const a = Math.round(p5), b = Math.round(p10), front = Math.round(n)
      const hit = `Goes through ${a} mm ${a === b ? 'at any range' : `at 500 m (${b} mm at 1000 m)`}`
      const verdict = safe ? `well over the ${front} mm a typical front stops at this rating${s.explosiveMass && s.kind === 'APHE' ? `, and ${kg(s.explosiveMass)} of filler bursts inside` : ''}`
        : a === front ? `about the same as the ${front} mm a typical front stops at this rating, so aim for weak spots and sides`
        : p5 >= n ? `just over the ${front} mm a typical front stops at this rating, so slope can still beat it`
        : `less than the ${front} mm a typical front stops at this rating, so aim for weak spots and sides`
      best.push({ gun, shell: s.id, use: 'main', why: `${hit}, ${verdict}.` })
    }
    if (big) {
      const soft = ['HE', 'HESH', 'HEATFS'].map((k) => shells.filter((s) => s.kind === k && s.explosiveMass && !s.guided).sort((a, b) => b.explosiveMass - a.explosiveMass)[0]).find(Boolean)
      if (soft && soft !== main?.s) best.push({ gun, shell: soft.id, use: 'soft', why: `Carries ${kg(soft.explosiveMass)} of explosive, the most of this gun's ${soft.kind === 'HE' ? 'high-explosive rounds' : 'rounds for open and thin-skinned targets'}.` })
    }
    const up = Math.round(g.pitch[1])
    const sam = shells.filter((s) => /^(sam|aam)/.test(s.rawType)).sort((a, b) => (b.maxDistance ?? 0) - (a.maxDistance ?? 0))[0]
    if (sam) best.push({ gun, shell: sam.id, use: 'aircraft', why: `A guided anti-air missile${sam.explosiveMass ? ` with ${kg(sam.explosiveMass)} of explosive` : ''}.` })
    else if ((w.kind === 'autocannon' || w.kind === 'machinegun') && up >= 40 && shells[0].caliber > 0.0125) {
      const fuse = shells.filter((s) => /proximity|_vt|ahead/i.test(s.rawType))
      const pool = fuse.length ? fuse : shells
      const s = [...pool].sort((a, b) => (b.explosiveMass ?? 0) - (a.explosiveMass ?? 0) || b.v0 - a.v0)[0]
      const what = fuse.length ? 'It bursts near the target' : s.explosiveMass ? `It carries ${kg(s.explosiveMass)} of explosive` : `It leaves the barrel at ${Math.round(s.v0)} m/s`
      best.push({ gun, shell: s.id, use: 'aircraft', why: `${what}, and the gun raises to ${up} degrees.` })
    }
  })
  return best
}

// ---------------------------------------------------------------- comparison, role, strengths and weaknesses

const rows = vehicles.map((v) => {
  const unit = readJson(`aces.vromfs.bin_u/gamedata/units/tankmodels/${v.id}.blkx`)
  const [stats, extra] = cardStats(v, unit)
  const card = cardArmour(v, unit)
  if (card.hull.some((x) => x > 0)) stats.hull = card.hull
  if (card.turret.some((x) => x > 0)) stats.turret = card.turret
  const main = v.guns.find((g) => g.role === 'main')
  // An all-zero card entry means the game shows none, not that there is no turret.
  const shown = unitTags.get(v.id)?.Shop?.armorThicknessTurret
  const [zones, unknown] = armourOf(unit, { ...card, unknown: !shown?.every((x) => x === 0) && !stats.turret })
  return { v, stats, armour: zones, unknown, main, weapon: weapons.get(main.weapon), yaw: extra.yaw }
})

for (const r of rows) {
  r.peers = rows.filter((o) => o !== r && !o.v.rare && Math.abs(o.v.br.rb - r.v.br.rb) <= 1.001)
  const targets = r.peers.filter((o) => o.v.cls !== 'spaa')
  const typical = (kind) => median(targets.map((o) => frontNeed(o.armour, kind)).filter((x) => x > 0)) ?? 1
  const ke = typical('AP'), ce = typical('HEAT')
  r.need = (kind) => (CHEMICAL.includes(kind) ? ce : ke)
  r.best = bestShells(r.v, r.need)
  const pick = r.best.find((b) => b.use === 'main' && b.gun === r.v.guns.indexOf(r.main))
  r.round = pick && r.weapon.shells.find((s) => s.id === pick.shell)
}

const span = (r) => (r.yaw?.length === 2 ? r.yaw[1] - r.yaw[0] : undefined)
/** Launchers turn the missile, not the barrel, so a narrow mount says nothing about them. */
const launcher = (r) => ['atgm', 'rocket', 'other'].includes(r.weapon.kind)
const fixed = (r) => !launcher(r) && span(r) !== undefined && span(r) < 90
const METRICS = {
  speed: { of: (r) => r.stats.speed, text: (x) => `Top speed of ${x} km/h` },
  reverse: { of: (r) => r.stats.reverse, text: (x) => `Reverses at ${x} km/h` },
  power: { of: (r) => round(r.stats.powerHp / r.stats.massT, 1), text: (x) => `${x} hp per tonne to accelerate with` },
  reload: { of: (r) => (r.weapon.kind === 'cannon' && r.stats.reload ? -r.stats.reload[1] : undefined), text: (x) => `Reloads in ${-x} s with an aced crew` },
  traverse: { of: (r) => (fixed(r) ? undefined : r.stats.turretTraverse), text: (x) => `Turret turns ${x} degrees per second` },
  missiles: { of: (r) => (launcher(r) ? r.stats.ammo : undefined), text: (x) => `Carries ${x} rounds for its launcher` },
  depression: { of: (r) => (launcher(r) ? undefined : -r.main.pitch[0]), text: (x) => (x > 0 ? `Gun lowers ${x} degrees below level` : x === 0 ? 'Gun cannot lower below level' : `Gun cannot lower past ${-x} degrees above level`) },
  pen: { of: (r) => (r.round?.pen ? Math.round(penAt(r.round, 500)) : undefined), text: (x) => `Main round goes through ${x} mm at 500 m` },
  velocity: { of: (r) => (r.round && !r.round.rocket ? Math.round(r.round.v0) : undefined), text: (x) => `Main round leaves at ${x} m/s` },
  hull: { of: (r) => needOf(r.armour.hullFront, 'AP'), text: (x) => `Hull front stops ${Math.round(x)} mm of kinetic penetration before slope` },
  turret: { of: (r) => needOf(r.armour.turretFront, 'AP'), text: (x) => `Turret front stops ${Math.round(x)} mm of kinetic penetration before slope` },
  crew: { of: (r) => r.stats.crew, text: (x) => `Crew of ${x}` },
}
for (const [k, m] of Object.entries(METRICS)) for (const r of rows) (r.m ??= {})[k] = m.of(r)
/** Share of peers, 0 to 1, that are at least as good (up) or at most as good (down). */
function standing(r, k) {
  const x = r.m[k]
  const ys = r.peers.map((o) => o.m[k]).filter((y) => y !== undefined)
  if (x === undefined || ys.length < 10) return undefined
  return { up: ys.filter((y) => y >= x).length / ys.length, down: ys.filter((y) => y <= x).length / ys.length }
}

/**
 * Two to four facts a side. A value in the best or worst fifth counts first, the sharpest first. Vehicles
 * without two such values get their next best or worst ones, always with the share of peers, so each line stays true.
 */
function facts(r) {
  const pct = (x) => Math.min(99, Math.max(1, Math.round(x * 100)))
  const rows = []
  for (const [k, m] of Object.entries(METRICS)) {
    const s = standing(r, k)
    if (!s) continue
    const text = m.text(r.m[k])
    rows.push({ up: s.up, down: s.down,
      good: `${text} (${s.up <= 0.2 ? `best ${pct(s.up)} percent` : `matches or beats ${pct(s.down)} percent`} at this rating)`,
      bad: `${text} (${s.down <= 0.2 ? `worst ${pct(s.down)} percent at this rating` : `${pct(s.up)} percent match or beat it at this rating`})` })
  }
  const flag = (f, yes, no) => {
    const s = r.peers.filter(f).length / Math.max(1, r.peers.length)
    const has = f(r), n = Math.round(s * 100)
    if (has && s <= 0.5) rows.push({ up: s, down: 1, good: `${yes} (${n} percent have one at this rating)`, bad: '' })
    if (!has && s >= 0.5) rows.push({ up: 1, down: 1 - s, good: '', bad: `${no} (${n} percent have one at this rating)` })
  }
  flag((o) => o.stats.thermal, 'Has a thermal sight', 'No thermal sight')
  if (!launcher(r)) flag((o) => o.stats.stabilizer !== 'none', 'Has a gun stabiliser', 'No gun stabiliser')
  flag((o) => o.stats.smoke, 'Has a smoke screen system', 'No smoke screen system')
  if (fixed(r)) {
    const width = Math.round(span(r))
    rows.push({ up: 1, down: 0.02, good: '', bad: width < 1 ? 'Gun is fixed in the hull, so you turn the whole vehicle to aim' : `Gun swings only ${width} degrees from side to side, so you turn the hull to aim` })
  }
  const pick = (side, text, taken) => {
    const xs = rows.filter((x) => x[text] && !taken.includes(x)).sort((a, b) => a[side] - b[side])
    const sharp = xs.filter((x) => x[side] <= 0.2)
    return sharp.length >= 2 ? sharp.slice(0, 4) : xs.slice(0, 2)
  }
  // Leave a value out of the strengths when it sits lower than it sits high, unless nothing else is left.
  const leans = (side, other) => rows.filter((x) => x[side] > x[other])
  let good = pick('up', 'good', leans('up', 'down'))
  let bad = pick('down', 'bad', [...good, ...leans('down', 'up')])
  if (good.length < 2) good = [...good, ...pick('up', 'good', [...good, ...bad])].slice(0, 2)
  if (bad.length < 2) bad = [...bad, ...pick('down', 'bad', [...good, ...bad])].slice(0, 2)
  return [good.map((x) => x.good), bad.map((x) => x.bad)]
}

/** The rules, in order. Shares compare with vehicles within 1.0 battle rating. */
function roleOf(r) {
  if (r.v.cls === 'spaa') return 'anti-air'
  if (r.weapon.shells.filter((s) => r.main.shells.includes(s.id)).every((s) => s.guided)) return 'missile'
  if (r.weapon.kind === 'rocket' || r.weapon.kind === 'mortar') return 'support'
  // Cannot go through a typical front, and throws a big shell: a howitzer.
  if (r.round && r.round.caliber >= 0.1 && penAt(r.round, 500) < r.need(r.round.kind) && (r.round.v0 < 700 || r.round.kind === 'HE')) return 'support'
  if (!r.round) return 'support'
  const rank = (k) => { const s = standing(r, k); return s ? 1 - s.up : 0 }
  // Hull and turret count alike. A vehicle without a turret is judged by its hull.
  const fronts = ['hull', 'turret'].filter((k) => r.m[k] !== undefined).map(rank)
  const armour = fronts.length ? mean(fronts) : 0
  const pace = (rank('speed') + rank('power')) / 2
  const gun = (rank('pen') + rank('velocity')) / 2
  if (armour >= 0.55 && armour >= pace) return 'brawler'
  if (fixed(r)) return 'sniper'
  return pace >= gun ? 'flanker' : 'sniper'
}

const tankStats = {}, armour = {}
const short = [], unread = {}
for (const r of rows) {
  const [strengths, weaknesses] = facts(r)
  if (strengths.length < 2 || weaknesses.length < 2) short.push(r.v.id)
  tankStats[r.v.id] = { ...r.stats, role: roleOf(r), best: r.best, strengths, weaknesses }
  armour[r.v.id] = r.armour
  if (r.unknown.length) unread[r.v.id] = r.unknown
}
fs.writeFileSync(path.join(out, 'tank-stats.json'), JSON.stringify(tankStats))
fs.writeFileSync(path.join(out, 'armour.json'), JSON.stringify(armour))

const all = Object.entries(tankStats)
const without = (f) => all.filter(([, s]) => s[f] === undefined).map(([id]) => id)
const report = {
  vehicles: all.length,
  missing: Object.fromEntries(['crew', 'massT', 'powerHp', 'speed', 'reverse', 'reload', 'ammo', 'turretTraverse', 'gunVertical', 'hull', 'turret', 'thermal', 'stabilizer', 'smoke'].map((f) => [f, without(f)])),
  noMain: all.filter(([, s]) => !s.best.some((b) => b.use === 'main')).map(([id]) => id),
  noBest: all.filter(([, s]) => !s.best.length).map(([id]) => id),
  roles: Object.fromEntries([...Map.groupBy(all, ([, s]) => s.role)].map(([k, x]) => [k, x.length])),
  zones: Object.fromEntries(['hullFront', 'hullLower', 'hullSide', 'hullRear', 'turretFront', 'mantlet', 'turretSide', 'turretRear', 'roof'].map((z) => [z, Object.values(armour).filter((a) => a[z]).length])),
  noArmour: Object.entries(armour).filter(([, a]) => !Object.keys(a).length).map(([id]) => id),
  composite: Object.values(armour).filter((a) => Object.values(a).some((p) => p.ke)).length,
  era: Object.values(armour).filter((a) => Object.values(a).some((p) => p.era)).length,
  unread,
  fewFacts: short,
}
if (process.argv[3]) fs.writeFileSync(process.argv[3], JSON.stringify(report, null, 1))
console.log(`${report.vehicles} vehicles, armour with composites ${report.composite}, with reactive armour ${report.era}`)
console.log('roles', report.roles)
console.log('zones', report.zones)
console.log('missing', Object.fromEntries(Object.entries(report.missing).map(([k, v]) => [k, v.length])), 'no main round', report.noMain.length, 'no round at all', report.noBest.length, 'under two facts', short.length)
