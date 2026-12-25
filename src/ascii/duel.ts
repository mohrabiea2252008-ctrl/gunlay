/** Two chosen vehicles act out a DuelPlan. Every number shown comes from the plan. */
import type { Armour, DuelPlan } from '../types2'
import { ART, pictureArt, type Art, type ArtName, type Zone } from './art'
import { far, fixed, house, show, sideTank, soil, topTank } from './cast'
import { readShape } from './convert'
import { RAD, heavy, path, ramp, type Caption, type Pt } from './math'
import type { Scene } from './player'

export const ZONE_NAME: Record<keyof Armour, string> = {
  hullFront: 'hull front', hullLower: 'lower plate', hullSide: 'hull side', hullRear: 'hull rear', turretFront: 'turret front',
  mantlet: 'gun mantlet', turretSide: 'turret side', turretRear: 'turret rear', roof: 'roof',
}
type Outcome = 'through' | 'maybe' | 'no'
type Hit = { zone: Zone; result: Outcome; pen: number; need: number }
export interface DuelBeats {
  /** What meets their round: my armour, the cover because I pull back, or nothing because they look elsewhere */
  incoming: { kind: 'armour'; hit: Hit } | { kind: 'cover'; hit: Hit } | { kind: 'unknown' } | { kind: 'elsewhere' }
  /** Null when the plan names no zone worth a shot */
  shot: Hit | null
}
/** Reads the plan. Kept apart from the drawing so it can be tested. */
export function beats(plan: DuelPlan): DuelBeats {
  const facing: Zone[] = plan.approach === 'hull-down' ? ['turretFront', 'mantlet'] : plan.approach === 'side-scrape' ? ['hullSide', 'turretFront'] : ['hullFront', 'turretFront', 'mantlet', 'hullLower']
  const met = facing.map((z) => plan.theirs.zones.find((q) => q.zone === z)).find((q) => q)
  const aimed = plan.approach === 'avoid' || !plan.aim ? undefined : plan.mine.zones.find((q) => q.zone === plan.aim)
  return {
    incoming: plan.approach === 'flank' ? { kind: 'elsewhere' } : !met ? { kind: 'unknown' } : { kind: met.result === 'through' || plan.approach === 'avoid' ? 'cover' : 'armour', hit: met },
    shot: aimed ?? null,
  }
}

const mm = (v: number) => `${Math.round(v)} mm`
const DUR = 8.8, FIRE1 = 2.5, FLY = 0.45, FIRE2 = 5.1, FLY2 = 0.38
export function duelCaptions(plan: DuelPlan): Caption[] {
  const { incoming: i, shot } = beats(plan), out: Caption[] = [{ at: 0, text: plan.headline }], at = (t: number, text: string | undefined) => { if (text) out.push({ at: t / DUR, text }) }
  at(1.1, plan.steps[0])
  if (i.kind === 'elsewhere') at(FIRE1, 'They’re busy with someone else. Get level with the side or the rear.')
  else if (i.kind === 'unknown') at(FIRE1, 'The files give no armour value for the plate that faces them.')
  else {
    const sum = `Their round goes through ${mm(i.hit.pen)}. Your ${ZONE_NAME[i.hit.zone]} is worth ${mm(i.hit.need)}.`
    at(FIRE1, i.kind === 'cover' ? (i.hit.result === 'through' ? `${sum} Be back in cover before it arrives.` : `${sum} Leave all the same.`) : i.hit.result === 'no' ? `${sum} It bounces.` : `${sum} It can go either way.`)
  }
  if (shot) {
    at(3.9, `Aim at the ${ZONE_NAME[shot.zone]}. You go through ${mm(shot.pen)}, and it’s worth ${mm(shot.need)}.`)
    const { mine, theirs } = plan.reload, load = mine && theirs ? ` You reload in ${mine} s, they reload in ${theirs} s.` : ''
    at(FIRE2 + FLY2, (shot.result === 'through' ? 'Through.' : shot.result === 'maybe' ? 'That shot can fail. Be ready to pull back.' : 'It doesn’t go through.') + load)
  } else at(3.9, 'No plate you can reach from here gives way. Break off and find another angle.')
  return out
}

const pictures = new Map<string, Promise<Art>>()
/** A drawing by name, or any transparent side view that faces right. A picture that cannot be read becomes a drawing. */
export function loadArt(source: string, fallback: ArtName = 'wedge'): Promise<Art> {
  if (source in ART) return Promise.resolve(ART[source as ArtName])
  let p = pictures.get(source)
  if (!p) {
    p = (async () => {
      const img = new Image()
      img.crossOrigin = 'anonymous'; img.src = source
      await img.decode()
      const c = document.createElement('canvas'), w = (c.width = img.naturalWidth), h = (c.height = img.naturalHeight), g = c.getContext('2d', { willReadFrequently: true })!
      g.drawImage(img, 0, 0)
      return pictureArt(source, img, w, h, readShape(g.getImageData(0, 0, w, h).data, w, h))
    })().catch(() => { pictures.delete(source); return ART[fallback] })
    pictures.set(source, p)
  }
  return p
}

export interface DuelInput { /** Picture address or the name of a drawing */ me: string; foe: string; plan: DuelPlan; /** Shown above each vehicle */ names?: { me: string; foe: string }; /** Drawings to use when a picture cannot be loaded */ fallback?: { me?: ArtName; foe?: ArtName } }
export async function duelScene({ me, foe, plan, names, fallback }: DuelInput): Promise<Scene> {
  const [a, b] = await Promise.all([loadArt(me, fallback?.me), loadArt(foe, fallback?.foe)])
  return duelOf(a, b, plan, names)
}

export function duelOf(mine: Art, theirs: Art, plan: DuelPlan, names?: { me: string; foe: string }): Scene {
  const { incoming, shot } = beats(plan), way = plan.approach
  const walled = way === 'side-scrape' || way === 'peek-and-reverse', hill = way === 'hull-down', flank = way === 'flank'
  const cover = incoming.kind === 'cover'
  return {
    id: 'duel', title: names ? `${names.me} against ${names.foe}. ${plan.headline}` : plan.headline, duration: DUR, still: shot ? 0.53 : 0.4, captions: duelCaptions(plan),
    setup: () => {
      const m = 3.3
      const ground = (x: number) => (hill ? 35.2 - 6.1 * heavy(ramp(x, 39, 49)) + 6.1 * heavy(ramp(x, 51, 66)) : 35.2)
      const drive = path(
        way === 'avoid' ? [[0.1, 8], [1.9, 30], [2.2, 30], [4.6, -22]]
          : walled ? [[0.2, 11], [2, 33], ...(cover ? ([[2.35, 33], [3.4, 11], [3.6, 11], [4.8, 33]] as [number, number][]) : []), [5.4, 33], [7, 11]]
            : hill ? [[0.1, -2], [2, 26], ...(cover ? ([[2.3, 26], [3.2, 12], [3.6, 12], [4.7, 26]] as [number, number][]) : []), [5.6, 26], [7.6, 10]]
              : way === 'close-in' ? [[0.1, 4], [1.6, 17], [3, 17], [4.7, 37]]
                : flank ? [[0.1, -14], [3.6, 24]]
                  : cover ? [[0.1, 4], [2, 26], [2.3, 26], [3.2, 12], [3.5, 12], [4.7, 26]] : [[0.1, 0], [2, 24]])
      const squeeze = way === 'angle' && plan.angle ? path([[1.4, 1], [2.3, Math.max(0.8, Math.cos(plan.angle * RAD))]]) : undefined
      const aimZone = shot ? theirs.zones?.[shot.zone] : undefined
      const meT = sideTank({ art: mine, team: 'me', m, dur: DUR, ground, x: drive, squeeze, fires: shot ? [FIRE2] : [], hits: incoming.kind === 'armour' ? [FIRE1 + FLY] : [] })
      const foeT = sideTank({ art: theirs, team: 'foe', m, dur: DUR, flip: !flank, ground, x: flank ? path([[0, 76], [6, 79]]) : fixed(86), fires: [FIRE1], hits: shot ? [FIRE2 + FLY2] : [] })
      const small = topTank({ team: 'me', m: 1.55, at: () => [13, 9], rot: path([[1.4, 0], [2.3, plan.angle ?? 0]]), turret: fixed(0) })
      return (s, t) => {
        s.layer('far', far(20, 3))
        const A = meT(t), B = foeT(t), gun = s.muzzle(B), my = s.muzzle(A)
        s.actor(A); s.actor(B)
        s.layer('soil', soil(ground, 6), { hide: true })
        if (walled) s.layer('house', (g, v) => house(g, v.x0 - 2, 9, 33 - v.x0 + 2, 26.6), { hide: true })
        if (way === 'angle' && plan.angle) {
          const i = small(t), now = i.pose!.rot ?? 0
          s.line(44, 9, 23, 9, 'world', { every: 3, tone: 2 }); s.actor(i)
          s.label(`${Math.round(now)}\u00b0 to them`, 34, 5.4)
        }
        const dir = flank ? 0 : 180
        s.blast(gun[0], gun[1], dir, t - FIRE1)
        const struck = t - FIRE1 - FLY
        if (flank) s.round(gun[0], gun[1], gun[0] + 60, gun[1], (t - FIRE1) / FLY, 'smoke')
        else if (cover) {
          const to: Pt = walled ? [33.5, 28.5] : hill ? [51, 28.6] : [44, 34.6]
          s.round(gun[0], gun[1], to[0], to[1], (t - FIRE1) / FLY, 'accent'); s.boom(to[0], to[1], struck, 0.7); s.sparks(to[0], to[1], -70, 120, struck, 24, 'world', 13)
        } else {
          const z = s.at(meT(FIRE1 + FLY), mine.zones?.[incoming.kind === 'armour' ? incoming.hit.zone : 'hullFront'] ?? [2, 1.6])
          s.round(gun[0], gun[1], z[0], z[1], (t - FIRE1) / FLY, 'accent')
          s.sparks(z[0], z[1], -65, 80, struck, 24)
          if (incoming.kind === 'armour' && incoming.hit.result === 'no') s.round(z[0], z[1], z[0] + 14, z[1] - 28, struck / 0.7, 'accent')
          else s.boom(z[0], z[1], struck, 0.5, 'accent', 1.6)
        }
        if (way === 'avoid') for (let i = 0; i < 6; i++) { const age = t - 2.1 - i * 0.05; if (age > 0) s.puff(38 + i * 3.6 + age * 0.4, 31 - (i % 3) * 3.4 - age * 0.4, 2 + 4.5 * (1 - Math.exp(-age * 2)), 0.62 * Math.max(0, 1 - age / 6.5)) }
        if (shot && aimZone) {
          const at = s.at(B, aimZone), hit = t - FIRE2 - FLY2
          if (show(t, 3.7, FIRE2 + 0.1)) { s.mark(at[0], at[1], 2.8, t, ramp(t, 3.7, 4.5)); s.label(ZONE_NAME[shot.zone], at[0], 15, { ink: 'accent' }); s.line(at[0], 17, at[0], at[1] - 4, 'accent', { every: 2, tone: 1 }) }
          s.blast(my[0], my[1], 0, t - FIRE2); s.round(my[0], my[1], at[0], at[1], (t - FIRE2) / FLY2, 'smoke')
          if (shot.result === 'through') { s.boom(at[0], at[1], hit, 1.2, 'accent'); s.burn(B.x, B.y - 6.5, hit - 0.2, 1.4) }
          else { s.sparks(at[0], at[1], 245, 90, hit, 24, 'smoke'); if (shot.result === 'maybe') s.boom(at[0], at[1], hit, 0.55, 'smoke', 1.8); else s.round(at[0], at[1], at[0] - 14, at[1] - 26, hit / 0.7, 'smoke') }
        }
        s.flushSmoke()
        // Names sit under the tracks, so nothing in the action covers them
        if (names) {
          s.label(names.me, Math.max(A.x, 4), 39.6, { ink: 'me' })
          s.label(names.foe, B.x, 39.6, { ink: 'foe' })
        }
        // One verdict at a time, with the numbers behind it
        const say = (word: string, q: Hit | null, loud: boolean) => { s.label(word, 50, 13.5, { size: 1.5, ink: loud ? 'accent' : 'smoke' }); if (q) s.label(`${mm(q.pen)} against ${mm(q.need)}`, 50, 17.8) }
        const angled = way === 'angle' && !!plan.angle
        if (show(struck, 0, 1.1) && !flank && !(angled && struck < 0)) {
          if (incoming.kind === 'armour') say(incoming.hit.result === 'no' ? 'BOUNCED' : 'COULD GO THROUGH', incoming.hit, incoming.hit.result !== 'no')
          if (incoming.kind === 'cover') say(incoming.hit.result === 'through' ? 'WOULD GO THROUGH' : 'MISSED', incoming.hit, incoming.hit.result === 'through')
          if (incoming.kind === 'unknown') say('NO ARMOUR DATA', null, false)
        }
        if (shot && t > FIRE2 + FLY2 + 0.1) say(shot.result === 'through' ? 'THROUGH' : shot.result === 'maybe' ? 'COULD FAIL' : 'BOUNCED', shot, shot.result === 'through')
        if (!shot && t > 4.2) say(way === 'avoid' ? 'AVOID' : 'NO SHOT', null, false)
      }
    },
  }
}
