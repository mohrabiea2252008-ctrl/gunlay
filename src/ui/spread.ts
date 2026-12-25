/** Moves markers apart until none covers another, as little as possible. Screen pixels in and out, in the same order. */
export function spread(at: readonly (readonly [number, number])[], gap = 26): [number, number][] {
  const out = at.map(([x, y]) => [x, y] as [number, number])
  for (let round = 0; round < 60; round++) {
    let moved = false
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
      const a = out[i]!, b = out[j]!
      let dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy)
      if (d >= gap - 0.01) continue
      if (d < 0.01) { dx = Math.cos(j * 2.4); dy = Math.sin(j * 2.4); d = 1 }
      const push = (gap - Math.hypot(b[0] - a[0], b[1] - a[1])) / 2 + 0.05
      a[0] -= (dx / d) * push; a[1] -= (dy / d) * push; b[0] += (dx / d) * push; b[1] += (dy / d) * push
      moved = true
    }
    if (!moved) break
  }
  return out
}

/** Moves markers off the letters of the zones. */
export const clear = (pins: readonly [number, number][], letters: readonly (readonly [number, number])[], gap = 27): [number, number][] => pins.map(([x, y]) => {
  const z = letters.find((q) => Math.hypot(q[0] - x, q[1] - y) < gap)
  if (!z) return [x, y]
  const d = Math.hypot(x - z[0], y - z[1]) || 1, u = d > 1 ? [(x - z[0]) / d, (y - z[1]) / d] : [0, 1]
  return [z[0] + u[0]! * gap, z[1] + u[1]! * gap]
})
