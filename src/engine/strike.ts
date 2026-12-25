import { family, type Known3, known, type DuelData, NAME, resistance, slopeEffect, type Zone } from '../duel/engine'
import type { Shell, Vehicle } from '../types'
import type { Armour } from '../types2'
import { penAt } from './index'

/** What an explosion breaks through, mm of steel, by its filler in kilograms of TNT. From explosive.blkx, explosiveMassToPenetration. */
const BLAST: [number, number][] = [
  [0.005, 2], [0.1, 4], [0.2, 5], [2, 25], [3, 35], [5, 40], [6, 50], [8, 60], [9, 61], [10, 62], [11, 63], [25, 65], [40, 70],
  [120, 82], [300, 96], [500, 111], [700, 127], [1500, 191], [3500, 320], [5000, 350], [6000, 365],
]
/** A shell that bursts inside only makes overpressure from this much filler on, kg of TNT (game wiki, 31 July 2025). */
export const APHE_LIMIT = 0.17

export function blastPen(tnt: number): number {
  if (tnt <= BLAST[0]![0]) return tnt > 0 ? BLAST[0]![1] : 0
  const i = BLAST.findIndex((p) => p[0] >= tnt)
  if (i < 0) return BLAST.at(-1)![1]
  const [[a, x], [b, y]] = [BLAST[i - 1]!, BLAST[i]!]
  return x + ((y - x) * (tnt - a)) / (b - a)
}

export type Outcome = 'pen' | 'maybe' | 'no' | 'bounce' | 'unknown'
export interface Strike {
  outcome: Outcome
  /** What the round goes through at this range, mm */
  pen?: number
  /** What the plate asks for at this angle, least and most, mm. Bounces are left out. */
  need?: [number, number]
}

/** Points on a plate from its most upright part to its steepest. */
const SPOTS = [0, 0.25, 0.5, 0.75, 1]
/** Level fire meets a roof at a few degrees, no more. */
const ROOF_GRAZE = 8

/** Does this round go through this plate, at this range, `angle` degrees off square? */
export function strike(shell: Shell, range: number, zone: Zone, angle: number, plates: Known3, armour: Armour | undefined): Strike {
  const pen = shell.maxDistance !== null && range > shell.maxDistance ? undefined : penAt(shell, range)
  const roof = zone === 'roof' ? armour?.roof : undefined
  if (pen === undefined || shell.kind === 'SMOKE' || (!plates[zone] && !roof)) return { outcome: 'unknown', pen }
  const needs = roof ? [roof.mm * slopeEffect(shell, roof.mm, ROOF_GRAZE)] : SPOTS.map((s) => resistance(shell, zone, plates, angle, s))
  const solid = needs.filter(Number.isFinite)
  const need: [number, number] | undefined = solid.length ? [Math.min(...solid), Math.max(...solid)] : undefined
  const through = needs.filter((n) => n <= pen).length
  const outcome = through === needs.length ? 'pen' : through ? 'maybe' : needs.length - solid.length >= needs.length / 2 ? 'bounce' : 'no'
  return { outcome, pen, need }
}

export interface Pressure { result: 'yes' | 'maybe' | 'roof' | 'no'; why: string }

/** The game's own overpressure rule. It is the blast that does it, never the jet of a shaped charge or the flakes of a HESH round. */
export function overpressure(shell: Shell, zone: Zone, hit: Strike, armour: Armour | undefined): Pressure {
  const tnt = shell.tnt ?? 0
  const filler = tnt >= 1 ? `${tnt.toFixed(1)} kg` : `${Math.round(tnt * 1000)} g`
  if (!tnt || shell.kind === 'SMOKE') return { result: 'no', why: 'This round carries no explosive' }
  if (family(shell) === 'kinetic') {
    if (tnt < APHE_LIMIT) return { result: 'no', why: `${filler} of TNT inside, and it takes 170 g` }
    return hit.outcome === 'pen' ? { result: 'yes', why: `It bursts inside with ${filler} of TNT` }
      : hit.outcome === 'maybe' ? { result: 'maybe', why: `Only if it goes through, ${filler} of TNT` }
        : { result: 'no', why: 'It has to get inside first' }
  }
  const blast = Math.floor(blastPen(tnt))
  const plate = armour?.[zone]?.mm
  const roof = armour?.roof?.mm
  if (plate !== undefined && blast >= plate) return { result: 'yes', why: `The blast breaks ${blast} mm, this plate is ${Math.round(plate)} mm` }
  if (roof !== undefined && blast >= roof) return { result: 'roof', why: `The blast breaks ${blast} mm, the roof is ${Math.round(roof)} mm` }
  const least = Math.min(...[plate, roof].filter((x): x is number => x !== undefined))
  return { result: 'no', why: Number.isFinite(least) ? `The blast breaks ${blast} mm, the thinnest here is ${Math.round(least)} mm` : `The blast breaks ${blast} mm` }
}

/** Every plate the files give for a vehicle, in the order a gunner looks for them. */
const ORDER: Zone[] = ['hullFront', 'hullLower', 'turretFront', 'mantlet', 'hullSide', 'turretSide', 'hullRear', 'turretRear', 'roof']
export function platesOf(v: Vehicle, data: DuelData): { zones: Zone[]; plates: Known3; armour: Armour | undefined } {
  const armour = data.armour[v.id]
  const plates = known(v, data)
  return { zones: ORDER.filter((z) => (z === 'roof' ? armour?.roof : plates[z])), plates, armour }
}

export { NAME as PLATE_NAMES }
