import { Pause, Play } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { DuelPlan } from '../types2'
import type { ArtName } from './art'
import { duelScene } from './duel'
import { captionAt } from './math'
import { createPlayer, type Player, type Scene } from './player'
import { sceneById, type SceneId } from './scenes'
import './ascii.css'

interface Common {
  /** Show the caption track under the picture. Default true. */
  caption?: boolean
  /** Start by itself when it comes into view. Default true. Never when the visitor prefers reduced motion. */
  autoplay?: boolean
  className?: string
}

export function AsciiScene({ id, ...rest }: Common & { id: SceneId | (string & {}) }) {
  const scene = sceneById(id)
  return scene ? <AsciiPlayer scene={scene} {...rest} /> : null
}

/** `me` and `foe` are picture addresses (transparent, facing right) or names of the built-in drawings. */
export function AsciiDuel({ me, foe, plan, meName, foeName, meArt, foeArt, ...rest }: Common & { me: string; foe: string; plan: DuelPlan; meName?: string; foeName?: string; /** Drawing to fall back on, for example artFor(vehicle) */ meArt?: ArtName; foeArt?: ArtName }) {
  const [scene, setScene] = useState<Scene | null>(null)
  useEffect(() => {
    let live = true
    void duelScene({ me, foe, plan, names: meName && foeName ? { me: meName, foe: foeName } : undefined, fallback: { me: meArt, foe: foeArt } }).then((s) => { if (live) setScene(s) })
    return () => { live = false }
  }, [me, foe, plan, meName, foeName, meArt, foeArt])
  return scene ? <AsciiPlayer scene={scene} {...rest} /> : <figure className={`ascii ${rest.className ?? ''}`} aria-busy="true"><div className="ascii-canvas" /></figure>
}

export function AsciiPlayer({ scene, caption = true, autoplay = true, className = '' }: Common & { scene: Scene }) {
  const canvas = useRef<HTMLCanvasElement>(null), range = useRef<HTMLInputElement>(null), player = useRef<Player | null>(null), resume = useRef(false)
  const [playing, setPlaying] = useState(false), [line, setLine] = useState(0)
  const captions = useMemo(() => scene.captions, [scene])

  useEffect(() => {
    if (!canvas.current) return
    const report = (p: number) => {
      if (range.current) { range.current.value = String(p); range.current.style.setProperty('--ascii-at', `${p * 100}%`) }
      const now = captionAt(captions, p)
      setLine(now ? captions.indexOf(now) : 0)
    }
    const p = createPlayer(canvas.current, scene, { autoplay, onProgress: report, onPlaying: setPlaying })
    player.current = p
    setPlaying(p.playing); report(p.progress)
    return () => { p.destroy(); player.current = null }
  }, [scene, autoplay, captions])

  const hold = () => { const p = player.current; if (p?.playing) { resume.current = true; p.pause() } }
  const release = () => { if (resume.current) { resume.current = false; player.current?.play() } }
  return (
    <figure className={`ascii ${className}`}>
      <canvas ref={canvas} className="ascii-canvas" role="img" aria-label={scene.title} />
      {caption && (
        <figcaption className="ascii-captions">
          {captions.map((c, i) => <p key={c.at} className="ascii-caption" data-on={i === line || undefined}>{c.text}</p>)}
        </figcaption>
      )}
      <div className="ascii-controls">
        <button type="button" className="ascii-play" aria-label={playing ? 'Pause' : 'Play'} onClick={() => (playing ? player.current?.pause() : player.current?.play())}>
          {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
        </button>
        <input ref={range} type="range" className="ascii-scrub" min={0} max={1} step={0.005} defaultValue={0} aria-label="Position in the scene" aria-valuetext={captions[line]?.text}
          onPointerDown={hold} onPointerUp={release} onPointerCancel={release} onKeyDown={(e) => { if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') { resume.current = false; player.current?.pause() } }}
          onInput={(e) => player.current?.seek(Number(e.currentTarget.value))} />
      </div>
    </figure>
  )
}
