import type { Top } from '../ascii/tops'
import type { TankState } from '../sim/types'

const RAD = Math.PI / 180
type G = CanvasRenderingContext2D
export interface Look { /** Paint of this side */ hue: number; chroma: number; /** Metres driven so far, turns the tracks */ roll: number; /** 0 to 1, how far the gun has jumped back */ kick: number; scale: number }

const poly = (g: G, pts: readonly (readonly [number, number])[]) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath() }

/** One vehicle from above, drawn around its middle, facing right at a heading of 0. Metres times `scale`. */
export function machine(g: G, now: TankState, top: Top, { hue, chroma, roll, kick, scale }: Look) {
  const L = top.length / 2, w = top.width / 2, dead = now.dead, belt = w * 0.32, inner = w - belt
  const paint = (light: number) => (dead ? `oklch(${light * 0.42} 0.008 60)` : `oklch(${light} ${chroma} ${hue})`)
  const edge = 'oklch(0.14 0.012 100 / 0.9)'
  g.save(); g.scale(scale, scale); g.lineJoin = 'round'

  // Shadow on the ground, away from the sun whichever way it faces.
  g.save(); g.translate(0.55, 0.8); g.rotate(now.hull * RAD); g.beginPath(); g.roundRect(-L, -w, L * 2, w * 2, 0.4); g.fillStyle = 'oklch(0.12 0.012 110 / 0.5)'; g.fill(); g.restore()

  g.save(); g.rotate(now.hull * RAD)
  for (const s of [-1, 1]) {
    const y = s > 0 ? inner : -w
    if (top.wheels) for (const u of [-0.72, -0.25, 0.25, 0.72]) { g.beginPath(); g.roundRect(L * u - L * 0.16, y, L * 0.32, belt, 0.2); g.fillStyle = 'oklch(0.2 0.008 90)'; g.fill() }
    else {
      g.beginPath(); g.roundRect(-L, y, L * 2, belt, 0.3); g.fillStyle = 'oklch(0.19 0.01 80)'; g.fill()
      if (!(now.tracksOut && s > 0)) {
        g.strokeStyle = 'oklch(0.42 0.014 75)'; g.lineWidth = belt * 0.86; g.setLineDash([0.2, 0.26]); g.lineDashOffset = -(roll % 0.46)
        g.beginPath(); g.moveTo(-L + 0.15, y + belt / 2); g.lineTo(L - 0.15, y + belt / 2); g.stroke(); g.setLineDash([])
      }
    }
  }
  // Hull: side skirts, deck, sloped front plate and the engine grilles at the back.
  poly(g, [[-L * 0.97, -inner - belt * 0.35], [L * 0.8, -inner - belt * 0.35], [L * 0.98, -inner * 0.82], [L * 0.98, inner * 0.82], [L * 0.8, inner + belt * 0.35], [-L * 0.97, inner + belt * 0.35]])
  g.fillStyle = paint(0.55); g.fill(); g.strokeStyle = edge; g.lineWidth = 0.13; g.stroke()
  poly(g, [[L * 0.62, -inner * 0.92], [L * 0.96, -inner * 0.78], [L * 0.96, inner * 0.78], [L * 0.62, inner * 0.92]]); g.fillStyle = paint(0.68); g.fill()
  g.fillStyle = paint(0.47); g.fillRect(-L * 0.93, -inner * 0.85, L * 0.42, inner * 1.7)
  g.beginPath(); for (let x = -L * 0.88; x < -L * 0.54; x += 0.32) { g.moveTo(x, -inner * 0.68); g.lineTo(x, -inner * 0.1); g.moveTo(x, inner * 0.1); g.lineTo(x, inner * 0.68) }
  g.strokeStyle = 'oklch(0.2 0.01 90 / 0.75)'; g.lineWidth = 0.13; g.stroke()
  if (!top.turret) { poly(g, [[-L * 0.42, -inner * 0.9], [L * 0.38, -inner * 0.9], [L * 0.66, -inner * 0.6], [L * 0.66, inner * 0.6], [L * 0.38, inner * 0.9], [-L * 0.42, inner * 0.9]]); g.fillStyle = paint(0.63); g.fill(); g.strokeStyle = edge; g.stroke() }
  g.restore()

  // Gun and turret. A gun in the hull turns about its mount near the front.
  const px = top.turret ? 0 : L * 0.42
  g.save(); g.translate(Math.cos(now.hull * RAD) * px, Math.sin(now.hull * RAD) * px); g.rotate(now.gun * RAD)
  const l = L * 0.6, t = inner * 1.02, reach = top.barrel - kick * 0.7
  if (top.turret) { g.save(); g.rotate(-now.gun * RAD); g.translate(0.3, 0.45); g.rotate(now.gun * RAD); g.beginPath(); g.ellipse(-l * 0.1, 0, l * 0.98, t, 0, 0, 7); g.fillStyle = 'oklch(0.12 0.012 110 / 0.42)'; g.fill(); g.restore() }
  if (top.barrel > 0) for (const y of top.barrels === 2 ? [-0.42, 0.42] : [0]) {
    const fat = top.barrels === 2 ? 0.17 : 0.24
    g.fillStyle = edge; g.fillRect(0.3, y - fat, reach - 0.3, fat * 2)
    g.fillStyle = paint(0.7); g.fillRect(0.3, y - fat * 0.62, reach - 0.36, fat * 0.95)
    if (top.barrels === 1) { g.fillStyle = edge; g.fillRect(reach - 0.62, y - fat * 1.4, 0.62, fat * 2.8) }
  }
  if (top.turret) {
    poly(g, [[-l * 1.02, -t * 0.62], [-l * 0.5, -t * 0.96], [l * 0.35, -t * 0.9], [l * 0.88, -t * 0.46], [l * 0.88, t * 0.46], [l * 0.35, t * 0.9], [-l * 0.5, t * 0.96], [-l * 1.02, t * 0.62]])
    g.fillStyle = paint(0.66); g.fill(); g.strokeStyle = edge; g.lineWidth = 0.13; g.stroke()
    poly(g, [[l * 0.35, -t * 0.86], [l * 0.84, -t * 0.44], [l * 0.84, t * 0.44], [l * 0.35, t * 0.86]]); g.fillStyle = paint(0.76); g.fill()
    if (top.barrel === 0) for (const y of [-t * 0.7, t * 0.7]) { g.beginPath(); g.roundRect(-0.7, y - 0.36, 2, 0.72, 0.15); g.fillStyle = paint(0.5); g.fill(); g.strokeStyle = edge; g.stroke() }
    for (const [x, y, r] of [[-l * 0.3, -t * 0.42, 0.4], [-l * 0.18, t * 0.4, 0.33]] as const) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = paint(0.55); g.fill(); g.strokeStyle = edge; g.lineWidth = 0.1; g.stroke() }
  } else { g.beginPath(); g.arc(0.1, 0, 0.6, 0, 7); g.fillStyle = paint(0.6); g.fill(); g.strokeStyle = edge; g.lineWidth = 0.13; g.stroke() }
  g.restore(); g.restore()
}
