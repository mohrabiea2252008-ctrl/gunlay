/**
 * Recoil of a flat tank picture. The barrel cannot run back in a picture, so the whole vehicle rocks back
 * on its rear and settles on its suspension.
 */

export interface RecoilInput {
  /** Gun calibre, mm. */
  calibre: number
  /** Vehicle mass, tonnes. 35 when not known. */
  massT?: number
  /** Drawn width of the vehicle, px. */
  width?: number
  /** Start of each round in ms, as returned by fx.muzzle(). One round at 0 by default. */
  shots?: readonly number[]
  /** 1 when the picture faces right, -1 when it is mirrored. */
  facing?: 1 | -1
  /** Follows the visitor's system setting when left out. */
  reducedMotion?: boolean
}

export interface Pose { x: number; y: number; rotate: number }

export interface Recoil {
  /** ms until the vehicle stands still. 0 with reduced motion. */
  duration: number
  /** Value for CSS transform-origin: the rear end of the track, on the ground. */
  origin: string
  /** Offset in px and rotation in degrees (CSS direction) at a time in ms. */
  at(ms: number): Pose
  /** The same as a CSS transform. */
  css(ms: number): string
  /** For element.animate(recoil.keyframes(), { duration: recoil.duration }). */
  keyframes(): Keyframe[]
}

export function recoil({ calibre, massT = 35, width = 420, shots = [0], facing = 1, reducedMotion }: RecoilInput): Recoil {
  const still = reducedMotion ?? (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
  const mass = Math.max(1.5, massT)
  // Rough push of a gun in kN·s, 18 for a 120 mm tank gun. Shaped by eye, not a data sheet:
  // small guns are drawn stronger than life, or a burst would not show at all.
  const push = 18 * (calibre / 120) ** 2.3
  // Heavier vehicles rock slower: about 1.3 Hz at 60 t, 2 Hz at 10 t.
  const w = 2 * Math.PI * Math.max(1.2, 1.3 * (60 / mass) ** 0.24)
  const damp = 0.3
  const wd = w * Math.sqrt(1 - damp * damp)
  // The push works about 1.2 m above the middle of a hull some 7 m long. 2.6 makes it readable at picture size.
  const kick = (push * 1.2) / (mass * 4.6)
  // tanh keeps a howitzer on a light hull from standing on its tail.
  const tilt = 4 * Math.tanh((((kick / wd) * 180) / Math.PI) * 2.6 / 4)
  const metre = width / 8
  const slide = metre * 0.22 * Math.tanh(((push / mass / wd) * 1.4) / 0.22)
  const last = shots.length ? Math.max(...shots) : 0
  const duration = still ? 0 : last + Math.min(1600, (Math.log(Math.max(1.5, tilt / 0.012)) / (damp * w)) * 1000)

  const at = (ms: number): Pose => {
    let rock = 0
    let back = 0
    if (!still && ms < duration) {
      for (const shot of shots) {
        const t = (ms - shot) / 1000
        if (t <= 0) continue
        const swing = Math.exp(-damp * w * t)
        rock += swing * Math.sin(wd * t)
        // The hull runs back a little sooner than it tips, and creeps home without swinging past.
        back += t * w * 1.6 * Math.exp(1 - t * w * 1.6)
      }
      const settle = Math.min(1, (duration - ms) / 120)
      rock *= settle
      back *= settle
    }
    return { x: -facing * slide * back, y: 0, rotate: -facing * tilt * rock }
  }
  const css = (ms: number) => {
    const p = at(ms)
    return `translate(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px) rotate(${p.rotate.toFixed(3)}deg)`
  }
  return {
    duration,
    origin: facing === 1 ? '12% 86%' : '88% 86%',
    at,
    css,
    keyframes() {
      const n = Math.max(1, Math.ceil(duration / 16))
      return Array.from({ length: n + 1 }, (_, i) => ({ transform: css((i / n) * duration) }))
    },
  }
}
