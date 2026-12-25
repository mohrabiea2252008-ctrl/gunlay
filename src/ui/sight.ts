import { elevationForSight, fire, type Solution } from '../engine'
import type { Shell } from '../types'

/**
 * The sight setting to show. Rounded to 10 m like the drum, or to 1 m when a steep arc would turn that rounding into a miss.
 * Null when no sight setting gives this shot, so the gun has to be laid by its elevation.
 */
export function sightToSet(shell: Shell, q: Solution, range: number, dh: number, targetHeight: number): number | null {
  if (q.status !== 'ok' || shell.guided || !Number.isFinite(q.sightRange) || q.sightRange < 0) return null
  const coarse = Math.round(q.sightRange / 10) * 10
  const hits = (sight: number) =>
    fire(shell, { gunElevationDeg: elevationForSight(shell, sight, q.lineOfSightDeg), range, dh, targetHeight }).outcome === 'hit'
  if (hits(coarse)) return coarse
  const fine = Math.round(q.sightRange)
  return hits(fine) ? fine : null
}
