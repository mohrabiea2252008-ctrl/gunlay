import type { Vehicle } from '../types'

export type ClassKey = Vehicle['cls'] | NonNullable<Vehicle['type']>

/** Every class by the name players use. The order is the order of the filter. */
export const CLASSES: Record<ClassKey, string> = {
  mbt: 'Main battle tank (MBT)', medium: 'Medium tank', heavy: 'Heavy tank', light: 'Light tank', ifv: 'Light tank / IFV',
  td: 'Tank destroyer', atgm: 'ATGM carrier', spaa: 'Anti-air (SPAA)', other: 'Ground vehicle',
}

export const classOf = (v: Pick<Vehicle, 'cls' | 'type'>): ClassKey => v.type ?? v.cls
export const className = (v: Pick<Vehicle, 'cls' | 'type'>) => CLASSES[classOf(v)]
