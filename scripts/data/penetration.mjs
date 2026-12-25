// Penetration at 0 degrees, from the parameters each shell file carries.
//
// De Marre: constants and the filler and core-mass corrections are the ones War Thunder publishes on
// https://wiki.warthunder.com/jacob_de_marre. The exponents and K come from the shell file.
// Long rods: Lanz-Odermatt perforation limit against 260 BHN steel, with the published coefficients per rod material.
// High explosive: the larger of impact (De Marre) and blast, as the game's stat card shows it.
// Impact speed: constant-Cx drag at 1.225 kg/m3, flat fire.

const AIR = 1.225
const DISTANCES = [0, 100, 500, 1000, 1500, 2000, 2500, 3000, 4000]

/** Piecewise linear, held flat outside the table. */
function lerp(table, x) {
  if (x <= table[0][0]) return table[0][1]
  for (let i = 1; i < table.length; i++) {
    const [a, p] = table[i - 1]
    const [b, q] = table[i]
    if (x < b) return p + ((q - p) * (x - a)) / (b - a)
  }
  return table.at(-1)[1]
}

/** Share of the carrier's mass that counts, by core mass over shell mass. */
const CARRIER = [[0, 0.25], [0.15, 0.4], [0.3, 0.5], [0.4, 0.75]]
const FILLER = [[0.0065, 1], [0.016, 0.93], [0.02, 0.9], [0.03, 0.85], [0.04, 0.75]]

export function deMarre(b, k, v) {
  const type = String(b.bulletType ?? '')
  let mass = b.mass
  let cal = b.caliber
  let factor = 1
  if (/^(apcr|apds)/.test(type)) {
    if (!b.damageMass || !b.damageCaliber) return undefined
    const share = b.damageMass / b.mass
    mass = b.damageMass + lerp(CARRIER, share) * (b.mass - b.damageMass)
    cal = b.damageCaliber
  } else if (b.explosiveMass > 0) factor = lerp(FILLER, b.explosiveMass / b.mass)
  return 100 * factor * k.demarrePenetrationK * (v / 1900) ** k.demarreSpeedPow * mass ** k.demarreMassPow / (cal * 10) ** k.demarreCaliberPow
}

const ROD = {
  tungsten: { a: 0.994, s2: (bhn) => 134.5 - 0.148 * bhn },
  depletedUranium: { a: 0.825, s2: (bhn) => 90 - 0.0849 * bhn },
}

export function lanzOdermatt(b, k, v) {
  const L = k.lanzOdermattWorkingLength
  const D = (b.damageCaliber ?? b.ballisticCaliber) * 1000
  const rho = k.lanzOdermattDensity
  if (!L || !D || !rho) return undefined
  const bhn = 260
  const kms = v / 1000
  let a, s2
  if (k.lanzOdermattMaterial === 'steel') {
    const rod = k.lanzOdermattBrinellHardnessNumber
    if (!rod) return undefined
    a = 1.104
    s2 = (9874 * bhn ** 0.3598 * rod ** -0.2342) / rho
  } else {
    const m = ROD[k.lanzOdermattMaterial]
    if (!m) return undefined
    a = m.a
    s2 = (m.s2(bhn) * bhn) / rho
  }
  return ((L * a) / Math.tanh(0.283 + 0.0656 * (L / D))) * Math.sqrt(rho / 7850) * Math.exp(-s2 / (kms * kms))
}

/** Blast penetration by filler mass in TNT, from the game's damage_model/explosive file. */
export function blastModel(file) {
  const curve = Object.values(file.explosiveTypeToSplashParams.explosiveMassToPenetration).sort((x, y) => x[0] - y[0])
  return (b) => {
    const tnt = b.explosiveMass * file.explosiveTypes[b.explosiveType]?.strengthEquivalent
    return tnt > 0 ? lerp(curve, tnt) : undefined
  }
}

const round = (p) => Math.round(p * 10) / 10

export function penTable(b, { mass, v0, cx, dragCaliber, isRocket, blast }) {
  // Shaped charge and squash head: the same at any distance.
  const shaped = b.cumulativeDamage?.armorPower
  if (shaped > 0) return [[0, round(shaped)]]
  const boom = blast?.(b) ?? 0
  const kin = b.damage?.kinetic
  const f = kin?.demarrePenetrationK ? deMarre : kin?.lanzOdermattWorkingLength ? lanzOdermatt : undefined
  if (f && !isRocket) {
    const k = (AIR * cx * Math.PI * dragCaliber ** 2) / 8 / mass
    const far = b.maxDistance ?? Infinity
    const t = DISTANCES.filter((d) => d <= far).map((d) => [d, f(b, kin, v0 * Math.exp(-k * d))])
    if (t.every(([, p]) => p > 0)) {
      const best = t.map(([d, p]) => [d, round(Math.max(p, boom))])
      return best.every(([, p]) => p === best[0][1]) ? [best[0]] : best
    }
  }
  const table = Object.values(b.armorpower ?? {}).filter((r) => Array.isArray(r) && r.length === 2 && r.every(Number.isFinite)).map(([p, d]) => [d, round(p)])
  if (table.length && !(boom > Math.max(...table.map(([, p]) => p)))) return table.sort((x, y) => x[0] - y[0])
  return boom ? [[0, round(boom)]] : undefined
}
