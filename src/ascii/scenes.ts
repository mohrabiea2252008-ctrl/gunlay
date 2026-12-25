/** The lessons. Times are seconds, places are page units (100 by 42). Captions are data and are shown as text by the component. */
import { ART, SHIP_GUNS } from './art'
import { aim, bush, far, field, fixed, flyer, house, mix, roof, sea, show, sideTank, soil, topTank, tree } from './cast'
import { RAD, clamp, course, glance, hash, heavy, lerp, path, ramp, recoil, strike, type Caption, type Pt } from './math'
import type { Scene } from './player'
import type { Actor, Stage } from './stage'
import { TIPS } from './tips'

const flat = (y: number) => () => y
/** Captions written in seconds. */
const lines = (dur: number, list: [number, string][]): Caption[] => list.map(([t, text]) => ({ at: t / dur, text }))
const still: (p: Pt) => (t: number) => Pt = (p) => () => p
const u = (t: number, from: number, secs: number) => (t - from) / secs

const angle: Scene = {
  id: 'angle', title: 'Angle the hull', duration: 8.6, still: 0.345,
  captions: lines(8.6, [
    [0, 'Seen from above. The enemy gun is on the right.'],
    [0.9, 'Turn the hull about 30 degrees and keep the gun on them.'],
    [2.6, 'The round meets the plate at a slant and skids off.'],
    [4.4, 'Turn too far and the side faces them almost square.'],
    [6.2, 'Now the same round goes straight in.'],
  ]),
  setup: () => {
    const m = 3.4, c: Pt = [27, 22], half = ART.tankTop.half!
    const turn = path([[0.7, 0], [2.0, 30], [4.4, 30], [5.8, 70]])
    const me = topTank({ team: 'me', m, at: still(c), rot: turn, turret: fixed(0) })
    const foe = topTank({ art: ART.foeTop, team: 'foe', m, at: still([85, 22]), rot: fixed(180), turret: fixed(180), fires: [2.35, 6.05] })
    const hitAt = (t: number): Pt => [c[0] + strike(turn(t), half[0], half[1]).x * m, c[1]]
    const one = hitAt(3), two = hitAt(6.5), out = glance([-1, 0], [Math.cos(30 * RAD), Math.sin(30 * RAD)])
    return (s, t) => {
      s.layer('field', field(3))
      const a = me(t), f = foe(t), gun = s.muzzle(f), now = turn(t)
      if (t < 6.5) s.line(c[0] + 16, c[1], gun[0] - 1, c[1], 'world', { every: 3, tone: 1 })
      s.actor(a); s.actor(f)
      if (now > 3) {
        s.arc(c[0], c[1], 23, 0, now, t > 4.6 ? 'accent' : 'smoke', { c: 'o', tone: 3 })
        const e = now * RAD
        s.line(c[0] + Math.cos(e) * 13.5, c[1] + Math.sin(e) * 13.5, c[0] + Math.cos(e) * 25, c[1] + Math.sin(e) * 25, 'smoke', { every: 2, tone: 1 })
        s.label(`${Math.round(now)}\u00b0`, c[0] + Math.cos(e / 2) * 28, c[1] + Math.sin(e / 2) * 28, { ink: t > 4.6 ? 'accent' : 'smoke', size: 1.3 })
      }
      s.blast(gun[0], gun[1], 180, t - 2.35); s.blast(gun[0], gun[1], 180, t - 6.05)
      s.round(gun[0], c[1], one[0], one[1], u(t, 2.35, 0.5), 'accent')
      s.round(one[0], one[1], one[0] + out[0] * 34, one[1] + out[1] * 34, u(t, 2.85, 0.75), 'accent')
      s.sparks(one[0], one[1], aim([0, 0], out), 70, t - 2.85)
      s.round(gun[0], c[1], two[0], two[1], u(t, 6.05, 0.45), 'accent')
      s.boom(c[0] + 2, c[1], t - 6.5, 1.25); s.burn(c[0], c[1], t - 6.75, 1.1)
      s.flushSmoke()
      if (show(t, 2.95, 4.5)) s.label('BOUNCED', 52, 7, { size: 1.5 })
      if (show(t, 3.1, 4.5)) s.label('path through the side plate: 2x as thick', 52, 11)
      if (t > 6.6) { s.label('PENETRATED', 52, 7, { ink: 'accent', size: 1.5 }); s.label('only 1.1x as thick', 52, 11) }
    }
  },
}

const hullDown: Scene = {
  id: 'hull-down', title: 'Hull-down', duration: 8.4, still: 0.42,
  captions: lines(8.4, [
    [0, 'Drive up behind a rise and stop early.'],
    [2.3, 'Only the turret shows. The dirt covers your hull.'],
    [3.3, 'Their round at your hull hits the hill.'],
    [4.4, 'Your gun clears the crest, so you can still hit them.'],
    [6, 'Roll back to reload where nothing can see you.'],
  ]),
  setup: () => {
    const dur = 8.4, m = 3.3
    const ground = (x: number) => 35.4 - 1.2 * heavy(ramp(x, 6, 22)) - 5.9 * heavy(ramp(x, 38, 49)) + 7.1 * heavy(ramp(x, 50, 68))
    const me = sideTank({ art: ART.abrams, team: 'me', m, dur, ground, x: path([[0.1, -4], [2.3, 26], [6, 26], [7.9, 8]]), gun: path([[2.5, 0], [3.2, -2]]), fires: [4.6] })
    const foe = sideTank({ art: ART.t80, team: 'foe', m, dur, flip: true, ground, x: fixed(86), gun: fixed(1), fires: [2.95], hits: [4.98] })
    return (s, t) => {
      s.layer('far', far(20, 2))
      const a = me(t), f = foe(t), gun = s.muzzle(f), mine = s.muzzle(a), hit = s.at(f, ART.t80.zones!.turretFront!)
      const crest: Pt = [51.5, ground(51.5)]
      s.actor(a); s.actor(f)
      s.layer('soil', soil(ground), { hide: true })
      if (show(t, 1.9, 4.4)) {
        s.line(gun[0] - 1, gun[1], crest[0], crest[1] - 0.6, 'smoke', { every: 3, tone: 2 })
        s.line(49, 28.2, 30, 30.2, 'world', { every: 5, tone: 0 })
        s.label('hull hidden', 27, 38.6); s.label('turret only', 25, 21.5)
      }
      s.blast(gun[0], gun[1], 180, t - 2.95)
      s.round(gun[0], gun[1], crest[0], crest[1], u(t, 2.95, 0.42), 'accent')
      s.boom(crest[0], crest[1], t - 3.37, 0.55); s.dust(crest[0], crest[1], t - 3.4, 1.2); s.sparks(crest[0], crest[1], -80, 110, t - 3.37, 24, 'world', 13)
      s.blast(mine[0], mine[1], 0, t - 4.6); s.dust(mine[0] - 6, ground(44), t - 4.6, 0.8)
      s.round(mine[0], mine[1], hit[0], hit[1], u(t, 4.6, 0.38), 'smoke')
      s.boom(hit[0], hit[1], t - 4.98, 0.9, 'smoke'); s.burn(f.x, f.y - 6.5, t - 5.2, 1.2)
      s.flushSmoke()
    }
  },
}

const sideScrape: Scene = {
  id: 'side-scrape', title: 'Side-scrape', duration: 8.2, still: 0.5,
  captions: lines(8.2, [
    [0, 'Seen from above. A corner building stands between you and them.'],
    [0.9, 'Keep the nose behind the wall and back out at a shallow angle.'],
    [2.8, 'They see one long side at a steep slant.'],
    [3.9, 'The round skids along it. Your front never showed.'],
    [5.3, 'Turn the turret, not the hull, and answer.'],
  ]),
  setup: () => {
    const m = 3.05
    const rot = path([[0.7, 0], [2.5, -20]])
    const x = path([[0.9, 31], [2.8, 30.5]]), y = path([[0.9, 13.5], [2.8, 22.3]])
    const me = topTank({ team: 'me', m, at: (t) => [x(t), y(t)], rot, turret: path([[2.6, -20], [3.4, 4], [5, 4], [5.6, 3]]), fires: [5.9] })
    const foe = topTank({ art: ART.foeTop, team: 'foe', m, at: still([87, 27]), rot: fixed(180), turret: fixed(180), fires: [3.4] })
    const hit: Pt = [32.5, 27.1], out = glance([-1, 0], [Math.cos(20 * RAD), -Math.sin(20 * RAD)])
    return (s, t) => {
      s.layer('field', field(8, 90))
      s.layer('street', (g) => { g.fillStyle = 'rgb(90,90,90)'; for (let i = -8; i < 30; i++) g.fillRect(i * 7, 36.5, 3.4, 0.5) })
      const a = me(t), f = foe(t), gun = s.muzzle(f)
      
      s.actor(a); s.actor(f)
      s.layer('roof', (g, v) => roof(g, 46.5, v.y0 - 2, 19, 23.6 - v.y0), { hide: true })
      // Everything above this line is out of their sight
      if (show(t, 1.2, 3.9)) { const k = (21.8 - gun[1]) / (46.5 - gun[0]); s.line(gun[0] - 1, gun[1] - k, 14, gun[1] + k * (14 - gun[0]), 'smoke', { every: 3, tone: 2 }) }
      const mine = s.muzzle(a), target: Pt = [87 - 3.5 * m, 26]
      s.blast(gun[0], gun[1], 180, t - 3.4)
      s.round(gun[0], gun[1], hit[0], hit[1], u(t, 3.4, 0.5), 'accent')
      s.round(hit[0], hit[1], hit[0] + out[0] * 38, hit[1] + out[1] * 38, u(t, 3.9, 0.7), 'accent')
      s.sparks(hit[0], hit[1], aim([0, 0], out), 60, t - 3.9, 22)
      s.blast(mine[0], mine[1], 3, t - 5.9)
      s.round(mine[0], mine[1], target[0], target[1], u(t, 5.9, 0.42), 'smoke')
      s.boom(target[0], target[1], t - 6.32, 1, 'smoke'); s.burn(86, 26, t - 6.5)
      s.flushSmoke()
      if (show(t, 1.6, 3.8)) s.label('they can’t see this part', 20, 5)
      if (show(t, 4, 5.8)) s.label('BOUNCED', 34, 38.5, { size: 1.5 })
    }
  },
}

const peek: Scene = {
  id: 'peek-reverse', title: 'Peek, fire, reverse', duration: 8.6, still: 0.23,
  captions: lines(8.6, [
    [0, 'Wait behind hard cover until the gun is loaded.'],
    [0.7, 'Roll out just far enough to clear the barrel. Fire.'],
    [2.2, 'Reverse at once. Their round finds the wall.'],
    [3.6, 'Reload where they can’t hit you.'],
    [5.7, 'Loaded. Go again.'],
  ]),
  setup: () => {
    const dur = 8.6, m = 3.3, ground = flat(35)
    const me = sideTank({ art: ART.t80, team: 'me', m, dur, ground, x: path([[0.3, 11], [1.7, 34], [2.15, 34], [3.4, 11], [5.6, 11], [6.9, 34], [7.4, 34], [8.6, 14]]), fires: [1.95, 7.1] })
    const foe = sideTank({ art: ART.wedge, team: 'foe', m, dur, flip: true, ground, x: fixed(87), gun: path([[1.4, 6], [2.2, 0]]), fires: [2.75], hits: [2.35, 7.48] })
    return (s, t) => {
      s.layer('far', far(18, 5))
      const a = me(t), f = foe(t), gun = s.muzzle(f), mine = s.muzzle(a), hit = s.at(f, ART.wedge.zones!.hullFront!), wall: Pt = [34.5, 29]
      s.actor(a); s.actor(f)
      s.layer('soil', soil(ground, 4), { hide: true })
      s.layer('house', (g, v) => house(g, v.x0 - 2, 8, 34 - v.x0 + 2, 27.4), { hide: true })
      s.blast(mine[0], mine[1], 0, t - 1.95); s.blast(mine[0], mine[1], 0, t - 7.1)
      s.round(mine[0], mine[1], hit[0], hit[1], u(t, 1.95, 0.4), 'smoke'); s.sparks(hit[0], hit[1], 200, 160, t - 2.35, 20, 'smoke')
      s.blast(gun[0], gun[1], 180, t - 2.75)
      s.round(gun[0], gun[1], wall[0], wall[1], u(t, 2.75, 0.5), 'accent')
      s.boom(wall[0], wall[1], t - 3.25, 0.8); s.sparks(wall[0], wall[1], -40, 120, t - 3.25, 26, 'world', 15)
      s.round(mine[0], mine[1], hit[0], hit[1], u(t, 7.1, 0.38), 'smoke'); s.boom(hit[0], hit[1], t - 7.48, 1.1, 'smoke'); s.burn(f.x, f.y - 7, t - 7.6)
      s.flushSmoke()
      const load = t < 1.95 || t > 7.1 ? (t < 1.95 ? 1 : 0) : ramp(t, 1.95, 5.6)
      s.bar('RELOAD', 1.5, 4.2, load)
      if (load === 1) s.label('READY', 38, 4.2, { align: 'left' })
      if (show(t, 3.3, 4.8)) s.label('missed you', 49, 24)
    }
  },
}

const flank: Scene = {
  id: 'flank', title: 'Flank', duration: 7.8, still: 0.6,
  captions: lines(7.8, [
    [0, 'Their thick front points at your teammate.'],
    [1.3, 'Go wide behind cover. Don’t shoot yet.'],
    [3.6, 'Come out level with their side.'],
    [4.7, 'Side armour is thin. One aimed shot is enough.'],
  ]),
  setup: () => {
    const m = 2.45, foeAt: Pt = [68, 29]
    const drive = course([[-1, -14, 9], [0, -4, 9], [1.4, 16, 8], [2.6, 38, 7], [3.6, 55, 7.5], [4.3, 62, 8.5]])
    const at = (t: number): Pt => drive.at(4.1 * (1 - (1 - clamp(t / 4.6)) ** 1.6))
    const head = (t: number) => { const a = at(t - 0.02), b = at(t + 0.04); return Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.02 ? 8 : aim(a, b) }
    const hit: Pt = [68, foeAt[1] - 1.75 * m], turn = path([[2.9, 0], [4.4, 1]])
    const me = topTank({ team: 'me', m, at, rot: head, turret: (t) => lerp(head(t), aim(at(t), hit), turn(t)), fires: [4.95] })
    const pal = topTank({ team: 'world', m, at: still([14, 30]), rot: fixed(-3), turret: fixed(-1), fires: [0.7] })
    const foe = topTank({ art: ART.foeTop, team: 'foe', m, at: still(foeAt), rot: fixed(180), turret: fixed(180), fires: [1.7, 4.0] })
    return (s, t) => {
      s.layer('field', field(5))
      const f = foe(t), a = me(t), p = pal(t), gun = s.muzzle(f), pg = s.muzzle(p), mine = s.muzzle(a), front: Pt = [foeAt[0] - 3.5 * m, 29.6]
      for (let i = 0; i < 26; i++) { const q = drive.at(i * 0.17); if (q[0] < at(t)[0] - 9) s.dot(q[0], q[1], ':', 'world', 2) }
      s.actor(p); s.actor(f); s.actor(a)
      s.layer('wood', (g) => { for (let i = 0; i < 15; i++) bush(g, 20 + i * 2.35, 18 + Math.sin(i * 1.7) * 1.6, 3.1, i + 2) }, { hide: true })
      s.blast(pg[0], pg[1], 0, t - 0.7, 0.8); s.round(pg[0], pg[1], front[0], front[1], u(t, 0.7, 0.45), 'smoke'); s.sparks(front[0], front[1], 215, 120, t - 1.15, 18, 'smoke')
      for (const k of [1.7, 4.0]) { s.blast(gun[0], gun[1], 180, t - k, 0.8); s.round(gun[0], gun[1], 24, 30, u(t, k, 0.45), 'smoke'); s.sparks(24, 30, 320, 120, t - k - 0.45, 14, 'smoke') }
      if (show(t, 3.7, 5.2)) s.mark(hit[0], hit[1] + 0.6, 3, t, ramp(t, 3.7, 4.4))
      s.blast(mine[0], mine[1], aim(at(t), hit), t - 4.95, 0.8); s.round(mine[0], mine[1], hit[0], hit[1], u(t, 4.95, 0.2), 'smoke')
      s.boom(hit[0], hit[1] + 2, t - 5.15, 1.2); s.burn(foeAt[0], foeAt[1], t - 5.4, 1.2)
      s.flushSmoke()
      if (show(t, 1.15, 3.2)) s.label('front: thick', 60, 37)
      if (show(t, 3.7, 5.1)) s.label('side: thin', 84, 24, { ink: 'accent' })
    }
  },
}

const brawl: Scene = {
  id: 'brawl', title: 'Push on their reload', duration: 8, still: 0.52,
  captions: lines(8, [
    [0, 'Let them fire first, at your strongest plate.'],
    [1.6, 'Their gun is empty. Move now, not later.'],
    [3.7, 'Up close you can pick the weak spot. Stop, then aim.'],
    [5, 'Fire before their reload ends.'],
  ]),
  setup: () => {
    const dur = 8, m = 3.4, ground = flat(35.2)
    const me = sideTank({ art: ART.tiger, team: 'me', m, dur, ground, x: path([[1.5, 12], [3.9, 41]]), gun: path([[3.6, 0], [4.4, -4]]), fires: [4.95], hits: [1.25] })
    const foe = sideTank({ art: ART.sloped, team: 'foe', m, dur, flip: true, ground, x: fixed(85), fires: [0.8], hits: [5.08] })
    return (s, t) => {
      s.layer('far', far(19, 7))
      const a = me(t), f = foe(t), gun = s.muzzle(f), mine = s.muzzle(a), plate = s.at(a, ART.tiger.zones!.hullFront!), weak = s.at(f, [2.6, 0.95])
      s.actor(a); s.actor(f)
      s.layer('soil', soil(ground, 9), { hide: true })
      if (t > 1.6 && t < 4) for (let i = 0; i < 5; i++) { const k = (t * 1.4 + i / 5) % 1; s.puff(a.x - 10.5 - k * 8, 34.6 - k * 2.2, 0.8 + k * 2.2, 0.35 * (1 - k)) }
      s.blast(gun[0], gun[1], 180, t - 0.8); s.round(gun[0], gun[1], plate[0], plate[1], u(t, 0.8, 0.45), 'accent')
      s.round(plate[0], plate[1], plate[0] + 13, plate[1] - 26, u(t, 1.25, 0.7), 'accent'); s.sparks(plate[0], plate[1], -65, 70, t - 1.25, 22)
      if (show(t, 3.2, 5.05)) s.mark(weak[0], weak[1], 2.6, t, ramp(t, 3.2, 4.2))
      s.blast(mine[0], mine[1], 4, t - 4.95); s.round(mine[0], mine[1], weak[0], weak[1], u(t, 4.95, 0.13), 'smoke')
      s.boom(weak[0], weak[1], t - 5.08, 1.3); s.burn(f.x, f.y - 7.5, t - 5.3, 1.4)
      s.flushSmoke()
      if (t < 5.1) { s.bar('THEIR RELOAD', 98, 5, t < 0.8 ? 1 : ramp(t, 0.8, 6), { align: 'right' }); if (t < 0.8) s.label('LOADED', 98, 9, { align: 'right', ink: 'accent' }) }
      if (show(t, 1.7, 3.9)) s.label('GO', a.x, 17.5, { size: 1.8 })
      if (show(t, 1.3, 1.7)) s.label('BOUNCED', 40, 14, { size: 1.4 })
    }
  },
}

const ambush: Scene = {
  id: 'ambush', title: 'Ambush', duration: 8, still: 0.43,
  captions: lines(8, [
    [0, 'Park in bushes beside a road, with the gun already across it.'],
    [1.6, 'They look down the road. Hold your fire.'],
    [3.3, 'Wait until the side fills your sight.'],
    [4.4, 'One shot, then move. Everyone heard it.'],
  ]),
  setup: () => {
    const m = 2.35
    const fx = path([[-2.4, -46], [3.55, 47], [4.3, 53]])
    const me = topTank({ team: 'me', m, at: ((p) => (t: number): Pt => [50, p(t)])(path([[4.7, 31.5], [6.9, 52]])), rot: fixed(-90), turret: fixed(-90), fires: [3.55] })
    const foe = topTank({ art: ART.foeTop, team: 'foe', m, at: (t) => [fx(t), 10], rot: fixed(0), turret: (t) => Math.sin(t * 1.1) * 7 * (1 - ramp(t, 3.4, 3.7)) })
    return (s, t) => {
      s.layer('field', field(12, 90))
      s.layer('road', (g, v) => { g.fillStyle = 'rgb(120,120,120)'; g.fillRect(v.x0, 2.6, v.x1 - v.x0, 0.5); g.fillRect(v.x0, 17.2, v.x1 - v.x0, 0.5) })
      const a = me(t), f = foe(t), mine = s.muzzle(a), dead = t > 3.72
      if (!dead) for (const e of [-13, 13]) { const h = ((f.pose!.turret ?? 0) + e) * RAD, o = s.muzzle(f); s.line(o[0], o[1], o[0] + Math.cos(h) * 34, o[1] + Math.sin(h) * 34, 'foe', { every: 3, tone: 1 }) }
      if (t < 3.5) s.line(mine[0], mine[1] - 1, 50, 4, 'smoke', { every: 2, tone: 1 })
      s.actor(f); s.actor(a)
      s.layer('bush', (g) => { [[38.5, 27], [42, 36], [59, 27.5], [61.5, 35], [44.5, 24.5], [56, 24], [37, 33.5], [55, 39.5], [45.5, 40.5]].forEach(([x, y], i) => bush(g, x!, y!, 4.4, i + 3)) }, { hide: true })
      const side: Pt = [50, 10 + 1.75 * m]
      if (show(t, 2.9, 3.6)) s.mark(50, 11, 4, t, ramp(t, 2.9, 3.4))
      s.blast(mine[0], mine[1], -90, t - 3.55, 0.8); s.round(mine[0], mine[1], side[0], side[1], u(t, 3.55, 0.17), 'smoke')
      s.boom(50, 11, t - 3.72, 1.3); s.burn(fx(t), 10, t - 3.95, 1.1)
      s.flushSmoke()
      if (t < 2.9) s.label('HOLD', 72, 32, { size: 1.5 })
      if (show(t, 2.9, 4.2)) s.label('NOW', 72, 32, { size: 1.5, ink: 'accent' })
      if (t > 4.9) s.label('MOVE', 72, 32, { size: 1.5 })
    }
  },
}

const stock: Scene = {
  id: 'stock-grind', title: 'Playing a stock tank', duration: 9, still: 0.86,
  captions: lines(9, [
    [0, 'Stock rounds often fail against a front plate.'],
    [1.7, 'Don’t trade shots you can’t win. Leave.'],
    [3.3, 'Take the point. It pays research whatever you drive.'],
    [5.8, 'Research Parts first, then FPE, so one hit doesn’t end the run.'],
  ]),
  setup: () => {
    const dur = 9, m = 3.2, ground = flat(35)
    const me = sideTank({ art: ART.tall, team: 'me', m, dur, ground, x: path([[1.5, 47], [3.6, 21]]), fires: [0.7] })
    const foe = sideTank({ art: ART.tiger, team: 'foe', m, dur, flip: true, ground, x: path([[2.2, 86], [5.4, 122]]), hits: [1.05] })
    return (s, t) => {
      s.layer('far', far(18, 9))
      const a = me(t), f = foe(t), mine = s.muzzle(a), plate = s.at(f, ART.tiger.zones!.hullFront!)
      const cap = ramp(t, 3.7, 5.9), up = heavy(cap)
      // Flag of the capture point
      s.line(38, 8, 38, 35, 'smoke', { c: '|', tone: 2 })
      const [cx, cy] = s.cell, wide = Math.round(10 / cx), high = Math.round(5 / cy)
      for (let c = 1; c <= wide; c++) { const top = 26.5 - up * 17.5 + Math.sin((c / wide) * 8 - t * 5) * 0.55 * (c / wide); for (let r = 0; r <= high; r++) s.dot(38 + c * cx, top + r * cy, r === 0 || r === high ? '=' : '#', cap >= 1 ? 'me' : 'smoke', cap >= 1 ? 3 : 1) }
      s.actor(a); s.actor(f)
      s.layer('soil', soil(ground, 14), { hide: true })
      s.line(3, 36.4, 40, 36.4, 'world', { c: '=', tone: 2 }); if (cap > 0) s.line(3, 36.4, 3 + 37 * cap, 36.4, 'me', { c: '#' })
      s.blast(mine[0], mine[1], 0, t - 0.7); s.round(mine[0], mine[1], plate[0], plate[1], u(t, 0.7, 0.32), 'smoke')
      s.round(plate[0], plate[1], plate[0] - 14, plate[1] - 28, u(t, 1.02, 0.7), 'smoke'); s.sparks(plate[0], plate[1], 245, 70, t - 1.02, 20, 'smoke')
      s.flushSmoke()
      if (show(t, 1.05, 2.3)) s.label('BOUNCED', 60, 12, { size: 1.5 })
      if (t > 3.5) s.bar('CAPTURE ', 54, 10, cap)
      if (t > 5.4) {
        const p = ramp(t, 5.6, 6.7), q = ramp(t, 6.8, 7.9)
        s.bar('PARTS   ', 54, 16, p, { ink: p < 1 ? 'smoke' : 'accent' }); s.bar('FPE     ', 54, 21, q, { ink: q < 1 ? 'smoke' : 'accent' })
      }
    }
  },
}

const antiAir: Scene = {
  id: 'anti-air', title: 'Shoot down aircraft', duration: 7.2, still: 0.47,
  captions: lines(7.2, [
    [0, 'Hold fire while they’re far off. Tracers give you away.'],
    [2, 'Inside your range, aim ahead of the nose.'],
    [3, 'Short bursts. Let them fly into the rounds.'],
    [4.4, 'Then move. The next one knows where you are.'],
  ]),
  setup: () => {
    const dur = 7.2, m = 3.1, ground = flat(35.4), G: Pt = [18, 28]
    const live = course([[-0.5, 116, 7], [1, 94, 7.5], [2.5, 70, 9.5], [4, 47, 13], [5, 32, 16]]), hitT = 3.75
    const fall = course([[3.2, live.at(3.2)[0], live.at(3.2)[1]], [3.75, live.at(3.75)[0], live.at(3.75)[1]], [4.6, 40, 19], [5.4, 31, 34]])
    const plane = (t: number): Pt => (t < hitT ? live.at(t) : fall.at(Math.min(t, 5.4))), speed = 62
    const lead = (t: number): Pt => { let k = 0.5; for (let i = 0; i < 6; i++) { const p = live.at(t + k); k = Math.hypot(p[0] - G[0], p[1] - G[1]) / speed } return live.at(t + k) }
    const shots = Array.from({ length: 17 }, (_, i) => 2.35 + i * 0.075 + (i > 7 ? 0.28 : 0))
    const elev = (t: number) => -aim(G, lead(clamp(t, 0.6, 3.6)))
    const me = sideTank({ art: ART.spaa, team: 'me', m, dur, ground, x: path([[4.6, 16], [7.4, -14]]), gun: (t) => lerp(elev(t), 12, heavy(ramp(t, 3.9, 5))) })
    return (s, t) => {
      s.layer('far', far(24, 11))
      const a = me(t), p = plane(t)
      s.arc(G[0], G[1], 56, -62, 4, 'smoke', { every: 2, tone: 1, c: '.' })
      s.label('your range', 74, 24.5, { tone: 1 })
      const f = flyer(ART.attacker, 'foe', 1.25, p, t < hitT ? live.heading(t) : fall.heading(Math.min(t, 5.3)))
      if (t < 5.4) s.actor(f)
      s.actor(a)
      s.layer('soil', soil(ground, 21), { hide: true })
      if (show(t, 1.5, 3.7)) { const l = lead(t); s.line(p[0] - 9, p[1] + 0.6, l[0] + 2, l[1], 'accent', { every: 2, tone: 1 }); s.mark(l[0], l[1], 2.2, t, ramp(t, 1.5, 2.2)) }
      shots.forEach((k, i) => {
        const o = G, q = lead(k), d = Math.hypot(q[0] - o[0], q[1] - o[1]), x = (t - k) * speed
        if (t < k || x > d + 26 || x < 8) return
        const e = aim(o, q) * RAD + (hash(i) - 0.5) * 0.03
        s.line(o[0] + Math.cos(e) * (x - 2.4), o[1] + Math.sin(e) * (x - 2.4), o[0] + Math.cos(e) * x, o[1] + Math.sin(e) * x, 'smoke', { tone: 3 })
      })
      for (const k of shots) if (t >= k && t < k + 0.05) { const z = s.muzzle(a), e = aim(G, lead(k)); s.blast(z[0], z[1], e, t - k, 0.45) }
      s.sparks(live.at(3.4)[0], live.at(3.4)[1], 200, 200, t - 3.4, 12); s.boom(live.at(hitT)[0], live.at(hitT)[1], t - hitT, 0.75)
      if (t > hitT) for (let i = 0; i < 16; i++) { const k = hitT + i * 0.11; if (k < Math.min(t, 5.4)) { const q = fall.at(k), age = t - k; s.puff(q[0] + 4 + age, q[1] - age * 1.2, 1 + age * 1.3, 0.6 * clamp(1 - age / 2)) } }
      s.boom(31, 34, t - 5.4, 1.4, 'accent', 2.4)
      s.flushSmoke()
      if (t < 1.9) s.label('HOLD', 18, 10, { size: 1.5 })
    }
  },
}

const casDive: Scene = {
  id: 'cas-dive', title: 'Dive on a ground target', duration: 7.2, still: 0.44,
  captions: lines(7.2, [
    [0, 'Come in high, so you have height to spend.'],
    [1.4, 'Roll into the dive and hold the sight on the target.'],
    [3.1, 'Drop, then pull at once.'],
    [4, 'Leave low and fast. Don’t circle over their guns.'],
  ]),
  setup: () => {
    const dur = 7.2, ground = flat(35.4)
    const fly = course([[-0.5, -14, 6], [1.2, 18, 6.5], [2.1, 32, 11.5], [3.1, 47, 22], [3.8, 58, 26.6], [4.6, 73, 24], [5.6, 95, 15], [6.6, 120, 8]])
    const drop = 3.1, from = fly.at(drop), to: Pt = [73, 34], fallTime = 0.95
    const foe = sideTank({ art: ART.t80, team: 'foe', m: 2.1, dur, flip: true, ground, x: fixed(75), gun: fixed(8), hits: [drop + fallTime] })
    const bomb = (k: number): Pt => [lerp(from[0], to[0], k), from[1] + 1.5 + (to[1] - from[1] - 1.5) * (0.55 * k + 0.45 * k * k)]
    return (s, t) => {
      s.layer('far', far(24, 3))
      const p = fly.at(t), k = (t - drop) / fallTime
      s.line(s.x0, 29.3, s.x1, 29.3, 'world', { every: 4, tone: 2 })
      s.label('pull out above this line', 14, 31, { tone: 1 })
      s.actor(foe(t))
      s.layer('soil', soil(ground, 31), { hide: true })
      if (show(t, 1.5, drop)) s.line(p[0] + 8, p[1] + 5, to[0], to[1], 'accent', { every: 3, tone: 1, shift: -t * 14 })
      if (show(t, 1.5, 4)) s.mark(75, 32.4, 4.4, t, ramp(t, 1.5, 2.3))
      s.actor(flyer(ART.attacker, 'me', 1.2, p, fly.heading(t)))
      if (k > 0 && k < 1) { const b = bomb(k), c = bomb(Math.max(0, k - 0.07)); s.line(c[0], c[1], b[0], b[1], 'accent', { c: '#', thick: true }); s.dot(b[0], b[1], '@', 'accent') }
      s.boom(74, 32, t - drop - fallTime, 1.9); s.dust(74, 35, t - drop - fallTime, 2.4); s.burn(75, 30, t - 4.4, 1.5)
      s.flushSmoke()
    }
  },
}

const heliPopup: Scene = {
  id: 'heli-popup', title: 'Pop up, launch, drop', duration: 8.2, still: 0.44,
  captions: lines(8.2, [
    [0, 'Hover behind the ridge. Nothing can lock you there.'],
    [1.2, 'Rise until you just see over the top.'],
    [2.3, 'Launch, and keep the sight on them until it lands.'],
    [4.2, 'Drop straight back down. What they sent passes over.'],
  ]),
  setup: () => {
    const dur = 8.2, crest = 19.5
    const ground = (x: number) => 36 - 16.5 * Math.exp(-(((x - 43) / 9.5) ** 2))
    const alt = path([[1, 26.5], [2.2, 13.5], [4.1, 13.5], [5, 26.5]]), launch = 2.5, land = 3.95
    const foe = sideTank({ art: ART.spaa, team: 'foe', m: 2.5, dur, flip: true, ground, x: fixed(87), gun: path([[2.4, 0], [3.2, 24]]), hits: [land] })
    return (s, t) => {
      s.layer('far', far(21, 6))
      const y = alt(t) + Math.sin(t * 2.6) * 0.35, vy = alt(t + 0.05) - alt(t - 0.05)
      const h: Actor = { art: ART.heli, team: 'me', m: 1.55, x: 17, y, pitch: -2.5 + vy * 1.5 + Math.sin(t * 1.7), pose: { roll: t * 21 } }
      const f = foe(t), eye = s.at(h, [5, -0.2]), tgt = s.at(f, [1, 1.9]), clear = alt(t) < 16
      s.line(eye[0] + 1, eye[1], clear ? tgt[0] : 36, clear ? tgt[1] : 26, 'world', { every: 3, tone: clear ? 2 : 1 })
      s.actor(h); s.actor(f)
      s.layer('soil', soil(ground, 41), { hide: true })
      s.layer('trees', (g) => { for (let i = 0; i < 8; i++) tree(g, 33 + i * 2.7, ground(33 + i * 2.7) + 0.4, 3.6 + (i % 3), i + 1) }, { hide: false })
      const k = (t - launch) / (land - launch), o: Pt = [20, 14.6]
      const mis = (v: number): Pt => { const w = v * v * 0.35 + v * 0.65; return [lerp(o[0], tgt[0], w), lerp(o[1], tgt[1], w) - Math.sin(w * Math.PI) * 4.5] }
      if (k > 0 && k < 1) { const p = mis(k), q = mis(Math.min(1, k + 0.02)); s.actor(flyer(ART.rocket, 'me', 1.1, p, aim(p, q))) }
      for (let i = 0; i < 30; i++) { const v = i / 30; if (v < k) { const p = mis(v), age = (k - v) * 1.45; s.puff(p[0], p[1], 0.7 + age * 0.9, 0.5 * clamp(1 - age / 1.5)) } }
      s.boom(tgt[0], tgt[1], t - land, 1.2, 'smoke'); s.burn(tgt[0], tgt[1], t - land - 0.2, 1.1)
      // Their answer, launched before they were hit
      const r = (t - 3.7) / 1.7, sent = (v: number): Pt => [lerp(82, -24, v), lerp(28, 9.5, 1 - (1 - v) ** 2.4)]
      if (r > 0 && r < 1) { const p = sent(r), q = sent(r + 0.02); s.line(p[0] + (p[0] - q[0]) * 2, p[1] + (p[1] - q[1]) * 2, p[0], p[1], 'accent', { c: '#', thick: true }); for (let i = 1; i < 14; i++) { const w = sent(Math.max(0, r - i * 0.018)); s.dot(w[0], w[1], i < 6 ? '=' : '-', 'accent', i < 6 ? 2 : 0) } }
      s.flushSmoke()
      if (t < 1.1) s.label('hidden', 17, 36.5)
      if (show(t, 2, 4.1)) s.label('exposed', 17, 5, { ink: 'accent' })
      if (t > 5) s.label('hidden', 17, 36.5)
      void crest
    }
  },
}

const dogfight: Scene = {
  id: 'dogfight-turn', title: 'Turn inside them', duration: 8.4, still: 0.7,
  captions: lines(8.4, [
    [0, 'Seen from above. You both turn, and neither can shoot.'],
    [1.6, 'Ease to your best turning speed. Your circle gets smaller.'],
    [3.8, 'A smaller circle takes less time, so you gain on their tail.'],
    [5.6, 'Point ahead of them. Short burst.'],
  ]),
  setup: () => {
    const c: Pt = [54, 21.5], w = 62, m = 0.92, hitT = 6.35
    const fa = (t: number) => 200 + w * t
    const gap = path([[0.4, 172], [5.5, 58], [6.6, 50]]), rad = path([[1.2, 16.3], [3.2, 11.5], [5.6, 12.6]])
    const on = (deg: number, r: number): Pt => [c[0] + Math.cos(deg * RAD) * r * 1.35, c[1] + Math.sin(deg * RAD) * r]
    const foeAt = (t: number) => { const e = Math.max(0, t - hitT); return on(fa(Math.min(t, hitT)) + e * 30, 15.8 + e * 9) }
    const meAt = (t: number) => on(fa(t) - gap(t), rad(t))
    const head = (f: (t: number) => Pt, t: number) => aim(f(t - 0.04), f(t + 0.04))
    const shots = Array.from({ length: 9 }, (_, i) => 5.75 + i * 0.065)
    const nose = (t: number) => { const a = head(meAt, t), b = aim(meAt(t), foeAt(t + 0.25)); const d = ((b - a + 540) % 360) - 180; return a + d * heavy(ramp(t, 5, 5.7)) }
    return (s, t) => {
      s.layer('clouds', (g) => { for (let i = 0; i < 9; i++) { g.globalAlpha = 0.35; g.fillStyle = 'rgb(40,40,40)'; for (let k = 0; k < 6; k++) { g.beginPath(); g.ellipse(hash(i * 3) * 110 - 5 + k * 2.6, hash(i * 7) * 42 + (hash(i + k) - 0.5) * 2, 2.6, 1, 0, 0, 7); g.fill() } } g.globalAlpha = 1 })
      // Paths flown over the last two seconds
      for (let i = 2; i < 34; i++) { const k = t - i * 0.06; if (k < 0) break; const p = foeAt(k), q = meAt(k); s.dot(p[0], p[1], '.', 'foe', i < 14 ? 2 : 1); s.dot(q[0], q[1], i % 2 ? ':' : '.', 'me', i < 14 ? 2 : 1) }
      const f = foeAt(t), a = meAt(t), foe: Actor = { art: ART.twinTop, team: 'foe', m, x: f[0], y: f[1], pose: { rot: head(foeAt, t) } }
      const me: Actor = { art: ART.jetTop, team: 'me', m, x: a[0], y: a[1], pose: { rot: nose(t) } }
      s.actor(foe); s.actor(me)
      const z = s.muzzle(me), target = foeAt(t + 0.25)
      if (show(t, 4.9, hitT)) s.mark(target[0], target[1], 2.4, t, ramp(t, 4.9, 5.6))
      for (const k of shots) { const o = meAt(k), q = foeAt(k + 0.28), v = (t - k) / 0.3; if (v > 0.15 && v < 1) { const x = mix(o, q, v), y = mix(o, q, v - 0.1); s.line(y[0], y[1], x[0], x[1], 'smoke') } if (t >= k && t < k + 0.04) s.dot(z[0], z[1], '@', 'smoke') }
      const hit = foeAt(hitT); s.boom(hit[0], hit[1], t - hitT, 0.9)
      if (t > hitT) for (let i = 0; i < 12; i++) { const k = hitT + i * 0.13; if (k < t) { const q = foeAt(k); s.puff(q[0], q[1], 1 + (t - k), 0.6 * clamp(1 - (t - k) / 1.6)) } }
      s.flushSmoke()
      if (show(t, 1.8, 5)) s.label('your circle: smaller', c[0], c[1], { tone: 3 })
    }
  },
}

const boomZoom: Scene = {
  id: 'boom-zoom', title: 'Boom and zoom', duration: 7.6, still: 0.36,
  captions: lines(7.6, [
    [0, 'Start above them. Height is stored speed.'],
    [1.2, 'Dive and spend it. One pass, one burst.'],
    [3, 'Don’t turn with them. Climb away while you’re fast.'],
    [4.6, 'You’re high again, and they’re too slow to follow.'],
  ]),
  setup: () => {
    const fly = course([[-0.4, -6, 6], [0.9, 13, 6.2], [1.8, 28, 12.5], [2.6, 45, 22], [3.2, 59, 25.6], [4, 74, 19], [5, 85, 8.8], [6.2, 94, 6], [7.6, 106, 6]])
    const target = course([[-1, 42, 29], [1, 54, 28.6], [2.75, 65, 28.4], [4, 73, 31], [5.6, 82, 47]])
    const hitT = 2.8
    const shots = Array.from({ length: 11 }, (_, i) => 2.0 + i * 0.06)
    return (s, t) => {
      s.layer('far', far(35, 8))
      s.layer('clouds', (g) => { for (let i = 0; i < 6; i++) { g.globalAlpha = 0.4; g.fillStyle = 'rgb(40,40,40)'; for (let k = 0; k < 7; k++) { g.beginPath(); g.ellipse(hash(i * 5 + 1) * 100 + k * 3, 4 + hash(i * 7 + 2) * 22, 3, 1.1, 0, 0, 7); g.fill() } } g.globalAlpha = 1 })
      const p = fly.at(t), q = target.at(t)
      for (let i = 3; i < 60; i++) { const k = t - i * 0.05; if (k < 0) break; const o = fly.at(k); s.dot(o[0], o[1], i % 2 ? '.' : ':', 'me', i < 24 ? 2 : 1) }
      s.actor(flyer(ART.attacker, 'foe', 1.0, q, target.heading(t)))
      s.actor(flyer(ART.jet, 'me', 1.05, p, fly.heading(t)))
      if (show(t, 1.3, hitT)) s.mark(q[0] + 2, q[1], 3.4, t, ramp(t, 1.3, 2))
      for (const k of shots) { const a = fly.at(k), b = target.at(k + 0.3), v = (t - k) / 0.34; if (v > 0.18 && v < 1) { const x = mix(a, b, v), y = mix(a, b, v - 0.1); s.line(y[0], y[1], x[0], x[1], 'smoke') } }
      const h = target.at(hitT); s.boom(h[0], h[1], t - hitT, 0.9)
      if (t > hitT) for (let i = 0; i < 22; i++) { const k = hitT + i * 0.1; if (k < t) { const o = target.at(k), age = t - k; s.puff(o[0] - age, o[1] - age * 2, 1 + age * 1.3, 0.65 * clamp(1 - age / 2.2)) } }
      s.flushSmoke()
      const high = clamp((27 - p[1]) / 21)
      s.bar('HEIGHT', 2, 34.5, high); s.bar('SPEED ', 2, 38.5, 0.35 + (1 - high) * 0.65)
    }
  },
}

const notch: Scene = {
  id: 'notch', title: 'Notch a radar missile', duration: 7.2, still: 0.63,
  captions: lines(7.2, [
    [0, 'Their radar tracks how fast you close on it.'],
    [1.5, 'Missile in the air. Turn until they’re straight off your wing.'],
    [3.4, 'Now you close at almost zero, like the ground behind you.'],
    [4.3, 'Drop chaff. The lock slips and the missile flies on.'],
  ]),
  setup: () => {
    const m = 0.95, foeAt = (t: number): Pt => [11 + t * 0.7, 9 + t * 0.3], lost = 4.1
    const fly = course([[-0.5, 100, 38.6], [1.2, 80, 33.4], [2.2, 69.5, 28.6], [3.1, 65, 21], [4.2, 67, 12.5], [5.4, 71.5, 3.5], [7, 78, -10]])
    const from = 1.3, meet = 5.05, chaff = [3.7, 3.9, 4.1, 4.3, 4.5].map((k) => ({ k, p: fly.at(k - 0.35) }))
    const goal = chaff[1]!.p
    // The missile steers at you until the lock breaks, then at the chaff cloud.
    const steps: Pt[] = [], heads: number[] = []
    { let p = foeAt(from), h = aim(p, fly.at(from)); for (let k = from; k < 8; k += 1 / 60) { const w = k < lost ? fly.at(k + 0.4) : goal, want = aim(p, w), d = ((want - h + 540) % 360) - 180; if (k < meet - 0.25) h += clamp(d, -2.2, 2.2); const v = 15.6 / 60; p = [p[0] + Math.cos(h * RAD) * v, p[1] + Math.sin(h * RAD) * v]; steps.push(p); heads.push(h) } }
    const mis = (t: number) => clamp(Math.round((t - from) * 60), 0, steps.length - 1)
    return (s, t) => {
      s.layer('field', field(17, 110))
      const f = foeAt(t), p = fly.at(t), look = t < lost ? aim(f, p) : aim(f, mix(fly.at(lost), goal, ramp(t, lost, 5))), on = t < lost
      for (const e of [-6.5, 6.5]) { const h = (look + e) * RAD; s.line(f[0] + Math.cos(h) * 8, f[1] + Math.sin(h) * 8, f[0] + Math.cos(h) * 78, f[1] + Math.sin(h) * 78, on ? 'foe' : 'world', { every: on ? 2 : 4, tone: on ? 2 : 1 }) }
      if (on) for (let i = 0; i < 5; i++) { const r = 10 + ((t * 24 + i * 14) % 66); s.arc(f[0], f[1], r, look - 6, look + 6, 'foe', { c: ':', tone: 1, every: 2 }) }
      s.actor({ art: ART.twinTop, team: 'foe', m, x: f[0], y: f[1], pose: { rot: look } })
      s.actor({ art: ART.jetTop, team: 'me', m, x: p[0], y: p[1], pose: { rot: fly.heading(t) } })
      for (const { k, p: q } of chaff) { const age = t - k; if (age > 0) for (let i = 0; i < 16; i++) { const a = hash(i + k * 100) * 6.3, r = (1 - Math.exp(-age * 2)) * 3 * hash(i * 3 + k * 10); if (hash(i * 7) > age / 4) s.dot(q[0] + Math.cos(a) * r, q[1] + Math.sin(a) * r + age * 0.3, i % 3 ? '*' : '+', 'smoke', age < 1.6 ? 3 : 1) } }
      if (t > from) { const i = mis(t), a = steps[i]!; for (let j = 4; j < 60; j += 2) { const b = steps[i - j]; if (b) s.dot(b[0], b[1], j < 22 ? '=' : '-', 'accent', j < 22 ? 1 : 0) } const h = heads[i]! * RAD; s.line(a[0] - Math.cos(h) * 3, a[1] - Math.sin(h) * 3, a[0], a[1], 'accent', { c: '#', thick: true }); s.dot(a[0], a[1], '@', 'accent') }
      if (on) { s.mark(p[0], p[1], 7.6, t, ramp(t, 0.2, 1), 'accent') }
      if (show(t, 3, 5.6)) { const e = look * RAD, o: Pt = [p[0] - Math.cos(e) * 7, p[1] - Math.sin(e) * 7]; if (t < 4.6) { s.line(p[0], p[1], p[0] - Math.cos(e) * 17, p[1] - Math.sin(e) * 17, 'smoke', { tone: 2 }); s.label('90\u00b0', o[0] - 4, o[1] - 5, { size: 1.3 }) } }
      s.label(on ? 'LOCKED' : 'LOCK LOST', 14, 37, { ink: on ? 'accent' : 'smoke', size: 1.5 })
    }
  },
}

const flare: Scene = {
  id: 'flare', title: 'Flares', duration: 6.4, still: 0.5,
  captions: lines(6.4, [
    [0, 'A heat-seeking missile chases your hot exhaust.'],
    [1.4, 'Cut the throttle first, so the engine cools.'],
    [2.2, 'Release flares and turn away from them.'],
    [3.6, 'The missile follows the hottest thing it sees.'],
  ]),
  setup: () => {
    const m = 1.15, fly = course([[-0.5, 26, 27], [1, 45, 26], [2.2, 58, 24], [3, 65, 19.5], [3.8, 68, 12.5], [4.8, 69, 3], [6, 70, -9]])
    const pops = [2.1, 2.3, 2.5, 2.7, 2.9], hitT = 3.75
    const pos = (k: number, t: number): Pt => { const o = fly.at(k - 0.2), h = fly.heading(k) * RAD, d = 5 * (1 - Math.exp(-(t - k) * 2)); return [o[0] + Math.cos(h) * d, o[1] + Math.sin(h) * d + (t - k) * 4.2 + (t - k) ** 2 * 0.8] }
    const missile = course([[0.2, -8, 34], [1.4, 24, 30.5], [2.5, 47, 28.5], [3.2, 57, 27.6], [hitT, ...pos(2.3, hitT)]])
    return (s, t) => {
      s.layer('clouds', (g) => { for (let i = 0; i < 9; i++) { g.globalAlpha = 0.35; g.fillStyle = 'rgb(40,40,40)'; for (let k = 0; k < 6; k++) { g.beginPath(); g.ellipse(hash(i * 3 + 9) * 110 - 5 + k * 2.6, hash(i * 7 + 4) * 42 + (hash(i + k) - 0.5) * 2, 2.6, 1, 0, 0, 7); g.fill() } } g.globalAlpha = 1 })
      const p = fly.at(t), h = fly.heading(t), hot = 1 - ramp(t, 1.4, 1.9)
      const me: Actor = { art: ART.jetTop, team: 'me', m, x: p[0], y: p[1], pose: { rot: h } }
      // Exhaust, strong until the throttle closes
      for (let i = 0; i < 15; i++) { const v = i / 15, o = s.at(me, [-7.8 - v * 9 * (0.35 + hot * 0.65), 0]), flick = 0.8 + hash(i * 7 + Math.floor(t * 14)) * 0.4; s.puff(o[0], o[1], 0.8 + v * 0.8, (0.25 + hot * 1.1) * (1 - v) * flick) }
      s.actor(me)
      const b = pos(2.3, hitT); s.boom(b[0], b[1], t - hitT, 1.1)
      for (const k of pops) for (let i = 1; i < 7; i++) if (t > k && t < k + 2.4) { const w = pos(k, Math.max(k, t - i * 0.07)); s.puff(w[0], w[1] - i * 0.3, 0.7 + i * 0.15, 0.3 * clamp(1.3 - (t - k) / 2)) }
      s.flushSmoke()
      for (const k of pops) {
        const age = t - k
        if (age < 0 || age > 2.4 || (k === 2.3 && t > hitT)) continue
        const q = pos(k, t), pow = clamp(1.3 - age / 2)
        for (let i = 0; i < 8; i++) for (const r of [0.9, 1.7]) { const a = i * 0.785 + (Math.floor(t * 12 + k * 10) % 2) * 0.39; s.dot(q[0] + Math.cos(a) * r, q[1] + Math.sin(a) * r, r > 1 ? '+' : '*', 'me', pow > 0.5 ? 3 : 1) }
        s.dot(q[0], q[1], '@', 'me')
      }
      if (t > 0.2 && t < hitT) {
        const a = missile.at(t), e = missile.heading(t) * RAD
        for (let i = 1; i < 30; i++) { const k = t - i * 0.035; if (k > 0.2) { const w = missile.at(k); s.dot(w[0], w[1], i < 12 ? '=' : '-', 'accent', i < 12 ? 1 : 0) } }
        s.line(a[0] - Math.cos(e) * 3.4, a[1] - Math.sin(e) * 3.4, a[0], a[1], 'accent', { c: '#', thick: true }); s.dot(a[0] + 0.4, a[1], '@', 'accent')
        const tgt = t < 2.35 ? s.at(me, [-7.6, 0]) : pos(2.3, t)
        s.line(a[0] + 2, a[1], tgt[0], tgt[1], 'accent', { every: 3, tone: 0 })
      }
      s.bar('THROTTLE', 2, 5, 0.25 + hot * 0.75)
      if (t > hitT + 0.2) s.label('MISSED YOU', 24, 13, { size: 1.4 })
    }
  },
}

const lead: Scene = {
  id: 'lead', title: 'Lead a moving target', duration: 7, still: 0.6,
  captions: lines(7, [
    [0, 'The target crosses in front of you.'],
    [0.9, 'Aim at it, and the round lands where it was.'],
    [2.6, 'Aim ahead, by the distance it drives while your round flies.'],
    [4.1, 'Both arrive together.'],
  ]),
  setup: () => {
    const m = 2, v = 9, X = 78, fly = 1.15, k1 = 0.95, k2 = 3.05, end = k2 + fly, me0: Pt = [17, 21]
    const y = (t: number) => (t < end ? 50 - v * t : 50 - v * end - 2.4 * (1 - Math.exp(-(t - end) * 3)))
    const a1: Pt = [X, y(k1)], a2: Pt = [X, y(end)]
    const dir = path([[0, aim(me0, [X, 44])], [k1, aim(me0, a1)], [1.5, aim(me0, a1)], [2.9, aim(me0, a2)]])
    const me = topTank({ team: 'me', m: 2.7, at: still(me0), rot: fixed(0), turret: dir, fires: [k1, k2] })
    const foe = topTank({ art: ART.foeTop, team: 'foe', m, at: (t) => [X, y(t)], rot: fixed(-90), turret: fixed(-90) })
    return (s, t) => {
      s.layer('field', field(23))
      s.layer('road', (g, w) => { g.fillStyle = 'rgb(110,110,110)'; g.fillRect(X - 6, w.y0, 0.6, w.y1 - w.y0); g.fillRect(X + 5.5, w.y0, 0.6, w.y1 - w.y0) })
      const a = me(t), z = s.muzzle(a), f = foe(t)
      const o1 = s.muzzle(me(k1)), o2 = s.muzzle(me(k2)), past: Pt = [o1[0] + (a1[0] - o1[0]) * 1.28, o1[1] + (a1[1] - o1[1]) * 1.28]
      if (t < end) s.line(z[0] + 1, z[1], ...(t < 2.1 ? a1 : a2), 'world', { every: 3, tone: 1 })
      s.actor(f); s.actor(a)
      if (show(t, 2.4, end)) { s.mark(a2[0], a2[1], 3, t, ramp(t, 2.4, 3)); s.line(X + 9.5, y(t), X + 9.5, a2[1], 'accent', { tone: 2 }); s.dot(X + 9.5, a2[1], '^', 'accent'); s.label('lead', X + 14.5, (y(t) + a2[1]) / 2, { ink: 'accent' }) }
      s.blast(z[0], z[1], dir(k1), t - k1); s.blast(z[0], z[1], dir(k2), t - k2)
      s.round(o1[0], o1[1], past[0], past[1], u(t, k1, fly * 1.28), 'smoke'); s.round(o2[0], o2[1], a2[0], a2[1], u(t, k2, fly), 'accent')
      s.boom(a2[0], a2[1], t - end, 1.2); s.burn(X, y(t), t - end - 0.2, 1.1)
      s.flushSmoke()
      if (show(t, k1 + fly, 3)) s.label('BEHIND IT', 60, 36, { size: 1.4 })
    }
  },
}

const broadside: Scene = {
  id: 'ship-broadside', title: 'Broadside or angled', duration: 8.8, still: 0.75,
  captions: lines(8.8, [
    [0, 'Full broadside. Every turret bears, and so does every one of theirs.'],
    [2.1, 'Your whole length is the target.'],
    [3, 'Turn the bow towards them, but not all the way.'],
    [5.2, 'All turrets still reach them, and you’re a thinner target.'],
  ]),
  setup: () => {
    const m = 1.42, rot = path([[2.7, -90], [5.2, -38]]), at = (t: number): Pt => [22 + heavy(ramp(t, 2.7, 6.5)) * 3, 22 - t * 0.28]
    const foeAt = (t: number): Pt => [88, 20 + t * 0.15], fires = [0.8, 6.3]
    const fly = 1.15, salvo = (k: number, list: { d: Pt; hit: boolean }[]) => list.map((q, i) => ({ ...q, k: k + i * 0.13 }))
    const shells = [...salvo(1.0, [{ d: [0.4, -6], hit: true }, { d: [0.4, 1], hit: true }, { d: [0.2, 7], hit: true }]), ...salvo(5.5, [{ d: [6, -13.5], hit: false }, { d: [4, 0.5], hit: true }, { d: [-1, 13.5], hit: false }])]
    return (s, t) => {
      sea(s, t)
      const c = at(t), f = foeAt(t), r = rot(t), tur = aim(c, f), pull = Math.max(...fires.map((k) => recoil(t - k)))
      const me: Actor = { art: ART.ship, team: 'me', m, x: c[0], y: c[1], pose: { rot: r, turret: tur, recoil: pull } }
      const foe: Actor = { art: ART.ship, team: 'foe', m: 0.95, x: f[0], y: f[1], pose: { rot: 68, turret: tur + 180, recoil: Math.max(...[1, 5.5].map((k) => recoil(t - k))) } }
      // Wake
      const stern = s.at(me, [-10.6, 0]), e = r * RAD
      for (let i = 0; i < 13; i++) { const w = i * 0.9; for (const side of [-1, 1]) s.dot(stern[0] - Math.cos(e) * w - Math.sin(e) * side * (0.8 + i * 0.16), stern[1] - Math.sin(e) * w + Math.cos(e) * side * (0.8 + i * 0.16), i % 2 ? '~' : '-', 'smoke', i < 6 ? 2 : 0) }
      s.actor(me); s.actor(foe)
      // How much of you they can see
      const top = Math.max(Math.abs(Math.sin(e)) * 11 * m, 3), x = 45
      s.line(x, c[1] - top, x, c[1] + top, 'smoke', { tone: 3 }); s.dot(x, c[1] - top, '-', 'smoke'); s.dot(x, c[1] + top, '-', 'smoke')
      s.label('what they see', x, c[1] + top + 2.6)
      for (const k of fires) for (const g of SHIP_GUNS) { const o = s.at(me, [g, 0]), d = tur * RAD, z: Pt = [o[0] + Math.cos(d) * 2.6 * m, o[1] + Math.sin(d) * 2.6 * m]; s.blast(z[0], z[1], tur, t - k, 0.75); s.round(z[0], z[1], f[0] - 2, f[1] + g * 0.5, u(t, k, 1), 'smoke', 7) }
      for (const q of shells) {
        const o: Pt = [f[0] - 3, f[1] + q.d[1] * 0.2], z = at(q.k + fly), to: Pt = [z[0] + q.d[0], z[1] + q.d[1]], age = t - q.k - fly
        s.blast(o[0], o[1], 180, t - q.k, 0.5)
        s.round(o[0], o[1], to[0], to[1], (t - q.k) / fly, 'accent', 8)
        if (!q.hit) { if (age > 0 && age < 1.3) { const v = age / 1.3, h = Math.sin(Math.min(1, v * 1.4) * Math.PI) * 5; s.puff(to[0], to[1] - h * 0.4, 1.8 + v, 0.9 * (1 - v)); s.sparks(to[0], to[1], -90, 60, age, 16, 'smoke', 7) } }
        else if (q.k < 3) s.boom(to[0], to[1], age, 0.75)
        else { s.sparks(to[0], to[1], -70, 70, age, 20); s.round(to[0], to[1], to[0] - 8, to[1] - 30, age / 0.8, 'accent', 6) }
      }
      if (t > 2.4 && t < 6) s.burn(c[0], c[1] + 2, Math.min(t - 2.2, 3), 0.7)
      s.flushSmoke()
      if (show(t, 3.6, 8.8)) { const b: Pt = [c[0] + Math.cos(e) * 19, c[1] + Math.sin(e) * 19]; s.label(`${Math.round(Math.abs(r - tur))}\u00b0`, b[0], b[1], { size: 1.3 }) }
    }
  },
}

export const SCENES: Scene[] = [angle, hullDown, sideScrape, peek, flank, brawl, ambush, stock, antiAir, casDive, heliPopup, dogfight, boomZoom, notch, flare, lead, broadside]
export type SceneId = 'angle' | 'hull-down' | 'side-scrape' | 'peek-reverse' | 'flank' | 'brawl' | 'ambush' | 'stock-grind' | 'anti-air' | 'cas-dive' | 'heli-popup' | 'dogfight-turn' | 'boom-zoom' | 'notch' | 'flare' | 'lead' | 'ship-broadside'
export const sceneById = (id: string): Scene | undefined => SCENES.find((s) => s.id === id) ?? TIPS.find((s) => s.id === id)
export type { Stage }
