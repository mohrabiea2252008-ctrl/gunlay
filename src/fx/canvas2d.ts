import type { Renderer } from './gl'
import { KIND, SPRITE } from './pool'
import { makePuffs, PUFF, SHEET, VARIANTS } from './textures'

/** Plain canvas version for browsers without fast WebGL2: baked sprites, no live flash light on the smoke. */
export function create2d(canvas: HTMLCanvasElement): Renderer | null {
  const context = canvas.getContext('2d')
  if (!context) return null
  const c = context
  const SIZE = 128
  const WEAR = 3
  let puffs: Uint8Array | null = null
  let ratio = 1
  const baked = new Map<number, HTMLCanvasElement>()

  /** One puff, coloured and lit, at one of three stages of wear. */
  function sprite(variant: number, wear: number, r: number, g: number, b: number): HTMLCanvasElement {
    const q = (v: number) => Math.round(Math.min(1, v) * 15)
    const key = (((variant * WEAR + wear) * 16 + q(r)) * 16 + q(g)) * 16 + q(b)
    const known = baked.get(key)
    if (known) return known
    puffs ??= makePuffs()
    const s = document.createElement('canvas')
    s.width = s.height = SIZE
    const sc = s.getContext('2d')!
    const image = sc.createImageData(SIZE, SIZE)
    const edge = 0.06 + wear * 0.22
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const from = (((variant >> 1) * PUFF + y * 2) * SHEET + (variant % VARIANTS % 2) * PUFF + x * 2) * 4
        const o = (y * SIZE + x) * 4
        const dens = puffs[from]! / 255
        const nx = (puffs[from + 1]! - 128) / 127
        const ny = (puffs[from + 2]! - 128) / 127
        const sky = Math.max(0, Math.min(1, ((-nx * 0.42 - ny * 0.78 + 0.3) * 0.5 + 0.5) ** 2 * 1.25))
        const lit = 0.42 + 0.68 * sky
        const a = Math.max(0, Math.min(1, (dens - edge) / (0.36 + wear * 0.12)))
        image.data[o] = r * lit * 255
        image.data[o + 1] = g * lit * 255
        image.data[o + 2] = b * lit * 258
        image.data[o + 3] = a * a * (3 - 2 * a) * 255
      }
    }
    sc.putImageData(image, 0, 0)
    if (baked.size > 160) baked.delete(baked.keys().next().value!)
    baked.set(key, s)
    return s
  }

  function radial(stops: readonly [number, string][]): HTMLCanvasElement {
    const s = document.createElement('canvas')
    s.width = s.height = SIZE
    const sc = s.getContext('2d')!
    const g = sc.createRadialGradient(SIZE / 2, SIZE / 2, 0, SIZE / 2, SIZE / 2, SIZE / 2)
    for (const [at, color] of stops) g.addColorStop(at, color)
    sc.fillStyle = g
    sc.fillRect(0, 0, SIZE, SIZE)
    return s
  }
  const flame = radial([[0, 'rgb(255 254 248)'], [0.45, 'rgb(255 246 218)'], [0.7, 'rgb(250 212 150 / .6)'], [1, 'rgb(190 130 80 / 0)']])
  const soft = radial([[0, 'rgb(255 244 220 / .9)'], [0.5, 'rgb(255 236 200 / .35)'], [1, 'rgb(255 230 190 / 0)']])
  const scorch = radial([[0, 'rgb(28 25 21)'], [0.4, 'rgb(28 25 21 / .7)'], [1, 'rgb(28 25 21 / 0)']])

  return {
    resize(w, h, dpr) {
      ratio = dpr
      canvas.width = Math.max(1, Math.round(w * dpr))
      canvas.height = Math.max(1, Math.round(h * dpr))
    },
    draw(d, count) {
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.clearRect(0, 0, canvas.width, canvas.height)
      for (let n = 0; n < count; n++) {
        const i = n * SPRITE
        const kind = d[i + 11]!
        const rx = d[i + 2]!
        const ry = d[i + 3]!
        const heat = d[i + 12]!
        const age = d[i + 14]!
        const cos = Math.cos(d[i + 4]!) * ratio
        const sin = Math.sin(d[i + 4]!) * ratio
        c.setTransform(cos, sin, -sin, cos, d[i]! * ratio, d[i + 1]! * ratio)
        c.globalAlpha = Math.max(0, Math.min(1, d[i + 6]!))
        if (kind === KIND.smoke) {
          const alpha = c.globalAlpha
          c.globalAlpha = alpha * (1 - Math.min(1, heat) * 0.9)
          c.drawImage(sprite(d[i + 5]!, Math.min(WEAR - 1, Math.floor(age * WEAR)), d[i + 8]!, d[i + 9]!, d[i + 10]!), -rx, -ry, rx * 2, ry * 2)
          if (heat > 0.25) {
            c.globalAlpha = Math.min(1, alpha * heat * 1.3)
            c.drawImage(flame, -rx * 0.85, -ry * 0.85, rx * 1.7, ry * 1.7)
          }
        } else if (kind === KIND.flash) {
          c.globalAlpha *= Math.min(1, heat * 1.4)
          c.drawImage(flame, -rx, -ry, rx * 2, ry * 2)
          c.drawImage(flame, -rx, -ry * 0.5, rx * 1.3, ry)
        } else if (kind === KIND.streak) {
          const g = c.createLinearGradient(-rx, 0, rx, 0)
          g.addColorStop(0, 'rgb(230 150 80 / 0)')
          g.addColorStop(1, heat > 0.6 ? 'rgb(255 248 225)' : 'rgb(255 205 135)')
          c.fillStyle = g
          c.fillRect(-rx, -ry * 0.4, rx * 2, ry * 0.8)
        } else if (kind === KIND.ring) {
          c.strokeStyle = `rgb(${d[i + 8]! * 255} ${d[i + 9]! * 255} ${d[i + 10]! * 255})`
          c.globalAlpha *= 0.6
          c.lineWidth = Math.max(1, rx * 0.05)
          c.beginPath()
          c.ellipse(0, 0, rx * 0.9, ry * 0.9, 0, 0, Math.PI * 2)
          c.stroke()
        } else c.drawImage(kind === KIND.glow ? soft : scorch, -rx, -ry, rx * 2, ry * 2)
      }
      c.globalAlpha = 1
    },
    destroy() {
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.clearRect(0, 0, canvas.width, canvas.height)
      baked.clear()
    },
  }
}
