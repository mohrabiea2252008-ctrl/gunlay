import type { Shell, Vehicle } from '../types'

/** Game folder and file for a sight made for one vehicle. The file name may not hold spaces. */
export const sightPath = (v: Vehicle, s: Shell) => ({ folder: `UserSights\\${v.id}`, file: `gunlay_${s.id.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}.blk` })

/** Farthest range mark, m: as far as a level shot is any use, 1600 to 4000. */
function reach(s: Shell): number {
  const far = Math.min(s.maxDistance ?? 4000, s.v0 * 2.6)
  return Math.min(Math.max(Math.round(far / 400) * 400, 1600), 4000)
}

const MILS: Record<string, string> = { ussr: 'ussr', china: 'ussr' }

/**
 * A War Thunder user sight with range marks for one round, in the format of the game wiki's page "User-made sighting reticles".
 * The game spaces the marks itself from the round's type and speed, so they stay right after a balance change to its drag.
 */
export function sightFile(v: Vehicle, s: Shell): string {
  const far = reach(s)
  const marks: string[] = []
  for (let d = 200; d <= far; d += 200) marks.push(`distance:p3 = ${d}, ${d % 400 ? 0 : d / 100}, ${d % 400 ? 0 : 0.005}`)
  const across: string[] = []
  for (let r = -32; r <= 32; r += 4) if (r) across.push(`range:p2 = ${r}, ${r % 8 ? 0 : Math.abs(r)}`)
  const clean = (x: string) => x.replace(/[^\x20-\x7e]/g, '')
  return `// Gunlay sight for ${clean(v.name)}, round ${clean(s.name)}
// Numbers on the scale are hundreds of metres. Numbers across are thousandths, for leading a moving target.
thousandth:t = "${MILS[v.nation] ?? 'nato'}"
fontSizeMult:r = 1
lineSizeMult:r = 1
drawCentralLineVert:b = yes
drawCentralLineHorz:b = yes
drawSightMask:b = yes
crosshairColor:c = 0, 0, 0, 255
crosshairLightColor:c = 220, 60, 30, 255
crosshairHorVertSize:p2 = 3, 2
crosshairDistHorSizeMain:p2 = 0, 0
crosshairDistHorSizeAdditional:p2 = 0, 0
distanceCorrectionPos:p2 = -0.26, -0.05
drawDistanceCorrection:b = yes

matchExpClass {
  ${v.id}:b = yes
}

crosshair_hor_ranges {
  ${across.join('\n  ')}
}

ballistics {
  bullet {
    bulletType:t = "${s.rawType}"
    speed:r = ${s.v0.toFixed(1)}
    drawAdditionalLines:b = yes
    drawDistanceCorrection:b = no
    distancePos:p2 = 0.03, 0
    textPos:p2 = 0.012, 0
    textAlign:i = 1
    textShift:r = 0
    crosshairDistHorSizeMain:p2 = 0.0075, 0.0075
    crosshairDistHorSizeAdditional:p2 = 0.005, 0.003
    crosshair_distances {
      ${marks.join('\n      ')}
    }
  }
}
`
}
