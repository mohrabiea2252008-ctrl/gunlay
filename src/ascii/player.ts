import { clamp, type Caption } from './math'
import { Stage } from './stage'

export type Frame = (stage: Stage, t: number) => void
export interface Scene {
  id: string
  title: string
  /** Seconds */
  duration: number
  /** Progress of the frame shown when nothing may move */
  still: number
  captions: Caption[]
  /** Runs once per player. Returns the frame, which must depend on the time only. */
  setup: () => Frame
}

export interface Player {
  play: () => void
  pause: () => void
  /** Progress 0 to 1 */
  seek: (progress: number) => void
  readonly progress: number
  readonly playing: boolean
  /** Mean and worst milliseconds spent drawing, over the last 240 frames */
  stats: () => { mean: number; worst: number; frames: number }
  /** Read the colours and the size again, for example after a theme change */
  refresh: () => void
  destroy: () => void
}
export interface PlayerOptions {
  onProgress?: (progress: number) => void
  onPlaying?: (playing: boolean) => void
  autoplay?: boolean
  /** False: stop on the last frame. Play then starts from the beginning. */
  loop?: boolean
}

const FADE = 0.32

export function createPlayer(canvas: HTMLCanvasElement, scene: Scene, opt: PlayerOptions = {}): Player {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const stage = new Stage(canvas), frame = scene.setup(), times: number[] = []
  let t = still ? scene.still * scene.duration : 0
  let wanted = !still && opt.autoplay !== false
  let seen = false, ready = false, raf = 0, last = 0, dead = false, faded = wanted && opt.loop !== false

  const draw = () => {
    if (!ready || dead || !canvas.width) return
    const a = performance.now()
    stage.begin()
    frame(stage, t)
    // Only a running loop dissolves at its ends. A sought or still frame is always whole.
    if (faded) stage.veil(Math.max(1 - t / FADE, 1 - (scene.duration - t) / FADE))
    times.push(performance.now() - a)
    if (times.length > 240) times.shift()
  }
  const tick = (now: number) => {
    raf = 0
    if (!running()) return
    // After a stall the scene goes on from where it was and does not jump.
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 0
    last = now
    const end = opt.loop === false && t + dt >= scene.duration
    t = end ? scene.duration * 0.9999 : (t + dt) % scene.duration
    faded = opt.loop !== false
    draw()
    opt.onProgress?.(t / scene.duration)
    if (end) { wanted = false; opt.onPlaying?.(false); return }
    raf = requestAnimationFrame(tick)
  }
  const running = () => wanted && seen && ready && !dead && !document.hidden
  const wake = () => {
    if (running()) { if (!raf) { last = 0; raf = requestAnimationFrame(tick) } } else if (raf) { cancelAnimationFrame(raf); raf = 0 }
  }
  const fit = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!ready || !w || !h) return
    stage.resize(w, h, Math.min(window.devicePixelRatio || 1, 2))
    draw()
  }
  const io = new IntersectionObserver((e) => { seen = e[e.length - 1]!.isIntersecting; wake() }, { rootMargin: '60px' })
  const ro = new ResizeObserver(fit)
  io.observe(canvas); ro.observe(canvas)
  document.addEventListener('visibilitychange', wake)
  document.fonts.load('16px "B612 Mono"').catch(() => undefined).then(() => { if (!dead) { ready = true; fit(); wake() } })

  return {
    play: () => { wanted = true; if (opt.loop === false && t >= scene.duration * 0.999) t = 0; opt.onPlaying?.(true); wake() },
    pause: () => { wanted = false; opt.onPlaying?.(false); wake() },
    seek: (p) => { t = clamp(p) * scene.duration * 0.9999; faded = false; draw(); opt.onProgress?.(clamp(p)) },
    get progress() { return t / scene.duration },
    get playing() { return wanted },
    stats: () => ({ mean: times.reduce((s, v) => s + v, 0) / (times.length || 1), worst: Math.max(0, ...times), frames: times.length }),
    refresh: fit,
    destroy: () => { dead = true; cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); document.removeEventListener('visibilitychange', wake) },
  }
}
