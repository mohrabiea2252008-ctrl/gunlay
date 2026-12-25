// Finds the tip of the main gun in a War Thunder vehicle card (512 x 256, transparent, vehicle facing right).
// The vehicle is opaque and its ground shadow is not, so the outline comes from the alpha channel alone.
// A barrel is an "arm": a long, thin, straight part of the outline with a free right end.

const SOLID = 236

/** 1 where the vehicle is drawn, 0 for background and ground shadow. */
export function solidMask(alpha) {
  const mask = new Uint8Array(alpha.length)
  for (let i = 0; i < alpha.length; i++) mask[i] = alpha[i] >= SOLID ? 1 : 0
  return mask
}

/** Bounds of the vehicle in pixels, ignoring stray specks: left, top, right, bottom (exclusive). */
export function bounds(mask, w, h) {
  const cols = new Uint16Array(w)
  const rows = new Uint16Array(h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) { cols[x]++; rows[y]++ }
  const first = (a) => a.findIndex((n) => n > 1)
  const last = (a) => a.findLastIndex((n) => n > 1) + 1
  return [first(cols), first(rows), last(cols), last(rows)]
}

/** Fills holes such as the openings of a muzzle brake. */
function fillHoles(mask, w, h, maxArea) {
  const seen = new Uint8Array(mask)
  const stack = []
  for (let start = 0; start < seen.length; start++) {
    if (seen[start]) continue
    const area = []
    let open = false
    stack.push(start)
    seen[start] = 1
    while (stack.length) {
      const i = stack.pop()
      area.push(i)
      const x = i % w
      const y = (i - x) / w
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) open = true
      if (x > 0 && !seen[i - 1]) { seen[i - 1] = 1; stack.push(i - 1) }
      if (x < w - 1 && !seen[i + 1]) { seen[i + 1] = 1; stack.push(i + 1) }
      if (y > 0 && !seen[i - w]) { seen[i - w] = 1; stack.push(i - w) }
      if (y < h - 1 && !seen[i + w]) { seen[i + w] = 1; stack.push(i + w) }
    }
    if (!open && area.length <= maxArea) for (const i of area) mask[i] = 1
  }
}

/** Removes upright lines up to `n - 1` pixels wide: antennas and rails. */
function dropUprights(mask, w, h, n) {
  const out = new Uint8Array(mask.length)
  for (let y = 0; y < h; y++) {
    let run = 0
    for (let x = 0; x <= w; x++) {
      if (x < w && mask[y * w + x]) run++
      else {
        if (run >= n) out.fill(1, y * w + x - run, y * w + x)
        run = 0
      }
    }
  }
  return out
}

/** Least-squares line through points: y = a + b x, with the root mean square error. */
function fit(points) {
  const n = points.length
  const mx = points.reduce((s, p) => s + p[0], 0) / n
  const my = points.reduce((s, p) => s + p[1], 0) / n
  let sxx = 0
  let sxy = 0
  for (const [x, y] of points) { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my) }
  const b = sxx ? sxy / sxx : 0
  const a = my - b * mx
  return { a, b, rms: Math.sqrt(points.reduce((s, [x, y]) => s + (y - a - b * x) ** 2, 0) / n) }
}

/** Every arm of the outline with a free right end, best barrel first. */
export function arms(alpha, w, h) {
  const base = solidMask(alpha)
  const box = bounds(base, w, h)
  fillHoles(base, w, h, 160)
  const mask = dropUprights(base, w, h, 5)
  const runs = []
  for (let x = 0; x < w; x++) {
    const col = []
    for (let y = 0; y < h; y++) {
      if (!mask[y * w + x]) continue
      const top = y
      while (y < h && mask[y * w + x]) y++
      col.push([top, y])
    }
    runs.push(col)
  }
  const touches = (a, b) => a[0] < b[1] && b[0] < a[1]
  const found = []
  for (let x = w - 1; x > 0; x--) {
    for (const start of runs[x]) {
      if (x < w - 1 && runs[x + 1].some((r) => touches(r, start))) continue
      const path = [[x, start[0], start[1]]]
      let cur = start
      let widest = 0
      for (let q = x - 1; q >= 0; q--) {
        const next = runs[q].filter((r) => touches(r, cur))
        if (!next.length) break
        const run = [next[0][0], next.at(-1)[1]]
        const t = run[1] - run[0]
        if (path.length >= 7 && t > Math.max(widest * 1.45, widest + 4)) break
        if (t > 48) break
        widest = Math.max(widest, t)
        path.push([q, ...run])
        cur = run
      }
      if (path.length < 9) continue
      // The rounded tip and the root next to the turret bend the centre line.
      const body = path.slice(Math.min(4, path.length >> 2), Math.max(8, Math.floor(path.length * 0.92)))
      const line = fit(body.map(([q, t, b]) => [q, (t + b - 1) / 2]))
      const thick = body.map(([, t, b]) => b - t).sort((m, n) => m - n)[body.length >> 1]
      const y = line.a + line.b * x
      const len = path.length * Math.hypot(1, line.b)
      const [root] = path.at(-1)
      let backing = 0
      for (let q = root - 1; q >= Math.max(0, root - 60); q--) {
        const yq = Math.round(line.a + line.b * q)
        if (yq >= 0 && yq < h && base[yq * w + q]) backing++
      }
      backing /= 60
      const up = 1 - (y - box[1]) / (box[3] - box[1])
      const score = len * Math.sqrt(Math.min(thick, 16)) / (1 + line.rms) * (up < 0.35 ? 0.25 : up < 0.5 ? 0.7 : 1) * Math.min(1, len / thick / 2) * (0.1 + 0.9 * Math.min(1, Math.max(0, backing - 0.15) / 0.55))
      found.push({ x, y, angle: -Math.atan(line.b) * 180 / Math.PI, len, thick, rms: line.rms, up, backing, score })
    }
  }
  return { box, arms: found.sort((a, b) => b.score - a.score) }
}
