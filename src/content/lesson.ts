import type { Vehicle } from '../types'
import type { Armour, TankStats } from '../types2'

export interface Lesson { scene: 'angle' | 'hull-down' | 'peek-reverse' | 'flank' | 'ambush' | 'anti-air'; title: string; why: string; /** First line of the close-fight advice, when the general one would be wrong for this tank */ brawl?: string }

/** Soviet heavies with a pointed front. Turning them flattens one half of the point and makes it weaker. */
const PIKE = /(^|_)(is_3|is_7|t_10)/

/** The one habit that suits this tank most, from its role, its plates and how far the gun dips. */
export function lessonFor(v: Vehicle, s: TankStats, a?: Armour): Lesson {
  const dip = Math.abs(v.guns[0]?.pitch[0] ?? 0)
  const [front = 0, side = 0] = s.hull ?? []
  const turret = s.turret?.[0] ?? 0
  const modern = !!a?.hullFront?.ke || !!a?.turretFront?.ke
  if (s.role === 'anti-air') return { scene: 'anti-air', title: 'Wait, then lead the aircraft', why: 'Open fire when it’s close and flying straight, and aim ahead of it.' }
  if (s.role === 'flanker') return { scene: 'flank', title: 'Go round, never through', why: modern ? 'The sides are thin, and a trade head on is a coin toss. Don’t angle, don’t trade shots, just keep moving.' : front ? `Only ${front} mm in front, so don’t angle and don’t trade shots. Keep moving.` : 'Your armour won’t stop a shot, so keep moving.' }
  if (s.role === 'missile') return { scene: 'peek-reverse', title: 'Show up, fire, leave', why: 'Stay just long enough to guide the missile in, then get back into cover.' }
  if (PIKE.test(v.id)) return { scene: 'peek-reverse', title: 'Point the nose straight at them', why: 'The pointed front works best head on. Turning the hull makes one half of it weaker.', brawl: 'Keep the pointed nose straight at the enemy. Don’t angle this hull.' }
  if (s.role === 'brawler' && !modern && front >= 75 && side >= 60 && side / front >= 0.5) return { scene: 'angle', title: 'Angle the hull', why: `${front} mm in front and ${side} mm on the side. Turned about 30 degrees, both plates stop more than they do head on.` }
  const square = modern ? 'Keep the front square to the enemy. The strong armour is there, and the sides are thin.' : side ? `Keep the front square to the enemy. ${side} mm on the side is too thin to show.` : 'Keep the front square to the enemy.'
  if (dip >= 7 && (turret >= front || modern) && v.cls !== 'td') return { scene: 'hull-down', title: 'Fight from behind a ridge', why: `The gun lowers ${Math.round(dip)} degrees, so you can hide the hull and show only the turret.`, brawl: square }
  if (s.role === 'sniper') return { scene: 'ambush', title: 'Let them come to you', why: 'Fire from somewhere hidden with a way out behind you, then move.', brawl: square }
  return { scene: 'peek-reverse', title: 'Fire, then reverse into cover', why: dip > 0 && dip < 7 ? `The gun lowers only ${Math.round(dip)} degrees, so ridges are no good for you. Use corners and reload out of sight.` : 'Reload where nobody can see you.', brawl: square }
}
