import { Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Player, Scene as Drawn } from '../ascii/player'
import type { DuelPlan } from '../types2'

interface Line { at: number; text: string }

/** A small lesson drawn in characters. The caption says what is happening, so the picture is never the only way to learn it. */
export function Scene({ id, title, duel }: { id: string; title?: string; /** Two vehicles acting out their own plan, instead of a lesson. Pictures by address. */ duel?: { me: string; foe: string; plan: DuelPlan } | undefined }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const player = useRef<Player | null>(null)
  const [lines, setLines] = useState<Line[]>([])
  const [now, setNow] = useState(0)
  const [on, setOn] = useState(true)
  const [name, setName] = useState(title ?? '')
  useEffect(() => {
    let live = true
    const drawn: Promise<Drawn | undefined> = duel ? import('../ascii/duel').then((d) => d.duelScene(duel)) : import('../ascii/scenes').then((s) => s.sceneById(id))
    Promise.all([drawn, import('../ascii/player')]).then(([scene, p]) => {
      if (!live || !scene || !canvas.current) return
      setNow(0)
      setLines(scene.captions)
      setName(title ?? scene.title)
      let shown = -1
      player.current = p.createPlayer(canvas.current, scene, {
        onPlaying: setOn,
        onProgress: (v) => { const n = scene.captions.findLastIndex((c) => c.at <= v); if (n !== shown) { shown = n; setNow(n) } },
      })
      setOn(player.current.playing)
    }, () => {})
    return () => { live = false; player.current?.destroy(); player.current = null }
  }, [id, title, duel?.me, duel?.foe, duel?.plan]) // eslint-disable-line
  return (
    <figure className="scene-box">
      <canvas ref={canvas} role="img" aria-label={`${name}: ${lines.map((l) => l.text).join(' ')}`} />
      <figcaption>
        <span aria-hidden="true">{lines[Math.max(now, 0)]?.text ?? ''}</span>
        <button type="button" className="icon" aria-label={on ? 'Pause the animation' : 'Play the animation'} onClick={() => (on ? player.current?.pause() : player.current?.play())}>{on ? <Pause /> : <Play />}</button>
      </figcaption>
    </figure>
  )
}
