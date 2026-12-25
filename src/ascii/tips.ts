/**
 * One short loop per tip: one idea, 4 to 6 seconds, at most two captions, readable at 340 px wide.
 * Same rules as scenes.ts: seconds, page units (100 by 42), and a frame depends on the time only.
 * Labels stay under about 16 letters, because on a phone one letter is almost 2 units wide.
 */
import { ART, type Art } from './art'
import { aim, far, field, fixed, flyer, house, mix, roof, sea, show, sideTank, soil, topTank } from './cast'
import { RAD, clamp, course, glance, hash, heavy, lerp, path, ramp, recoil, type Pt } from './math'
import type { Frame, Scene } from './player'
import type { Actor, Ink, Stage } from './stage'

const flat = (y: number) => () => y
const still: (p: Pt) => (t: number) => Pt = (p) => () => p
const u = (t: number, from: number, secs: number) => (t - from) / secs
/** `at` is the second of the still frame, which should already tell the whole tip. */
const tip = (id: string, title: string, duration: number, at: number, say: [number, string][], setup: () => Frame): Scene =>
  ({ id, title, duration, still: at / duration, captions: say.map(([t, text]) => ({ at: t / duration, text })), setup })

/** A round that strikes a plate and skids off. `plate` is the direction the plate lies in. */
function bounce(s: Stage, from: Pt, hit: Pt, plate: number, t: number, fire: number, secs: number, ink: Ink = 'accent') {
  const l = Math.hypot(hit[0] - from[0], hit[1] - from[1]) || 1, out = glance([(hit[0] - from[0]) / l, (hit[1] - from[1]) / l], [Math.cos(plate * RAD), Math.sin(plate * RAD)])
  s.round(from[0], from[1], hit[0], hit[1], u(t, fire, secs), ink)
  s.round(hit[0], hit[1], hit[0] + out[0] * 30, hit[1] + out[1] * 30, u(t, fire + secs, 0.6), ink)
  s.sparks(hit[0], hit[1], aim([0, 0], out), 80, t - fire - secs, 22, ink)
}
/** Where the line from a to b crosses a height. */
const crossY = (a: Pt, b: Pt, y: number): Pt => [lerp(a[0], b[0], (y - a[1]) / (b[1] - a[1])), y]

// ---- Tanks

const nearCover = tip('near-cover', 'Stay close to cover', 5, 2.55, [
  [0, 'Drive close along the walls.'],
  [2.2, 'Their shot hits the house, not you.'],
], () => {
  const m = 2.6, x = (t: number) => 10 + t * 17.5, wall = 16.5, foeAt: Pt = [66, 3.5], fires = [1.6, 3.1]
  const me = topTank({ team: 'me', m, at: (t) => [x(t), 32], rot: fixed(0) })
  const foe = topTank({ art: ART.foeTop, team: 'foe', m: 2.2, at: still(foeAt), rot: fixed(90), turret: (t) => aim(foeAt, [x(t), 32]), fires })
  return (s, t) => {
    s.layer('field', field(4, 90))
    s.actor(me(t))
    s.layer('roof', (g) => { roof(g, 4, wall, 34, 9); roof(g, 43, wall, 64, 9) }, { hide: true })
    const f = foe(t)
    s.actor(f)
    for (const k of fires) {
      const o = s.muzzle(foe(k)), hit = crossY(o, [x(k), 32], wall)
      s.blast(o[0], o[1], aim(o, hit), t - k, 0.8); s.round(o[0], o[1], hit[0], hit[1], u(t, k, 0.3), 'accent')
      s.boom(hit[0], hit[1], t - k - 0.3, 0.7, 'accent', 1.5); s.sparks(hit[0], hit[1], -90, 150, t - k - 0.3, 22, 'world', 12)
    }
    s.flushSmoke()
    if (show(t, 2, 4.7)) s.label('MISSED YOU', 24, 6, { size: 1.4 })
  }
})

const waitListen = tip('wait-listen', 'Stop and listen before a corner', 5.6, 3.35, [
  [0, 'Stop before the corner and listen for engines.'],
  [2.5, 'Let them cross in front of you, side on.'],
], () => {
  const m = 2.7, x = path([[-1.2, -10], [1.1, 20]]), Y = 31, X = 74, fire = 3.45
  const y = path([[0.6, -34], [3.9, 34], [4.4, 37]])
  const me = topTank({ team: 'me', m, at: (t) => [x(t), Y], rot: fixed(0), fires: [fire] })
  const foe = topTank({ art: ART.foeTop, team: 'foe', m, at: (t) => [X, y(t)], rot: fixed(90) })
  return (s, t) => {
    s.layer('field', field(9, 90))
    const a = me(t), f = foe(t), o = s.muzzle(a), hit: Pt = [X - 1.75 * m, Y]
    s.actor(f); s.actor(a)
    s.layer('roof', (g, v) => roof(g, 40, v.y0 - 2, 19, 24 - v.y0), { hide: true })
    // Engine noise reaches you before they do
    if (show(t, 0.9, 2.5)) for (let i = 0; i < 4; i++) { const r = 9 + ((t * 17 + i * 11) % 44); s.arc(X, 4, r, 112, 168, 'accent', { c: 'o', tone: r > 38 ? 1 : 3 }) }
    s.blast(o[0], o[1], 0, t - fire); s.round(o[0], o[1], hit[0], hit[1], u(t, fire, 0.16), 'smoke')
    s.boom(X, Y, t - fire - 0.16, 1.2); s.burn(X, y(t), t - fire - 0.4)
    s.flushSmoke()
    if (show(t, 0.9, 2.5)) s.label('LISTEN', 20, 18, { size: 1.6 })
    if (show(t, 2.7, fire + 0.4)) s.label('NOW', 20, 18, { size: 1.6, ink: 'accent' })
  }
})

const shootReloadBack = tip('shoot-reload-back', 'Fire, reload in cover, come back elsewhere', 6, 4.25, [
  [0, 'Fire, then reverse while the gun reloads.'],
  [2.5, 'Come out on the other side. They still aim at the first.'],
], () => {
  const m = 2.3, foeAt: Pt = [86, 21], fires = [0.55, 4.3]
  const px = path([[0.7, 40], [2.3, 15], [2.8, 15], [4.1, 40]]), py = path([[0.9, 4.5], [2.4, 21], [2.7, 21], [3.9, 37.5]])
  const at = (t: number): Pt => [px(t), py(t)]
  const rot = path([[0.7, 0], [2.0, -44], [2.3, -44], [3.0, 44], [4.0, 0]])
  const me = topTank({ team: 'me', m, at, rot, turret: (t) => lerp(rot(t), aim(at(t), foeAt), 1 - ramp(t, 0.8, 1.4) + ramp(t, 3.3, 4)), fires })
  const foe = topTank({ art: ART.foeTop, team: 'foe', m, at: still(foeAt), rot: fixed(180), turret: path([[0.4, 180], [1.2, 199], [4.6, 199]]), fires: [1.4] })
  return (s, t) => {
    s.layer('field', field(6, 90))
    const a = me(t), f = foe(t), o = s.muzzle(a), g0 = s.muzzle(f), corner: Pt = [47, 10.6]
    s.actor(a); s.actor(f)
    s.layer('roof', (g) => roof(g, 27, 11, 20, 20.5), { hide: true })
    fires.forEach((k, i) => {
      const z = s.muzzle(me(k)), hit: Pt = [foeAt[0] - (i ? 4 : 6.5), foeAt[1] + (i ? 4 : -3.6)]
      s.blast(o[0], o[1], aim(z, hit), t - k, 0.8); s.round(z[0], z[1], hit[0], hit[1], u(t, k, 0.28), 'smoke')
      if (i) { s.boom(hit[0], hit[1], t - k - 0.28, 1.2); s.burn(foeAt[0], foeAt[1], t - k - 0.5) } else s.sparks(hit[0], hit[1], 215, 130, t - k - 0.28, 18, 'smoke')
    })
    s.blast(g0[0], g0[1], 199, t - 1.4, 0.8); s.round(g0[0], g0[1], corner[0], corner[1], u(t, 1.4, 0.3), 'accent'); s.boom(corner[0], corner[1], t - 1.7, 0.6, 'accent', 1.4)
    s.flushSmoke()
    if (show(t, 0.75, 4.7)) s.bar('RELOAD', 98, 40.5, ramp(t, 0.75, 4), { align: 'right', cells: 8 })
  }
})

const moveAfterShots = tip('move-after-shots', 'Shoot, then move', 4.8, 2.75, [
  [0, 'Your shot shows them where you are.'],
  [1.1, 'Leave before the answer lands.'],
], () => {
  const dur = 4.8, m = 3.4, ground = flat(35.2), x = path([[0.7, 62], [2.6, 20]]), lands = [2.55, 2.85, 3.2]
  const me = sideTank({ art: ART.abrams, team: 'me', m, dur, ground, x, fires: [0.45] })
  return (s, t) => {
    s.layer('far', far(19, 4))
    const a = me(t), o = s.muzzle(a)
    s.actor(a)
    s.layer('soil', soil(ground, 6), { hide: true })
    s.blast(o[0], o[1], 0, t - 0.45, 1.2); s.round(o[0], o[1], 128, o[1] + 1, u(t, 0.45, 0.35), 'smoke')
    if (show(t, 1.3, 2.6)) s.mark(62, 29, 6.5, t, ramp(t, 1, 1.8))
    lands.forEach((k, i) => {
      const to: Pt = [62 + [0, 7, -6][i]!, 33.5]
      s.round(to[0] + 48, -8, to[0], to[1], u(t, k - 0.55, 0.55), 'accent')
      s.boom(to[0], to[1], t - k, 1.25, 'accent', 2); s.dust(to[0], 35, t - k, 1.6)
    })
    if (show(t, 0.8, 2.7)) for (let i = 0; i < 4; i++) { const k = (t * 1.5 + i / 4) % 1; s.puff(a.x + 11 + k * 6, 34.4 - k * 2, 0.9 + k * 2, 0.35 * (1 - k)) }
    s.flushSmoke()
    if (show(t, 1.3, 2.6)) s.label('OLD SPOT', 62, 8, { ink: 'accent', size: 1.4 })
  }
})

const shootBreech = tip('shoot-breech', 'Shoot the gun, not the armour', 4.8, 2.2, [
  [0, 'Aim at the base of their gun.'],
  [1.5, 'The breech breaks. They can’t fire until it’s repaired.'],
], () => {
  const dur = 4.8, m = 3.7, ground = flat(36), fire = 1.35, hitT = 1.47
  const me = sideTank({ art: ART.abrams, team: 'me', m, dur, ground, x: fixed(16), fires: [fire] })
  const foe = sideTank({ art: ART.t80, team: 'foe', m, dur, flip: true, ground, x: fixed(83), gun: (t) => (t < hitT ? 3 - t * 1.6 : -15 + Math.exp(-(t - hitT) * 3.5) * 16 * Math.cos((t - hitT) * 11)), hits: [hitT] })
  return (s, t) => {
    s.layer('far', far(17, 13))
    const a = me(t), f = foe(t), o = s.muzzle(a), hit = s.at(f, ART.t80.zones!.mantlet!)
    s.actor(a); s.actor(f)
    s.layer('soil', soil(ground, 12), { hide: true })
    if (t < fire + 0.1) s.mark(hit[0], hit[1], 3.2, t, ramp(t, 0.2, 0.9))
    s.blast(o[0], o[1], 0, t - fire, 1.1); s.round(o[0], o[1], hit[0], hit[1], u(t, fire, hitT - fire), 'smoke')
    s.boom(hit[0], hit[1], t - hitT, 0.75, 'accent', 1.6); s.burn(hit[0] + 2, hit[1] - 1, t - hitT - 0.3, 0.7)
    s.flushSmoke()
    if (t > hitT + 0.25) s.label('GUN BROKEN', 60, 8, { ink: 'accent', size: 1.5 })
  }
})

const trackThenSide = tip('track-then-side', 'Break a track, then go round', 6, 4.6, [
  [0, 'Hit a track first. Now they can’t turn the hull.'],
  [1.6, 'Drive round and shoot the thin side.'],
], () => {
  const m = 2.5, foeAt: Pt = [70, 13], fires = [0.6, 4.35]
  const drive = course([[0, 12, 17], [1, 24, 24], [2, 42, 33.5], [3, 60, 36], [4, 74, 36.5]]), k = path([[0.9, 0], [4, 3.55]])
  const at = (t: number) => drive.at(k(t)), head = (t: number) => drive.heading(k(t))
  const trackAt: Pt = [foeAt[0] - 3 * m, foeAt[1] + 1.5 * m], side: Pt = [foeAt[0] + 1, foeAt[1] + 1.75 * m]
  const me = topTank({ team: 'me', m, at, rot: head, turret: (t) => lerp(aim(at(t), trackAt), aim(at(t), side), heavy(ramp(t, 1.5, 3.2))), fires })
  const foe = topTank({ art: ART.foeTop, team: 'foe', m, at: (t) => [foeAt[0] + 5 * (1 - ramp(t, -0.4, 0.8)), foeAt[1]], rot: fixed(180), turret: path([[1.2, 172], [5.6, 128]]) })
  return (s, t) => {
    s.layer('field', field(7, 100))
    const a = me(t), f = foe(t), o = s.muzzle(a)
    s.actor(f); s.actor(a)
    if (t > 0.8) for (let i = 0; i < 7; i++) s.dot(trackAt[0] - 1.5 - i * 1.1, trackAt[1] + 1 + Math.sin(i) * 0.9, '#', 'accent', 1)
    if (show(t, 3.4, fires[1]!)) s.mark(side[0], side[1], 3, t, ramp(t, 3.4, 4))
    fires.forEach((q, i) => {
      const z = s.muzzle(me(q)), h = i ? side : trackAt
      s.blast(o[0], o[1], aim(z, h), t - q, 0.8); s.round(z[0], z[1], h[0], h[1], u(t, q, i ? 0.12 : 0.22), 'smoke')
      s.boom(h[0], h[1] - (i ? 2 : 0), t - q - (i ? 0.12 : 0.22), i ? 1.2 : 0.55, 'accent', 1.6)
    })
    s.burn(foeAt[0], foeAt[1], t - 4.8)
    s.flushSmoke()
    if (show(t, 0.9, 3.2)) s.label('TRACK BROKEN', 68, 30, { ink: 'accent', size: 1.3 })
  }
})

const waitTheirShot = tip('wait-their-shot', 'Let them shoot first', 5, 2.6, [
  [0, 'Stay behind cover until they have fired.'],
  [1.4, 'Their gun is empty. Go now.'],
], () => {
  const dur = 5, m = 3.3, ground = flat(35), wall: Pt = [34.5, 27], fire = 3.05
  const me = sideTank({ art: ART.tiger, team: 'me', m, dur, ground, x: path([[1.4, 14], [2.75, 38]]), fires: [fire] })
  const foe = sideTank({ art: ART.wedge, team: 'foe', m, dur, flip: true, ground, x: fixed(87), fires: [0.7], hits: [fire + 0.16] })
  return (s, t) => {
    s.layer('far', far(18, 5))
    const a = me(t), f = foe(t), o = s.muzzle(a), g = s.muzzle(f), hit = s.at(f, ART.wedge.zones!.hullLower!)
    s.actor(a); s.actor(f)
    s.layer('soil', soil(ground, 4), { hide: true })
    s.layer('house', (c, v) => house(c, v.x0 - 2, 8, 34 - v.x0 + 2, 27.4), { hide: true })
    s.blast(g[0], g[1], 180, t - 0.7); s.round(g[0], g[1], wall[0], wall[1], u(t, 0.7, 0.35), 'accent')
    s.boom(wall[0], wall[1], t - 1.05, 0.8, 'accent', 1.6); s.sparks(wall[0], wall[1], -40, 120, t - 1.05, 26, 'world', 15)
    s.blast(o[0], o[1], 0, t - fire); s.round(o[0], o[1], hit[0], hit[1], u(t, fire, 0.16), 'smoke')
    s.boom(hit[0], hit[1], t - fire - 0.16, 1.2); s.burn(f.x, f.y - 7, t - fire - 0.4, 1.2)
    s.flushSmoke()
    if (t < 0.7) s.label('WAIT', 60, 12, { size: 1.6 })
    if (t < 1.5) s.label('YOU', 16, 30, { size: 1.4 })
    if (show(t, 0.8, fire + 0.2)) s.bar('THEY RELOAD', 98, 4, ramp(t, 0.8, 4.4), { align: 'right', cells: 8 })
    if (show(t, 1.3, 2.8)) s.label('GO', 60, 12, { size: 1.8, ink: 'accent' })
  }
})

const smokeAndLeave = tip('smoke-and-leave', 'Smoke, then leave', 5.2, 2.6, [
  [0, 'Caught in the open? Fire your smoke.'],
  [1.8, 'They lose sight of you. Back out at once.'],
], () => {
  const dur = 5.2, m = 3.3, ground = flat(35), pop = 0.6
  const me = sideTank({ art: ART.abrams, team: 'me', m, dur, ground, x: path([[1.2, 34], [3.6, -6]]) })
  const foe = sideTank({ art: ART.t80, team: 'foe', m, dur, flip: true, ground, x: fixed(90), gun: path([[0, 0], [2.6, 0], [3.1, 1.5]]), fires: [2.75] })
  return (s, t) => {
    s.layer('far', far(18, 10))
    const a = me(t), f = foe(t), g = s.muzzle(f)
    if (t < 1.2) s.line(g[0] - 1, g[1], a.x + 14, 27, 'accent', { every: 3, tone: 2, shift: t * 14 })
    s.actor(a); s.actor(f)
    s.layer('soil', soil(ground, 16), { hide: true })
    // Grenades out, then a wall of smoke that stays
    for (let i = 0; i < 5; i++) { const v = u(t, 0.3, 0.35), to: Pt = [52 + i * 3, 30 - i * 4]; if (v > 0 && v < 1) s.dot(lerp(38, to[0], v), lerp(27, to[1], v) - Math.sin(v * Math.PI) * 4, 'o', 'smoke') }
    if (t > pop) for (let i = 0; i < 26; i++) { const v = 1 - Math.exp(-(t - pop) * 2.2); const h = hash(i * 7 + 2); s.puff(57 + (hash(i * 3) - 0.5) * (30 - h * 16) * v + Math.sin(t * 0.8 + i) * 0.8, 33 - h * 22 * v, 1.5 + 5 * v, 0.6) }
    s.blast(g[0], g[1], 180, t - 2.75); s.round(g[0], g[1], -10, 14, u(t, 2.75, 0.6), 'accent')
    s.flushSmoke()
    if (t < 0.9) s.label('SPOTTED', 34, 13, { ink: 'accent', size: 1.5 })
    if (show(t, 3.1, 4.9)) s.label('MISSED', 24, 8, { size: 1.5 })
  }
})

const sideOnly = tip('side-only', 'Shoot the side, not the front', 5, 3.1, [
  [0, 'The front is thick. Your shell bounces off.'],
  [1.9, 'The side is thin. The same shell goes through.'],
], () => {
  const m = 2.25, Y = 19, one = 0.75, two = 2.35, a0: Pt = [9, Y], b0: Pt = [40, Y], a1: Pt = [61, Y], b1: Pt = [90, Y]
  const tanks = [
    topTank({ team: 'me', m, at: still(a0), rot: fixed(0), fires: [one] }), topTank({ art: ART.foeTop, team: 'foe', m, at: still(b0), rot: fixed(180) }),
    topTank({ team: 'me', m, at: still(a1), rot: fixed(0), fires: [two] }), topTank({ art: ART.foeTop, team: 'foe', m, at: still(b1), rot: fixed(90) }),
  ]
  return (s, t) => {
    s.layer('field', field(5, 80))
    s.line(50.5, s.y0, 50.5, s.y1, 'world', { c: ':', tone: 1 })
    const [a, b, c, d] = tanks.map((f) => f(t)) as [Actor, Actor, Actor, Actor]
    s.actor(b); s.actor(d); s.actor(a); s.actor(c)
    const p = s.muzzle(a), q = s.muzzle(c), front: Pt = [b0[0] - 3.5 * m, Y], side: Pt = [b1[0] - 1.75 * m, Y]
    s.blast(p[0], p[1], 0, t - one, 0.8); bounce(s, p, front, 62, t, one, 0.14, 'smoke')
    s.blast(q[0], q[1], 0, t - two, 0.8); s.round(q[0], q[1], side[0], side[1], u(t, two, 0.14), 'smoke')
    s.boom(b1[0], Y, t - two - 0.14, 1.3); s.burn(b1[0], Y, t - two - 0.4)
    s.flushSmoke()
    if (t > one + 0.3) s.label('BOUNCED', 25, 37, { size: 1.4 })
    if (t > two + 0.3) s.label('THROUGH', 76, 37, { size: 1.4, ink: 'accent' })
  }
})

const rangeFirst = tip('range-first', 'Measure the range first', 5.4, 3.9, [
  [0, 'Measure the distance, then set the sight to it.'],
  [2.5, 'Now the shell drops onto the target, not in front of it.'],
], () => {
  const dur = 5.4, m = 3.1, ground = (x: number) => 35.5 - 9 * heavy(ramp(x, 45, 82)), fire = 2.9, fly = 0.8
  const me = sideTank({ art: ART.tall, team: 'me', m, dur, ground, x: fixed(13), gun: (t) => 11 * heavy(ramp(t, 1.7, 2.5)), fires: [fire] })
  const foe = sideTank({ art: ART.wedge, team: 'foe', m: 1.7, dur, flip: true, ground, x: fixed(89), hits: [fire + fly] })
  return (s, t) => {
    s.layer('far', far(14, 21))
    const a = me(t), f = foe(t), o = s.muzzle(a), hit: Pt = [f.x - 2, f.y - 2.6], eye: Pt = [16, 25.5]
    s.actor(a); s.actor(f)
    s.layer('soil', soil(ground, 14), { hide: true })
    if (t < 1.6) { const k = heavy(ramp(t, 0.25, 0.8)); s.line(eye[0], eye[1], lerp(eye[0], hit[0], k), lerp(eye[1], hit[1], k), 'accent', { every: 2, tone: 3 }) }
    if (t < fire) s.mark(hit[0], hit[1], 4.4, t, ramp(t, 0.3, 1))
    s.blast(o[0], o[1], -11, t - fire)
    // The shell's arc, left on the page as dots
    const z = s.muzzle(me(fire)), arcAt = (k: number): Pt => [lerp(z[0], hit[0], k), lerp(z[1], hit[1], k) - Math.sin(k * Math.PI) * 12]
    const k = u(t, fire, fly)
    if (k > 0) for (let i = 1; i < 40; i++) { const v = i / 40, p = arcAt(v); if (v < k) s.dot(p[0], p[1], '*', 'smoke', 2) }
    if (k > 0 && k < 1) { const p = arcAt(k), q = arcAt(Math.max(0, k - 0.05)); s.line(q[0], q[1], p[0], p[1], 'smoke', { c: '#', thick: true }) }
    s.boom(hit[0], hit[1], t - fire - fly, 1.1); s.burn(hit[0], hit[1], t - fire - fly - 0.3)
    s.flushSmoke()
    const step = t < 1.6 ? '1 MEASURE' : t < fire ? '2 SET SIGHT' : '3 FIRE'
    s.label(step, 26, 7, { size: 1.5 })
    if (show(t, 0.9, fire + 0.2)) s.label('900 m', 66, 12, { size: 1.4, ink: 'accent' })
  }
})

const keepFront = tip('keep-front', 'Keep your front to them', 4.8, 2.9, [
  [0, 'Turn away and you show them your side.'],
  [1.7, 'Stay nose on. The thick front holds.'],
], () => {
  const m = 2.05, up = 10, low = 32.5, fires = [1.75, 3.6], turn = path([[0.5, 0], [1.6, 84]])
  const good = topTank({ team: 'me', m, at: still([24, up]), rot: fixed(0) }), bad = topTank({ team: 'me', m, at: still([24, low]), rot: turn, turret: fixed(0) })
  const foes = [up, low].map((y) => topTank({ art: ART.foeTop, team: 'foe', m, at: still([86, y]), rot: fixed(180), fires: y === up ? fires : [fires[0]!] }))
  return (s, t) => {
    s.layer('field', field(8, 90))
    s.line(s.x0, 21, s.x1, 21, 'world', { c: '-', tone: 1, every: 2 })
    s.actor(good(t)); s.actor(bad(t)); for (const f of foes) s.actor(f(t))
    const g = s.muzzle(foes[0]!(t)), h = s.muzzle(foes[1]!(t)), nose: Pt = [24 + 3.6 * m, up], side: Pt = [24 + 1.8 * m, low], d = 0.3
    for (const k of fires) { s.blast(g[0], g[1], 180, t - k, 0.8); bounce(s, g, nose, 62, t, k, d) }
    s.blast(h[0], h[1], 180, t - fires[0]!, 0.8); s.round(h[0], h[1], side[0], side[1], u(t, fires[0]!, d), 'accent')
    s.boom(24, low, t - fires[0]! - d, 1.2); s.burn(24, low, t - fires[0]! - d - 0.3)
    s.flushSmoke()
    if (t > fires[0]! + d + 0.15) { s.label('HOLDS', 52, 5, { size: 1.5 }); s.label('SIDE HIT', 52, 39, { size: 1.5, ink: 'accent' }) }
  }
})

const leaveTwo = tip('leave-two', 'Leave when a second one shows up', 5, 2.95, [
  [0, 'One enemy is a fight. Two is a trap.'],
  [1.5, 'Reverse into cover and wait until one is alone.'],
], () => {
  const m = 2.3, fires = [2.2, 2.6], px = path([[1.1, 41], [2.3, 15]]), py = path([[1.3, 6.5], [2.8, 25]]), at = (t: number): Pt => [px(t), py(t)]
  const me = topTank({ team: 'me', m, at, rot: path([[1.2, 0], [2.1, -55], [2.8, -78]]), turret: path([[0.7, 5], [1.5, 18], [2.4, -30], [3, -60]]) })
  const one = topTank({ art: ART.foeTop, team: 'foe', m, at: (t) => [path([[-0.6, 98], [0.9, 87]])(t), 9], rot: fixed(180), fires: [fires[0]!] })
  const two = topTank({ art: ART.foeTop, team: 'foe', m, at: (t) => [path([[0.5, 116], [1.7, 87]])(t), 33], rot: fixed(180), turret: path([[1, 180], [2, 196]]), fires: [fires[1]!] })
  return (s, t) => {
    s.layer('field', field(10, 90))
    const a = me(t), f = one(t), g = two(t)
    s.actor(a); s.actor(f); s.actor(g)
    s.layer('roof', (c) => roof(c, 27, 13, 20, 25), { hide: true })
    const o = s.muzzle(f), p = s.muzzle(g), h1: Pt = [47, 14], h2: Pt = [47, 24]
    s.blast(o[0], o[1], aim(o, h1), t - fires[0]!, 0.8); s.round(o[0], o[1], h1[0], h1[1], u(t, fires[0]!, 0.3), 'accent'); s.boom(h1[0], h1[1], t - fires[0]! - 0.3, 0.7, 'accent', 1.5)
    s.blast(p[0], p[1], aim(p, h2), t - fires[1]!, 0.8); s.round(p[0], p[1], h2[0], h2[1], u(t, fires[1]!, 0.3), 'accent'); s.boom(h2[0], h2[1], t - fires[1]! - 0.3, 0.7, 'accent', 1.5)
    s.flushSmoke()
    if (show(t, 0.35, 1)) s.mark(f.x, f.y, 9, t, ramp(t, 0.35, 0.8))
    if (show(t, 1, 2.3)) s.mark(g.x, g.y, 9, t, ramp(t, 1, 1.4))
    if (show(t, 1.15, 4.7)) s.label('TWO. LEAVE', 68, 20.5, { size: 1.4, ink: 'accent' })
  }
})

const circleGun = tip('circle-gun', 'Drive round their gun', 5.4, 2.7, [
  [0, 'Up close, drive round them. Don’t stop.'],
  [2.2, 'Their turret turns too slowly to catch you.'],
], () => {
  const m = 2, c: Pt = [50, 20], ang = (t: number) => (198 - t * 62) * RAD
  const at = (t: number): Pt => [c[0] + Math.cos(ang(t)) * 33, c[1] + Math.sin(ang(t)) * 15.5]
  // Page degrees fall as you go round. The gun follows at 34 degrees a second and never closes the gap.
  const gun = (t: number) => 184 - Math.max(0, t - 0.3) * 34, fires = [1.5, 3.6], foeFires = [2.3, 4.5]
  const me = topTank({ team: 'me', m, at, rot: (t) => aim(at(t - 0.03), at(t + 0.03)), turret: (t) => aim(at(t), c), fires })
  const foe = topTank({ art: ART.foeTop, team: 'foe', m, at: still(c), rot: (t) => 180 - t * 9, turret: gun, fires: foeFires })
  return (s, t) => {
    s.layer('field', field(12, 80))
    for (let i = 3; i < 60; i++) { const k = t - i * 0.05; if (k > -0.6) { const p = at(k); s.dot(p[0], p[1], i < 24 ? ':' : '.', 'me', i < 24 ? 1 : 0) } }
    const a = me(t), f = foe(t), g = s.muzzle(f), o = s.muzzle(a), dir = gun(t) * RAD
    s.line(g[0] + Math.cos(dir) * 2, g[1] + Math.sin(dir) * 2, g[0] + Math.cos(dir) * 26, g[1] + Math.sin(dir) * 26, 'accent', { every: 3, tone: 1 })
    s.actor(f); s.actor(a)
    for (const k of fires) { const z = s.muzzle(me(k)), h = mix(z, c, 0.62); s.blast(o[0], o[1], aim(z, c), t - k, 0.7); s.round(z[0], z[1], h[0], h[1], u(t, k, 0.12), 'smoke'); s.boom(h[0], h[1], t - k - 0.12, 0.9) }
    for (const k of foeFires) { const z = s.muzzle(foe(k)), d = gun(k) * RAD; s.blast(g[0], g[1], gun(k), t - k, 0.7); s.round(z[0], z[1], z[0] + Math.cos(d) * 60, z[1] + Math.sin(d) * 60, u(t, k, 0.4), 'accent') }
    s.burn(c[0], c[1], t - 3.9)
    s.flushSmoke()
    if (show(t, 2.4, 4)) s.label('TOO SLOW', 50, 6, { size: 1.4 })
  }
})

const missileHold = tip('missile-hold', 'Hold the sight on the target', 5.4, 2.7, [
  [0, 'Launch, then keep the sight on the target.'],
  [2, 'The missile follows your sight until it lands.'],
], () => {
  const dur = 5.4, m = 3, ground = (x: number) => 36 - 11 * heavy(ramp(x, 48, 78)) + 4 * heavy(ramp(x, 82, 104)), fire = 0.6, land = 3.9
  const fx = path([[0.2, 92], [4.1, 66]])
  const me = sideTank({ art: ART.carrier, team: 'me', m, dur, ground, x: fixed(12), gun: fixed(4) })
  const foe = sideTank({ art: ART.t80, team: 'foe', m: 2.1, dur, flip: true, ground, x: (t) => fx(Math.min(t, land + 0.1)), hits: [land] })
  return (s, t) => {
    s.layer('far', far(15, 9))
    const a = me(t), f = foe(t), eye: Pt = [15, 24.5], aimAt = (k: number): Pt => { const q = foe(k); return [q.x, q.y - 3.4] }
    const at = (k: number): Pt => { const v = u(k, fire, land - fire), p = aimAt(k); return [lerp(eye[0], p[0], v), lerp(eye[1], p[1], v) - 5 * Math.exp(-v * 7) * Math.sin(Math.min(1, v * 9) * Math.PI / 2) + Math.sin(k * 9) * 0.35] }
    s.actor(a); s.actor(f)
    s.layer('soil', soil(ground, 19), { hide: true })
    const p = aimAt(t)
    if (t < land) { s.line(eye[0], eye[1], p[0], p[1], 'accent', { every: 3, tone: 1 }); s.mark(p[0], p[1], 5.6, t, ramp(t, 0, 0.5)) }
    s.blast(eye[0], eye[1], -6, t - fire, 0.7)
    if (t > fire) for (let i = 1; i < 18; i++) { const k = Math.min(t, land) - i * 0.06, age = t - k; if (k > fire && age < 1.4) { const q = at(k); s.puff(q[0], q[1], 0.6 + age * 0.9, 0.5 * (1 - age / 1.4)) } }
    s.boom(p[0], p[1], t - land, 1.2); s.burn(p[0], p[1] + 1, t - land - 0.3, 1.1)
    s.flushSmoke()
    if (t > fire && t < land) { const q = at(t), b = at(t - 0.05), d = aim(b, q) * RAD; s.line(q[0] - Math.cos(d) * 3.6, q[1] - Math.sin(d) * 3.6, q[0], q[1], 'me', { c: '#', thick: true }); s.dot(q[0] + 0.5, q[1], '@', 'me') }
    if (t < land) s.label('HOLD', 34, 9, { size: 1.6, ink: 'accent' })
  }
})

const stayWithTeam = tip('stay-with-team', 'Stay with your team', 5.2, 3.1, [
  [0, 'Drive with others and leave a gap between you.'],
  [1.8, 'He can face only one of you. The others get his side.'],
], () => {
  const m = 2.1, foeAt: Pt = [76, 13], fires = [2.75, 3.15], stop = 2.2
  const move = (x: number, y: number, far: number) => { const p = path([[-1.2, x - 22], [stop, x + far]]); return (t: number): Pt => [p(t), y] }
  const face = (at: (t: number) => Pt) => (t: number) => lerp(0, aim(at(t), foeAt), heavy(ramp(t, 1.5, 2.5)))
  const mine = move(22, 13, 0), left = move(38, 36, 34), right = move(22, 36, 10)
  const me = topTank({ team: 'me', m, at: mine, rot: fixed(0), turret: face(mine) })
  const ally = [topTank({ team: 'me', m, at: left, rot: fixed(0), turret: face(left), fires: [fires[0]!] }), topTank({ team: 'me', m, at: right, rot: fixed(0), turret: face(right), fires: [fires[1]!] })]
  const foe = topTank({ art: ART.foeTop, team: 'foe', m, at: (t) => [path([[0.4, 116], [1.9, foeAt[0]]])(t), foeAt[1]], rot: fixed(180) })
  return (s, t) => {
    s.layer('field', field(15, 90))
    const a = me(t), f = foe(t), side: Pt = [foeAt[0], foeAt[1] + 1.75 * m]
    s.actor(f); s.actor(a)
    const g = s.muzzle(f)
    if (show(t, 1.7, fires[0]!)) s.line(g[0] - 1, g[1], a.x + 14, a.y, 'accent', { every: 3, tone: 2, shift: t * 14 })
    ally.forEach((q, i) => {
      const b = q(t), k = fires[i]!, z = s.muzzle(q(k)), o = s.muzzle(b), h: Pt = [side[0] - i * 3, side[1]]
      s.actor(b); s.blast(o[0], o[1], aim(z, h), t - k, 0.8); s.round(z[0], z[1], h[0], h[1], u(t, k, 0.2), 'smoke'); s.boom(h[0], h[1] - 2, t - k - 0.2, i ? 1.2 : 0.8)
    })
    s.burn(foeAt[0], foeAt[1], t - 3.6)
    s.flushSmoke()
    s.label('YOU', a.x, 4, { size: 1.3 })
    if (t > 0.9) s.label('YOUR TEAM', 46, 27, { size: 1.3 })
  }
})

// ---- Aircraft

const clouds = (seed: number) => (g: CanvasRenderingContext2D) => {
  g.globalAlpha = 0.35; g.fillStyle = 'rgb(40,40,40)'
  for (let i = 0; i < 9; i++) for (let k = 0; k < 6; k++) { g.beginPath(); g.ellipse(hash(i * 3 + seed) * 110 - 5 + k * 2.6, hash(i * 7 + seed) * 42 + (hash(i + k) - 0.5) * 2, 2.6, 1.1, 0, 0, 7); g.fill() }
  g.globalAlpha = 1
}
type Way = { at: (t: number) => Pt; heading: (t: number) => number }
const jet = (art: Actor['art'], team: Actor['team'], m: number, way: Way, t: number): Actor => { const p = way.at(t); return { art, team, m, x: p[0], y: p[1], pose: { rot: way.heading(t) } } }
/** A missile that steers at `target`, worked out once in 1/60 s steps so any moment can be drawn. */
function chase(from: number, to: number, start: Pt, heading: number, target: (t: number) => Pt, speed: (age: number) => number, turn = 3): Way {
  const pts: Pt[] = [], dirs: number[] = []
  let p = start, h = heading
  for (let k = from; k <= to + 1 / 60; k += 1 / 60) {
    pts.push(p); dirs.push(h)
    const d = ((aim(p, target(k)) - h + 540) % 360) - 180, v = speed(k - from) / 60
    h += clamp(d, -turn, turn); p = [p[0] + Math.cos(h * RAD) * v, p[1] + Math.sin(h * RAD) * v]
  }
  const i = (t: number) => clamp(Math.round((t - from) * 60), 0, pts.length - 1)
  return { at: (t) => pts[i(t)]!, heading: (t) => dirs[i(t)]! }
}
function missile(s: Stage, w: Way, t: number, from: number, to: number, ink: Ink, trail = 0.9) {
  if (t <= from || t >= to) return
  for (let k = 0.08; k < trail; k += 0.035) if (t - k > from) { const p = w.at(t - k); s.dot(p[0], p[1], k < trail * 0.4 ? '=' : '-', ink, k < trail * 0.4 ? 1 : 0) }
  const p = w.at(t), h = w.heading(t) * RAD
  s.line(p[0] - Math.cos(h) * 3.4, p[1] - Math.sin(h) * 3.4, p[0], p[1], ink, { c: '#', thick: true }); s.dot(p[0] + Math.cos(h) * 0.5, p[1] + Math.sin(h) * 0.5, '@', ink)
}
/** Radar beam: two edges and pulses running out. */
function beam(s: Stage, p: Pt, look: number, half: number, reach: number, t: number, ink: Ink, tone = 2) {
  for (const e of [-half, half]) { const h = (look + e) * RAD; s.line(p[0] + Math.cos(h) * 8, p[1] + Math.sin(h) * 8, p[0] + Math.cos(h) * reach, p[1] + Math.sin(h) * reach, ink, { every: 2, tone }) }
  for (let i = 0; i < 4; i++) s.arc(p[0], p[1], 10 + ((t * 24 + (i * (reach - 12)) / 4) % (reach - 12)), look - half + 1, look + half - 1, ink, { c: ':', tone: 0, every: 3 })
}
/** Fades the way flown into dots. */
function wake(s: Stage, w: Way, t: number, secs: number, from: number, ink: Ink) { for (let k = 0.5; k < secs; k += 0.07) if (t - k > from) { const p = w.at(t - k); s.dot(p[0], p[1], '.', ink, k < secs / 2 ? 2 : 1) } }
function flares(s: Stage, w: Way, t: number, pops: number[], fall: number) {
  for (const k of pops) {
    const age = t - k
    if (age < 0 || age > 2) continue
    const o = w.at(k - 0.15), x = o[0], y = o[1] + age * fall + age * age, on = Math.floor(t * 12 + k * 10) % 2
    for (let i = 0; i < 8; i++) { const a = i * 0.785 + on * 0.39; s.dot(x + Math.cos(a) * 1.4, y + Math.sin(a) * 1.4, '*', 'me', age < 1.2 ? 3 : 1) }
    s.dot(x, y, '@', 'me')
  }
}
function chaff(s: Stage, w: Way, t: number, pops: number[]) {
  for (const k of pops) { const age = t - k; if (age > 0) { const q = w.at(k - 0.35); for (let i = 0; i < 16; i++) { const a = hash(i + k * 100) * 6.3, r = (1 - Math.exp(-age * 2)) * 3.4 * hash(i * 3 + k * 10); if (hash(i * 7) > age / 4) s.dot(q[0] + Math.cos(a) * r, q[1] + Math.sin(a) * r, i % 3 ? '*' : '+', 'smoke', age < 1.6 ? 3 : 1) } } }
}

const climbSide = tip('climb-side', 'Climb first, off to one side', 5.4, 3.7, [
  [0, 'Don’t fly straight at them. Climb off to one side.'],
  [2.6, 'Now you’re above them, and you choose when to attack.'],
], () => {
  const m = 1.05, way = course([[-0.5, 4, 35], [0.6, 16, 33.5], [2, 34, 20], [3.2, 50, 10.5], [4.2, 64, 8.5], [5.6, 84, 8]]), them = course([[-0.5, 106, 35], [5.6, 34, 35]]), them2 = course([[-0.5, 122, 31.5], [5.6, 52, 31.5]])
  return (s, t) => {
    s.layer('clouds', clouds(5))
    s.line(24, 36, 100, 36, 'world', { every: 3, tone: 1, c: '-' })
    wake(s, way, t, 4, -0.5, 'me')
    s.actor(flyer(ART.jet, 'foe', m * 0.9, them.at(t), 180)); s.actor(flyer(ART.jet, 'foe', m * 0.9, them2.at(t), 180))
    s.actor(flyer(ART.jet, 'me', m, way.at(t), way.heading(t)))
    s.bar('HEIGHT', 2, 5, (36 - way.at(t)[1]) / 28, { cells: 8 })
    if (t > 2.9) s.label('ABOVE THEM', 80, 20, { size: 1.4, ink: 'accent' })
  }
})

const onePass = tip('one-pass', 'One pass, then leave', 5, 2.75, [
  [0, 'Dive, fire one burst and keep going.'],
  [2.3, 'Don’t turn back. Climb away while you’re fast.'],
], () => {
  const m = 1.05, way = course([[-0.4, 2, 2], [0.8, 22, 13], [1.8, 45, 25], [2.4, 60, 28.5], [3.2, 78, 21], [4.2, 96, 6], [5.2, 110, -8]]), foe = course([[-0.5, 40, 30], [1.9, 66, 30], [5, 92, 34]])
  const gun = [1.1, 1.65], hit = 1.75, late = course([[1.4, -8, 32], [5, 36, 26]])
  return (s, t) => {
    s.layer('clouds', clouds(12))
    wake(s, way, t, 3.5, -0.4, 'me')
    const f = foe.at(t), p = way.at(t)
    if (t < 3.6) s.actor(flyer(ART.jet, 'foe', m, f, t > hit ? 12 + (t - hit) * 14 : 0))
    if (t > 1.4) s.actor(flyer(ART.jet, 'foe', m * 0.8, late.at(t), late.heading(t)))
    s.actor(flyer(ART.jet, 'me', m, p, way.heading(t)))
    for (let k = gun[0]!; k < gun[1]!; k += 0.09) { const o = way.at(k), z = foe.at(k + 0.3); s.round(o[0] + 6, o[1] + 3, z[0], z[1], u(t, k, 0.3), 'smoke', 6) }
    s.boom(f[0] - 2, f[1], t - hit, 0.9); for (let i = 0; i < 9; i++) { const k = t - i * 0.09; if (k > hit) { const q = foe.at(k); s.puff(q[0] - 3, q[1] - i * 0.5, 1 + i * 0.25, 0.6 * (1 - i / 9)) } }
    s.flushSmoke()
    if (show(t, 1, 1.8)) s.label('FIRE ONCE', 66, 13, { size: 1.4 })
    if (show(t, 2.3, 4.7)) s.label('KEEP GOING', 48, 8, { size: 1.4, ink: 'accent' })
  }
})

const keepSpeed = tip('keep-speed', 'Keep your speed', 5.4, 3.5, [
  [0, 'A hard turn burns speed. Ease off and turn wide.'],
  [2.6, 'They’re slow now and can’t get away. You can.'],
], () => {
  const m = 0.85, way = course([[-0.4, -8, 34], [0.8, 20, 35], [1.8, 42, 34], [2.8, 60, 27], [3.6, 70, 17], [4.4, 77, 6], [5.4, 86, -12]])
  // Tight circle, drawn slower and slower
  const c: Pt = [33, 13], turn = (t: number) => 130 - 420 * (1 - Math.exp(-(t + 0.5) * 0.55))
  const foe: Way = { at: (t) => [c[0] + Math.cos(turn(t) * RAD) * 12 + 1.5 * t, c[1] + Math.sin(turn(t) * RAD) * 8.5], heading: (t) => aim(foe.at(t - 0.03), foe.at(t + 0.03)) }
  return (s, t) => {
    s.layer('clouds', clouds(20))
    wake(s, foe, t, 3, 0, 'foe'); wake(s, way, t, 3, -0.4, 'me')
    s.actor(jet(ART.twinTop, 'foe', m, foe, t)); s.actor(jet(ART.jetTop, 'me', m, way, t))
    s.bar('YOU ', 98, 35, 0.95 - ramp(t, 1, 4) * 0.15, { align: 'right', cells: 8 })
    s.bar('THEM', 98, 39, 0.12 + 0.83 * Math.exp(-Math.max(0, t - 0.2) * 0.75), { align: 'right', cells: 8, ink: 'accent' })
    s.label('SPEED', 98, 30.5, { align: 'right', size: 1.2 })
  }
})

const dropFlares = tip('drop-flares', 'Drop flares and turn', 4.8, 2.75, [
  [0, 'Missile behind you. Drop flares and turn away.'],
  [2.4, 'It follows the hottest thing it sees.'],
], () => {
  const m = 1.1, way = course([[-0.5, 34, 30], [0.8, 52, 29], [1.8, 65, 25], [2.6, 71, 17], [3.4, 73, 7], [4.6, 75, -10]]), pops = [1.2, 1.4, 1.6, 1.8], hit = 2.55
  const lure: Pt = [way.at(1.45)[0], way.at(1.45)[1] + 3], mis = course([[0.05, -6, 36], [1.2, 25, 32], [2, 46, 30], [hit, lure[0], lure[1] + 1.5]])
  return (s, t) => {
    s.layer('clouds', clouds(9))
    const me = jet(ART.jetTop, 'me', m, way, t)
    for (let i = 0; i < 12; i++) { const v = i / 12, o = s.at(me, [-7.8 - v * 6, 0]); s.puff(o[0], o[1], 0.8 + v * 0.6, (t < 1.2 ? 1 : 0.4) * (1 - v)) }
    s.actor(me); s.boom(lure[0], lure[1] + 1.5, t - hit, 1.1); s.flushSmoke()
    flares(s, way, t, pops, 2.2); missile(s, mis, t, 0.05, hit, 'accent')
    if (t < 1.2) s.label('MISSILE', 22, 8, { size: 1.6, ink: 'accent' })
    else if (t < hit) s.label('FLARES', 22, 8, { size: 1.6 })
    else s.label('MISSED YOU', 24, 8, { size: 1.5 })
  }
})

const flyHome = tip('fly-home', 'Fly home before it’s too late', 6, 3.2, [
  [0, 'Damaged or empty? Fly home and land.'],
  [2.6, 'Stop on the runway. Repair, reload, go again.'],
], () => {
  const m = 1.35, Y = 33.2, way = course([[-0.4, -8, 12], [0.8, 18, 22], [1.7, 38, 31], [2.1, 47, Y], [2.7, 55, Y], [3, 56, Y], [4.4, 56.4, Y], [5, 66, Y], [5.5, 82, 28], [6.1, 108, 14]])
  return (s, t) => {
    s.layer('far', far(20, 3)); s.layer('soil', soil(flat(36.4), 8), { hide: true })
    for (let x = 28; x < 100; x += 1) s.dot(x, 37, Math.floor(x / 4) % 2 ? '=' : '#', 'smoke', 2)
    const p = way.at(t), run = p[1] > Y - 0.6, h = run ? 0 : way.heading(t), sick = 1 - ramp(t, 3, 4)
    s.actor(flyer(ART.jet, 'me', m, p, clamp(h, -30, 30)))
    for (let i = 1; i < 22; i++) { const k = t - i * 0.07; if (k > -0.4 && k < 3.6) { const q = way.at(k); s.puff(q[0] - 7, q[1] - 1 - i * 0.28, 0.9 + i * 0.13, 0.75 * sick * (1 - i / 22)) } }
    s.flushSmoke()
    if (t < 2.2) s.label('DAMAGED', 66, 9, { size: 1.5, ink: 'accent' })
    if (show(t, 2.7, 4.6)) s.bar('REPAIR', 56, 18, ramp(t, 2.9, 4.2), { cells: 8 })
    if (t > 4.6) s.label('READY', 40, 12, { size: 1.6 })
  }
})

/** missile-hold for helicopters: the same rule, flown from behind a hill. */
const heliHold = tip('heli-missile-hold', 'Hold the sight, then drop back', 6, 3.2, [
  [0, 'Rise just far enough to see the tank, then fire.'],
  [2, 'Hold the sight on it until the missile lands. Then drop.'],
], () => {
  const dur = 6, fire = 1.55, land = 3.85, ground = (x: number) => 36 - 13.5 * Math.exp(-(((x - 43) / 9.5) ** 2))
  const alt = path([[0.3, 26], [1.4, 11.5], [land + 0.1, 11.5], [4.9, 26.5]]), fx = path([[0.2, 95], [4.2, 73]])
  const foe = sideTank({ art: ART.t80, team: 'foe', m: 2.3, dur, flip: true, ground, x: (t) => fx(Math.min(t, land + 0.1)), hits: [land] })
  const heli = (t: number): Actor => ({ art: ART.heli, team: 'me', m: 1.55, x: 17, y: alt(t) + Math.sin(t * 2.6) * 0.35, pitch: -2.5 + (alt(t + 0.05) - alt(t - 0.05)) * 1.5, pose: { roll: t * 21 } })
  return (s, t) => {
    s.layer('far', far(21, 6))
    const h = heli(t), f = foe(t), eye = s.at(h, [5, -0.2]), aimAt = (k: number): Pt => { const q = foe(k); return [q.x, q.y - 3.6] }, p = aimAt(t)
    const from = s.at(heli(fire), [2, -1]), at = (k: number): Pt => { const v = u(k, fire, land - fire), q = aimAt(k); return [lerp(from[0], q[0], v), lerp(from[1], q[1], v) - Math.sin(v * Math.PI) * 1.5 + Math.sin(k * 9) * 0.3] }
    const seen = show(t, 1.2, land)
    if (seen) s.line(eye[0] + 1, eye[1], p[0], p[1], 'accent', { every: 3, tone: 3, c: 'o' })
    s.actor(h); s.actor(f)
    s.layer('soil', soil(ground, 41), { hide: true })
    if (seen) s.mark(p[0], p[1], 6, t, ramp(t, 1.2, 1.6))
    if (t > fire) for (let i = 1; i < 20; i++) { const k = Math.min(t, land) - i * 0.06, age = t - k; if (k > fire && age < 1.4) { const q = at(k); s.puff(q[0], q[1], 0.6 + age * 0.9, 0.5 * (1 - age / 1.4)) } }
    s.boom(p[0], p[1], t - land, 1.2); s.burn(p[0], p[1] + 1, t - land - 0.3, 1.1)
    s.flushSmoke()
    if (t > fire && t < land) { const q = at(t), d = aim(at(t - 0.05), q) * RAD; s.line(q[0] - Math.cos(d) * 3.6, q[1] - Math.sin(d) * 3.6, q[0], q[1], 'me', { c: '#', thick: true }); s.dot(q[0] + 0.5, q[1], '@', 'me') }
    if (show(t, fire, land)) s.label('HOLD', 50, 7, { size: 1.6, ink: 'accent' })
    if (t < 0.9 || t > 4.6) s.label('HIDDEN', 17, 39, { size: 1.4 })
  }
})

/** A helicopter from above: body, tail and a turning rotor. */
function heliTop(s: Stage, p: Pt, heading: number, t: number) {
  const h = heading * RAD, c = Math.cos(h), k = Math.sin(h), at = (x: number, y: number): Pt => [p[0] + x * c - y * k, p[1] + x * k + y * c]
  const bar = (a: Pt, b: Pt, ch: string, thick: boolean) => s.line(a[0], a[1], b[0], b[1], 'me', { c: ch, thick })
  bar(at(-11, 0), at(-3, 0), '=', false); bar(at(-11, -1.8), at(-11, 1.8), '#', false)
  for (const y of [-1.1, 0, 1.1]) bar(at(-3.2, y), at(y ? 3.4 : 4.8, y), '#', true)
  bar(at(0.6, -3.2), at(0.6, 3.2), '%', false)
  s.arc(p[0], p[1], 8.2, 0, 360, 'me', { c: '.', tone: 1, every: 2 })
  for (let i = 0; i < 4; i++) { const a = t * 9 + i * Math.PI / 2; s.line(p[0], p[1], p[0] + Math.cos(a) * 8, p[1] + Math.sin(a) * 8, 'me', { c: '-', tone: 2 }) }
}

const heliFace = tip('heli-face-jet', 'Face the jet and slide sideways', 5.4, 2.7, [
  [0, 'Turn your nose to the jet. Now your weapons reach it.'],
  [1.8, 'Keep sliding sideways. The shells land where you were.'],
], () => {
  const slide = path([[0.6, 12], [4.4, 32]]), me = (t: number): Pt => [28, slide(t)], nose = (t: number) => lerp(170, aim(me(t), way.at(t)), ramp(t, 0.1, 1.2))
  const way = course([[-0.5, 112, 4], [1, 88, 8], [2.4, 62, 9.5], [3.6, 36, 7], [5.4, -12, -6]]), gun = [1.6, 2.5], ahead = 0.45
  return (s, t) => {
    s.layer('clouds', clouds(31))
    for (let y = slide(0.6); y < me(t)[1]; y += 1.4) s.dot(28, y, ':', 'me', 1)
    heliTop(s, me(t), t < 3.3 ? nose(t) : nose(3.3), t)
    s.actor(jet(ART.jetTop, 'foe', 0.95, way, t))
    // Each round is sent at the place the helicopter is in when the trigger is pulled
    for (let k = gun[0]!; k < gun[1]!; k += 0.12) { const o = way.at(k), z = me(k - 0.5); s.round(o[0] - 7, o[1], z[0] + 3, z[1] - 2, u(t, k, ahead), 'accent', 6); s.sparks(z[0] + 3, z[1] - 2, 90, 80, t - k - ahead, 8, 'accent') }
    if (show(t, 0.5, 1.8)) s.label('FACE IT', 50, 32, { size: 1.5 })
    if (show(t, 1.9, 4.9)) s.label('SLIDE', 48, 32, { size: 1.6, ink: 'accent' })
  }
})

const heliAir = tip('heli-air-missile', 'Fire when the jet flies away', 5.4, 3.1, [
  [0, 'Let the jet pass. Then its hot engine points at you.'],
  [1.7, 'Fire now. The missile follows the engine.'],
], () => {
  const ground = (x: number) => 36.5 - 8 * Math.exp(-(((x - 14) / 13) ** 2)), way = course([[-0.5, -14, 9], [0.8, 18, 8], [2, 50, 10], [3.2, 72, 12], [4.2, 88, 12.5], [5.6, 112, 13]])
  const fire = 1.8, hit = 3.9, end = way.at(hit)
  const heli = (t: number): Actor => ({ art: ART.heli, team: 'me', m: 1.45, x: 17, y: 22 + Math.sin(t * 2.4) * 0.4, pitch: -2, pose: { roll: t * 21 } })
  const from = (() => { const h = heli(fire); return [h.x + 4, h.y + 1] as Pt })(), mis = course([[fire, from[0], from[1]], [2.4, 36, 20], [3.1, 60, 15.5], [hit, end[0] - 5, end[1]]])
  return (s, t) => {
    s.layer('far', far(23, 9)); s.layer('soil', soil(ground, 17), { hide: true })
    s.actor(heli(t))
    if (t < hit + 0.25) s.actor(jet(ART.jet, 'foe', 1, way, t))
    // The hot engine
    if (t > 0.9 && t < hit) for (let i = 0; i < 7; i++) { const q = way.at(t), h = way.heading(t) * RAD, v = 7 + i * 0.7; s.dot(q[0] - Math.cos(h) * v, q[1] - Math.sin(h) * v + (hash(i + Math.floor(t * 14)) - 0.5) * 0.8, '*', 'accent', i < 4 ? 3 : 1) }
    if (show(t, 1.1, hit)) { const q = way.at(t); s.mark(q[0], q[1], 6.5, t, ramp(t, 1.1, 1.6)) }
    if (t > fire) for (let i = 1; i < 16; i++) { const k = Math.min(t, hit) - i * 0.07, age = t - k; if (k > fire && age < 1.3) { const q = mis.at(k); s.puff(q[0], q[1], 0.6 + age * 0.8, 0.45 * (1 - age / 1.3)) } }
    s.boom(end[0], end[1], t - hit, 1.3); s.flushSmoke()
    missile(s, mis, t, fire, hit, 'me', 0.3)
    if (show(t, 1.7, hit)) s.label('FIRE', 50, 29, { size: 1.6, ink: 'accent' })
  }
})

// ---- Beyond visual range: every one starts from the same picture, you on the left and them on the right, seen from above

const bvrClimb = tip('bvr-climb', 'Climb at the side of the map', 6, 4.4, [
  [0, 'Climb along the edge of the map, away from the middle.'],
  [3, 'From high up your missiles fly much further.'],
], () => {
  const m = 0.72, way = course([[-0.5, 4, 27], [0.6, 12, 18], [1.6, 26, 9.5], [3, 46, 8], [4.6, 68, 9.5], [6.1, 84, 18]]), up = path([[0, 0.08], [4.2, 1]])
  const mid = [0, 1, 2].map((i) => course([[-0.5, 100 + i * 6, 24 + i * 5.5], [6, 60 + i * 5, 24 + i * 5.5]]))
  const pals = [0, 1].map((i) => course([[-0.5, 2 - i * 5, 30 + i * 5], [6, 38 - i * 3, 28 + i * 5]]))
  return (s, t) => {
    // The map: a frame and its squares
    for (let x = 1; x <= 99; x += 14) s.line(x, 1, x, 41, 'world', { every: 3, tone: 0, c: '.' })
    for (let y = 1; y <= 41; y += 10) s.line(1, y, 99, y, 'world', { every: 3, tone: 0, c: '.' })
    s.line(1, 0.5, 99, 0.5, 'world', { tone: 2, c: '=' })
    wake(s, way, t, 6, -0.5, 'me')
    for (const p of pals) s.actor(jet(ART.jetTop, 'me', 0.4, p, t))
    for (const p of mid) s.actor(jet(ART.twinTop, 'foe', 0.4, p, t))
    s.actor(jet(ART.jetTop, 'me', m, way, t))
    s.bar('HEIGHT', 2, 39.5, up(t), { cells: 8 })
    if (show(t, 1, 5.8)) s.label('MAP EDGE', 84, 3.6, { size: 1.2 })
    if (show(t, 1, 5.8)) s.label('THE FIGHT', 84, 39.5, { size: 1.2, ink: 'accent' })
  }
})

const bvrLaunch = tip('bvr-launch', 'Fire when they fly towards you', 5.2, 3.3, [
  [0, 'Fire at a jet that flies towards you. It meets your missile.'],
  [2.7, 'A jet that flies away outruns it.'],
], () => {
  const m = 0.78, up = 10.5, low = 32.5, fire = 0.55
  const me = (y: number): Way => ({ at: (t) => [9 + t * 1.2, y], heading: () => 0 })
  const near: Way = { at: (t) => [94 - t * 11, up], heading: () => 180 }, away: Way = { at: (t) => [48 + t * 11, low], heading: () => 0 }
  // The motor burns out, then the missile only gets slower
  const fast = (a: number) => (a < 1 ? 15 + a * 15 : 30 * Math.exp(-(a - 1) * 0.85)), end = 4.35
  const one = chase(fire, 5.2, [17, up], 0, () => [200, up], fast), two = chase(fire, 5.2, [17, low], 0, (t) => [200, low + Math.max(0, t - 3) ** 2 * 40], fast, 1.1)
  let hit = fire; while (hit < 5 && one.at(hit)[0] < near.at(hit)[0] - 6) hit += 1 / 60
  return (s, t) => {
    s.layer('clouds', clouds(31))
    s.line(s.x0, 21.5, s.x1, 21.5, 'world', { every: 2, tone: 1, c: '-' })
    for (const y of [up, low]) s.actor(jet(ART.jetTop, 'me', m, me(y), t))
    if (t < hit + 0.25) s.actor(jet(ART.twinTop, 'foe', m, near, t))
    s.actor(jet(ART.twinTop, 'foe', m, away, t))
    missile(s, one, t, fire, hit, 'smoke'); missile(s, two, t, fire, end, 'smoke')
    const h = near.at(hit)
    s.boom(h[0], h[1], t - hit, 1.35); s.burn(h[0], h[1], t - hit - 0.3)
    s.flushSmoke()
    s.label(t < hit + 0.2 ? 'TOWARDS YOU' : 'HIT', t < hit + 0.2 ? 50 : 72, 2.5, { size: 1.4, ink: t < hit + 0.2 ? 'smoke' : 'accent' })
    s.label(t < 3 ? 'AWAY FROM YOU' : 'TOO SLOW', 50, 41, { size: 1.4 })
  }
})

const bvrCrank = tip('bvr-crank', 'Fire, then turn partly away', 6, 3.3, [
  [0, 'Fire, then turn until they sit at the edge of your radar.'],
  [2.6, 'You still guide the missile, and theirs has further to fly.'],
], () => {
  const m = 0.85, way = course([[-0.5, 6, 21], [1, 20, 21.5], [2, 29.5, 24], [3.4, 41.5, 30], [4.8, 53, 36.2], [6, 62.5, 41.5]]), foe: Way = { at: (t) => [94 - t * 5, 11 + t * 0.6], heading: () => 173 }, fire = 0.7
  const mis = chase(fire, 6, [25, 21], -8, (t) => foe.at(t), () => 18), half = 60
  let hit = fire; while (hit < 5.9 && Math.hypot(mis.at(hit)[0] - foe.at(hit)[0], mis.at(hit)[1] - foe.at(hit)[1]) > 4) hit += 1 / 60
  return (s, t) => {
    s.layer('clouds', clouds(41))
    const p = way.at(t), f = foe.at(t), h = way.heading(t)
    if (t < hit) beam(s, p, h, half, 74, t, 'me', 2)
    if (t < hit) s.line(p[0], p[1], f[0], f[1], 'smoke', { every: 4, tone: 1 })
    wake(s, way, t, 3, -0.5, 'me')
    if (t < hit + 0.25) s.actor(jet(ART.twinTop, 'foe', m, foe, t))
    s.actor(jet(ART.jetTop, 'me', m, way, t))
    missile(s, mis, t, fire, hit, 'smoke'); s.boom(foe.at(hit)[0], foe.at(hit)[1], t - hit, 1.3)
    s.flushSmoke()
    if (t < hit) s.mark(f[0], f[1], 8, t, ramp(t, 0, 0.6))
    s.label(t < 1 ? '1 FIRE' : t < hit ? '2 TURN, KEEP LOCK' : '3 HIT', 3, 3.5, { size: 1.4, align: 'left', ink: t < hit ? 'smoke' : 'accent' })
  }
})

const bvrDefend = tip('bvr-defend', 'Defend against a radar missile', 6, 4, [
  [0, 'Warning. Turn until the missile is straight off your wing.'],
  [2.4, 'Dive and drop chaff. The missile goes for the chaff.'],
], () => {
  const m = 0.95, way = course([[-0.5, 40, 21], [0.7, 52, 21.5], [1.5, 58.5, 17.5], [2.2, 60.5, 11], [3.4, 60.5, 0], [4.4, 60.5, -10], [6, 60.5, -26]])
  // Flown from the bottom instead: more room for the dive
  const w: Way = { at: (t) => { const p = way.at(t); return [p[0], 42 - p[1] * 0.82 - 8] }, heading: (t) => aim(w.at(t - 0.03), w.at(t + 0.03)) }
  const pops = [2.5, 2.7, 2.9, 3.1], cloud = w.at(2.45), foe: Way = { at: (t) => [98 - t * 0.6, 14], heading: () => 176 }
  const mis = chase(0.3, 6, [88, 14.6], 176, (t) => (t < 2.8 ? w.at(t) : [cloud[0], cloud[1] + 1]), () => 9), hit = 4.2
  return (s, t) => {
    s.layer('field', field(23, 90))
    wake(s, w, t, 2.5, -0.5, 'me')
    const p = w.at(t), sink = ramp(t, 2.1, 4.2)
    s.actor(jet(ART.twinTop, 'foe', m * 0.8, foe, t))
    s.actor(jet(ART.jetTop, 'me', m * (1 - sink * 0.25), w, t))
    chaff(s, w, t, pops); missile(s, mis, t, 0.3, hit, 'accent')
    const b = mis.at(hit); s.boom(b[0], b[1], t - hit, 1); s.flushSmoke()
    if (t < 2.8) s.mark(p[0], p[1], 8.5, t, ramp(t, 0.1, 0.7))
    s.bar('HEIGHT', 2, 39.5, 1 - sink * 0.85, { cells: 8 })
    const step = t < 0.8 ? 'WARNING' : t < 2.1 ? '1 TURN SIDE-ON' : t < 2.7 ? '2 DIVE' : t < hit + 0.1 ? '3 CHAFF' : 'MISSED YOU'
    s.label(step, 3, 4, { size: 1.5, align: 'left', ink: t < 0.8 ? 'accent' : 'smoke' })
  }
})

const bvrLow = tip('bvr-low', 'Get low and hide in the ground', 5.4, 3.7, [
  [0, 'Dive until you skim the ground, below 60 metres.'],
  [2.8, 'A radar missile loses you there and hits the ground.'],
], () => {
  const m = 1.1, g = (x: number) => 37.5 + Math.sin(x * 0.13) * 0.7, way = course([[-0.5, 8, 8], [0.6, 22, 13], [1.6, 38, 26.5], [2.3, 50, 32.4], [3.2, 64, 33.2], [4.4, 84, 33.4], [5.6, 106, 33]]), hit = 3.55
  const mis = course([[0.3, -6, 3], [1.4, 14, 8], [2.4, 32, 20], [3, 43, 29], [hit, 53, 37.2]])
  return (s, t) => {
    s.layer('far', far(24, 12)); s.layer('soil', soil(g, 22), { hide: true })
    const p = way.at(t), h = way.heading(t)
    s.line(s.x0, 28.6, s.x1, 28.6, 'smoke', { every: 2, tone: 1, c: '-' })
    s.label('60 m', 93, 25.6, { size: 1.3 })
    s.actor(flyer(ART.jet, 'me', m, p, h)); missile(s, mis, t, 0.3, hit, 'accent')
    s.boom(53, 36.4, t - hit, 1.2); s.dust(53, 37, t - hit, 1.4)
    if (t > 2) for (let i = 0; i < 6; i++) s.puff(p[0] - 9 - i * 2.4, 36.8 - i * 0.2, 0.8 + i * 0.25, 0.3 * (1 - i / 6))
    s.flushSmoke()
    if (t < 2.5) { s.mark(p[0], p[1], 8, t, ramp(t, 0.1, 0.7)); s.label('LOCKED', 62, 8, { size: 1.5, ink: 'accent' }) } else s.label('LOST YOU', 62, 8, { size: 1.5 })
  }
})

// ---- Ships

function trailOf(s: Stage, a: Actor, len: number) {
  const e = (a.pose?.rot ?? 0) * RAD, o = s.at(a, [-10.6, 0])
  for (let i = 0; i < len; i++) for (const side of [-1, 1]) s.dot(o[0] - Math.cos(e) * i * 0.9 - Math.sin(e) * side * (0.8 + i * 0.16), o[1] - Math.sin(e) * i * 0.9 + Math.cos(e) * side * (0.8 + i * 0.16), i % 2 ? '~' : '-', 'smoke', i < len / 2 ? 2 : 0)
}
const turnBetween = tip('turn-between-salvos', 'Turn after every salvo', 6, 2.75, [
  [0, 'They aim at the place you’re heading for.'],
  [2, 'Change course while the shells fly. They land in empty water.'],
], () => {
  const m = 1.15, way = course([[-1, -6, 28], [0.8, 16, 28], [1.8, 28, 25], [2.8, 38, 18], [3.8, 48, 15.5], [4.8, 60, 20], [6, 75, 29]]), foeAt: Pt = [90, 5]
  const salvos = [{ k: 0.7, at: [44, 31] as Pt, from: [16, 28] as Pt }, { k: 3.1, at: [62, 4.5] as Pt, from: way.at(3.1) }], fly = 1.7
  return (s, t) => {
    sea(s, t)
    const p = way.at(t), me: Actor = { art: ART.ship, team: 'me', m, x: p[0], y: p[1], pose: { rot: way.heading(t), turret: aim(p, foeAt) } }
    trailOf(s, me, 14); s.actor(me)
    salvos.forEach((v, i) => {
      if (show(t, v.k - 0.5, v.k + fly)) { s.line(v.from[0], v.from[1], v.at[0], v.at[1], 'accent', { every: 3, tone: 1 }); s.mark(v.at[0], v.at[1], 7, t, ramp(t, v.k - 0.5, v.k)) }
      for (let j = 0; j < 4; j++) {
        const k = v.k + j * 0.09, to: Pt = [v.at[0] + [-5, 3, -1, 6][j]!, v.at[1] + [1, -3, 3, 1.5][j]!], age = t - k - fly, z: Pt = [104, -6 + i * 2]
        s.round(z[0], z[1], to[0], to[1], (t - k) / fly, 'accent', 8)
        if (age > 0 && age < 1.4) { const q = age / 1.4, h = Math.sin(Math.min(1, q * 1.4) * Math.PI) * 6; s.puff(to[0], to[1] - h * 0.4, 2 + q * 1.4, 1 - q); s.sparks(to[0], to[1], -90, 60, age, 18, 'smoke', 8) }
      }
    })
    s.flushSmoke()
    if (show(t, 0.3, 2.2)) s.label('THEY AIM HERE', 72, 31, { size: 1.3, ink: 'accent' })
    if (show(t, 2.4, 5.7)) s.label('MISSED', 24, 9, { size: 1.5 })
  }
})

const combTorpedoes = tip('comb-torpedoes', 'Turn your bow to torpedoes', 5.6, 3.7, [
  [0, 'Side on, you’re a long target.'],
  [1.4, 'Turn the bow towards them. They pass on both sides.'],
], () => {
  const m = 1.25, rot = path([[0.5, -90], [2.3, 0]]), x = path([[0.8, 26], [5.6, 38]]), y = path([[-0.6, 23], [3, 20]]), rows = [2.5, 12.5, 28, 38]
  return (s, t) => {
    sea(s, t)
    const r = rot(t), me: Actor = { art: ART.ship, team: 'me', m, x: x(t), y: y(t), pose: { rot: r, turret: r } }
    trailOf(s, me, 12); s.actor(me)
    rows.forEach((v, i) => {
      const q = 96 - (t + 0.2) * 19 + [3, 0, 2, -2][i]!
      for (let j = 0; j < 30; j++) s.dot(q + 4 + j * 0.8, v + Math.sin(j + i) * 0.25, j % 3 ? '-' : 'o', 'accent', j < 10 ? 2 : j < 20 ? 1 : 0)
      s.line(q, v, q + 4, v, 'accent', { c: '#', thick: true }); s.dot(q - 0.5, v, '@', 'accent')
    })
    if (show(t, 0, 1.2)) { s.line(39, 9, 39, 37, 'smoke', { tone: 3 }); s.label('LONG TARGET', 58, 20, { size: 1.3 }) }
    if (show(t, 3, 5.4)) s.label('THEY PASS', 74, 20, { size: 1.5 })
  }
})

/** A gun ship from the side, afloat at y = 0. `all` kicks back both front turrets, otherwise only the first. */
const shipSide = (all: boolean): Art => ({
  id: all ? 'ship-side-all' : 'ship-side', box: [-12.4, 9, 12.6, -0.8], muzzle: [9.4, 2.5], pivot: [6.6, 2.5],
  draw: (g, p) => {
    const poly = (v: number, ...pts: Pt[]) => { const n = Math.round(v * 255); g.fillStyle = `rgb(${n},${n},${n})`; g.beginPath(); pts.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.closePath(); g.fill() }
    const box = (v: number, x: number, y: number, w: number, h: number) => poly(v, [x, y], [x + w, y], [x + w, y + h], [x, y + h])
    poly(0.5, [-11.4, 1.7], [-10.8, -0.5], [9.6, -0.5], [11.8, 2.3], [7, 1.8], [-4, 1.6]); box(0.95, -11.2, 1.45, 19.6, 0.22); box(0.2, -10.6, 0.2, 20.4, 0.2)
    box(0.7, -4.4, 1.7, 7, 1.3); box(0.85, -0.2, 3, 2.4, 2); box(0.15, 0.4, 4, 1.7, 0.35); box(1, 0.3, 5, 1.3, 1); box(0.8, 0.75, 6, 0.24, 2.6); box(0.8, 0, 7.4, 1.8, 0.22)
    poly(0.75, [-3.6, 3], [-3.4, 5.4], [-2.1, 5.4], [-1.7, 3]); box(0.2, -3.4, 4.7, 1.3, 0.3)
    const turret = (x: number, y: number, dir: number, lift: number, back: number) => {
      g.save(); g.translate(x, y); g.scale(dir, 1); g.save(); g.translate(0.4, 0.15); g.rotate(lift * RAD); box(1, -back, -0.17, 2.7, 0.34); g.restore()
      poly(0.92, [-1.1, -0.55], [1, -0.55], [0.8, 0.45], [-0.9, 0.6]); g.restore()
    }
    const lift = p.gun ?? 0, back = (p.recoil ?? 0) * 0.8
    turret(-7, 2.2, -1, 0, 0); turret(4, 3.3, 1, lift, all ? back : 0); turret(6.6, 2.35, 1, lift, back)
  },
})
/** range-first for ships: one turret finds the range, then the rest fire. */
const shipRange = tip('ship-range-first', 'Find the range, then fire the rest', 6, 4.6, [
  [0, 'Fire one turret first and watch where it lands.'],
  [1.8, 'It fell short. Add range, then fire the rest.'],
], () => {
  const water = 33, one = 0.6, two = 3.2, fly = 1.15, m = 1.45, short: Pt = [60, water], foeAt: Pt = [87, water], single = shipSide(false), both = shipSide(true)
  const gun = path([[1.95, 9], [2.8, 21]]), bob = (t: number, k: number) => Math.sin(t * 1.5 + k) * 0.25
  const me = (t: number): Actor => ({ art: t < 2 ? single : both, team: 'me', m, x: 18, y: water + bob(t, 0), pose: { gun: gun(t), recoil: Math.max(recoil(t - one), recoil(t - two)) } })
  // Two shells from each turret
  const tips: Pt[] = [[6.6, 2.5], [4, 3.45]], shells = [
    { k: one, g: 0, to: [short[0] - 2, water] as Pt, high: 11 }, { k: one + 0.08, g: 0, to: [short[0] + 2.5, water] as Pt, high: 11 },
    ...[-6, -1.5, 2.5, 6].map((d, i) => ({ k: two + i * 0.07, g: i % 2, to: [foeAt[0] + d, water - 2.5 - (i % 3)] as Pt, high: 19 })),
  ]
  return (s, t) => {
    // The water line, and the swell in front of it
    for (let i = 0; i < 6; i++) for (let x = s.x0; x < s.x1; x += s.cell[0] * (i ? 3 + (i % 2) : 1)) { const v = Math.sin(x * 0.35 + t * 1.3 + i * 2); if (!i || v > 0.1) s.dot(x, water + 0.6 + i * 1.9, v > 0.55 ? '~' : '-', 'world', i ? 0 : 2) }
    const a = me(t), f: Actor = { art: single, team: 'foe', m: 0.85, x: foeAt[0], y: water + bob(t, 2), flip: true, pose: { gun: 12 } }
    s.actor(f); s.actor(a)
    const ends = (k: number, g: number): Pt => { const e = gun(k) * RAD, c = tips[g]!; return s.at(me(k), [c[0] + 0.4 + Math.cos(e) * 2.7, c[1] + Math.sin(e) * 2.7]) }
    for (const [k, g] of [[one, 0], [two, 0], [two + 0.07, 1]] as const) { const z = ends(k, g); s.blast(z[0], z[1], -gun(k), t - k, 0.9) }
    for (const q of shells) {
      const z = ends(q.k, q.g), v = u(t, q.k, fly), age = t - q.k - fly, on = (w: number): Pt => [lerp(z[0], q.to[0], w), lerp(z[1], q.to[1], w) - Math.sin(w * Math.PI) * q.high]
      if (v > 0 && v < 1) { for (let i = 1; i < 12; i++) if (v - i * 0.018 > 0) { const p = on(v - i * 0.018); s.dot(p[0], p[1], i < 5 ? '=' : '-', 'smoke', i < 5 ? 2 : 0) } const p = on(v), b = on(Math.max(0, v - 0.035)); s.line(b[0], b[1], p[0], p[1], 'smoke', { c: '#', thick: true }) }
      if (q.k < 2) { if (age > 0 && age < 1.5) { const w = age / 1.5, h = Math.sin(Math.min(1, w * 1.15) * Math.PI) * 11; for (let i = 0; i < 6; i++) s.puff(q.to[0], water - (h * i) / 5, 1.5 + w * 0.8 - i * 0.12, 1.1 * (1 - w)); s.sparks(q.to[0], water, -90, 50, age, 16, 'smoke', 12) } }
      else s.boom(q.to[0], q.to[1], age, 0.8)
    }
    s.burn(foeAt[0], water - 3, t - two - fly - 0.3, 1.2)
    s.flushSmoke()
    if (show(t, one + fly + 0.2, two)) { s.line(short[0] + 5, water - 3, 78, water - 3, 'accent', { every: 2 }); s.dot(78, water - 3, 'x', 'accent'); s.label('SHORT', short[0], 15, { size: 1.5, ink: 'accent' }) }
    s.label(t < one + fly + 0.2 ? '1 TEST SHOT' : t < two ? '2 ADD RANGE' : '3 FIRE THE REST', 3, 4, { size: 1.5, align: 'left' })
    if (t > two + fly + 0.2) s.label('HIT', 87, 12, { size: 1.6, ink: 'accent' })
  }
})

export const TIPS: Scene[] = [
  nearCover, waitListen, shootReloadBack, moveAfterShots, shootBreech, trackThenSide, waitTheirShot, smokeAndLeave, sideOnly, rangeFirst, keepFront, leaveTwo, circleGun, missileHold, stayWithTeam,
  climbSide, onePass, keepSpeed, dropFlares, flyHome, heliHold, heliFace, heliAir, bvrClimb, bvrLaunch, bvrCrank, bvrDefend, bvrLow, turnBetween, combTorpedoes, shipRange,
]
