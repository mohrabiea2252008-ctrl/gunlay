/** Smoke textures, computed once: no image files to load. */

export const PUFF = 256
export const VARIANTS = 4 // laid out 2 x 2 in one sheet
export const SHEET = PUFF * 2
export const TILE = 128

export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Fractal value noise that wraps at the edges, 0 to 1. */
function wrapNoise(size: number, cells: number, octaves: number, rand: () => number): Float32Array {
  const out = new Float32Array(size * size)
  let amp = 1
  let total = 0
  for (let o = 0; o < octaves; o++, cells *= 2, amp *= 0.55) {
    const grid = Float32Array.from({ length: cells * cells }, rand)
    total += amp
    for (let y = 0; y < size; y++) {
      const gy = (y / size) * cells
      const y0 = Math.floor(gy)
      const ty = gy - y0
      const sy = ty * ty * (3 - 2 * ty)
      const r0 = y0 * cells
      const r1 = ((y0 + 1) % cells) * cells
      for (let x = 0; x < size; x++) {
        const gx = (x / size) * cells
        const x0 = Math.floor(gx)
        const x1 = (x0 + 1) % cells
        const tx = gx - x0
        const sx = tx * tx * (3 - 2 * tx)
        const a = grid[r0 + x0]! + (grid[r0 + x1]! - grid[r0 + x0]!) * sx
        const b = grid[r1 + x0]! + (grid[r1 + x1]! - grid[r1 + x0]!) * sx
        out[y * size + x]! += amp * (a + (b - a) * sy)
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i]! /= total
  return out
}

/** Box blur, both ways, with a running sum. */
function blur(from: Float32Array, r: number): Float32Array {
  let a = from
  for (const [step, line] of [[1, PUFF], [PUFF, 1]] as const) {
    const b = new Float32Array(a.length)
    for (let l = 0; l < PUFF; l++) {
      let sum = 0
      for (let i = -r; i < PUFF; i++) {
        if (i + r < PUFF) sum += a[l * line + (i + r) * step]!
        if (i - r - 1 >= 0) sum -= a[l * line + (i - r - 1) * step]!
        if (i >= 0) b[l * line + i * step] = sum / (2 * r + 1)
      }
    }
    a = b
  }
  return a
}

/** Three independent wrapping noises in r, g and b. Used to stir and tear the puffs while they move. */
export function makeTile(): Uint8Array {
  const rand = rng(7)
  const layers = [wrapNoise(TILE, 4, 4, rand), wrapNoise(TILE, 4, 4, rand), wrapNoise(TILE, 8, 4, rand)]
  const px = new Uint8Array(TILE * TILE * 4).fill(255)
  for (let c = 0; c < 3; c++) for (let i = 0; i < TILE * TILE; i++) px[i * 4 + c] = Math.max(0, Math.min(255, (layers[c]![i]! - 0.5) * 420 + 128))
  return px
}

/**
 * Four billowing puffs. Each is a pile of spheres, large ones carrying smaller ones, seen from the front:
 * r = density, g and b = surface normal, a = 255. The normal is what lets the flash and the sky light the smoke.
 */
export function makePuffs(): Uint8Array {
  const px = new Uint8Array(SHEET * SHEET * 4).fill(255)
  for (let v = 0; v < VARIANTS; v++) {
    const rand = rng(101 + v * 17)
    const h = new Float32Array(PUFF * PUFF)
    const lump = (cx: number, cy: number, cz: number, r: number) => {
      // Fill the cell, so little of each quad is drawn for nothing.
      cx *= 1.22; cy *= 1.22; cz *= 1.22; r *= 1.22
      const lo = (c: number) => Math.max(0, Math.floor(((c - r + 1) / 2) * PUFF))
      const hi = (c: number) => Math.min(PUFF - 1, Math.ceil(((c + r + 1) / 2) * PUFF))
      for (let y = lo(cy); y <= hi(cy); y++) {
        const dy = (y / PUFF) * 2 - 1 - cy
        for (let x = lo(cx); x <= hi(cx); x++) {
          const dx = (x / PUFF) * 2 - 1 - cx
          const q = r * r - dx * dx - dy * dy
          if (q <= 0) continue
          const z = cz + Math.sqrt(q)
          const i = y * PUFF + x
          // Smooth maximum, so lumps melt into each other instead of cutting.
          const k = 0.1
          const m = Math.max(k - Math.abs(h[i]! - z), 0) / k
          h[i] = Math.max(h[i]!, z) + m * m * k * 0.25
        }
      }
    }
    const scatter = (n: number, rMin: number, rMax: number, dMin: number, dMax: number, shell: number) => {
      for (let i = 0; i < n; i++) {
        const a = rand() * Math.PI * 2
        const d = dMin + (dMax - dMin) * Math.sqrt(rand())
        const z = Math.sqrt(Math.max(0, shell * shell - d * d)) * 0.8
        lump(Math.cos(a) * d, Math.sin(a) * d * 0.92, z, rMin + (rMax - rMin) * rand())
      }
    }
    scatter(8, 0.28, 0.4, 0, 0.26, 0)
    scatter(15, 0.17, 0.27, 0.14, 0.48, 0.4)
    scatter(16, 0.09, 0.15, 0.3, 0.62, 0.5)

    const noise = wrapNoise(PUFF, 5, 4, rand)
    // Smoke has no creases: blur the pile, then let a little noise break it up.
    const soft = blur(blur(h, 7), 7)
    for (let i = 0; i < soft.length; i++) soft[i]! += (noise[i]! - 0.5) * 0.15 * Math.min(1, soft[i]! * 3)
    const ox = (v % 2) * PUFF
    const oy = (v >> 1) * PUFF
    for (let y = 0; y < PUFF; y++) {
      for (let x = 0; x < PUFF; x++) {
        const i = y * PUFF + x
        const o = ((oy + y) * SHEET + ox + x) * 4
        const inside = x > 1 && y > 1 && x < PUFF - 2 && y < PUFF - 2
        const gx = inside ? (soft[i - 2]! - soft[i + 2]!) * (PUFF / 8) : 0
        const gy = inside ? (soft[i - 2 * PUFF]! - soft[i + 2 * PUFF]!) * (PUFF / 8) : 0
        const len = Math.hypot(gx, gy, 1)
        const rx = (x / PUFF) * 2 - 1
        const ry = (y / PUFF) * 2 - 1
        const rim = Math.max(0, Math.min(1, (0.97 - Math.hypot(rx, ry)) / 0.45))
        const dens = inside ? Math.max(0, Math.min(1, (soft[i]! / 0.8) * (0.35 + 0.65 * rim) * Math.min(1, rim * 2.4))) : 0
        px[o] = dens * 255
        px[o + 1] = (gx / len) * 127 + 128
        px[o + 2] = (gy / len) * 127 + 128
      }
    }
  }
  return px
}
