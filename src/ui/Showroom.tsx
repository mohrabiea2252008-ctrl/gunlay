import { ChevronLeft, ChevronRight } from 'lucide-react'
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react'
import type { Art } from '../types2'
import type { Photo } from './PhotoStage'
import { PhotoStage } from './PhotoStage'
import { Ratings } from './Ratings'
import { Roll, Stage } from './Stage'

export interface Figure { label: string; value: string; unit?: string }

interface Props {
  id: string; name: string; kind: string;
  br?: { ab: number; rb: number; sb: number }
  art?: Art | undefined; photo?: Photo | undefined
  figures: Figure[]
  onStep: (d: 1 | -1) => void; onGarage: () => void
  actions?: ReactNode; children: ReactNode
}

/** The top of every vehicle page: the vehicle, its name, five figures, and what to do next. */
export function Showroom({ id, name, kind, br, art, photo, figures, onStep, onGarage, actions, children }: Props) {
  const hero = useRef<HTMLElement>(null)
  const [gone, setGone] = useState(false)
  useEffect(() => {
    if (!hero.current) return
    const o = new IntersectionObserver(([e]) => setGone(!e!.isIntersecting && e!.boundingClientRect.bottom < 80), { rootMargin: '-72px 0px 0px' })
    o.observe(hero.current)
    return () => o.disconnect()
  }, [])
  return (
    <main className="showroom">
      <div className="follow" data-on={gone || undefined} inert={!gone}>
        {(photo?.file ?? art?.file) && <img src={photo?.file ?? art?.file} alt="" height="44" />}
        <strong>{name}</strong>
        <button type="button" className="icon" aria-label="Previous vehicle" onClick={() => onStep(-1)}><ChevronLeft /></button>
        <button type="button" className="icon" aria-label="Next vehicle" onClick={() => onStep(1)}><ChevronRight /></button>
        <span>{actions}</span>
      </div>
      <section ref={hero} className="hero" data-photo={photo ? '' : undefined} style={photo && { '--tone': photo.tone } as CSSProperties}>
        {photo && <PhotoStage photo={photo} />}
        <header>
          <Roll as="h1" className={name.length > 17 ? 'name long' : 'name'}>{name}</Roll>
          <p className="plate-kind"><Roll>{kind}</Roll></p>
          {br && <Ratings br={br} />}
          <div className="hero-actions">
            <div className="turn">
              <button type="button" className="icon" aria-label="Previous vehicle" onClick={() => onStep(-1)}><ChevronLeft /></button>
              <button type="button" className="secondary" aria-haspopup="dialog" onClick={onGarage}>Change vehicle</button>
              <button type="button" className="icon" aria-label="Next vehicle" onClick={() => onStep(1)}><ChevronRight /></button>
            </div>
            {actions}
          </div>
        </header>
        {!photo && <Stage id={id} name={name} art={art} />}
        <dl className="figures">{figures.map((f) => <div key={f.label}><dt>{f.label}</dt><dd><Roll>{f.value}</Roll>{f.unit && <small>{f.unit}</small>}</dd></div>)}</dl>
      </section>
      <div className="chapters">{children}</div>
    </main>
  )
}

export function Chapter({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  return <section className={wide ? 'chapter wide' : 'chapter'}><h2>{title}</h2><div>{children}</div></section>
}

/** "Top speed of 80 km/h (best 8 percent at this rating)" becomes the fact and, under it, how it compares. */
function Fact({ text }: { text: string }) {
  const [, fact = text, rank] = /^(.*?)(?: \(([^()]*)\))?$/.exec(text) ?? []
  const place = rank
    ?.replace(/^best (\d+) percent/, 'In the best $1% ').replace(/^worst (\d+) percent/, 'In the worst $1% ')
    .replace(/^matches or beats (\d+) percent/, 'As good as or better than $1% ').replace(/^(\d+) percent match or beat it/, '$1% do as well or better ')
    .replace(/^(\d+) percent have one/, '$1% have one ').replace(/^typical /, 'Typical: ').replace(/ +/g, ' ')
  return <li>{fact.replace('of kinetic penetration before slope', 'of penetration, more when sloped')}{place && <small>{place}</small>}</li>
}

export function GoodAndBad({ strengths, weaknesses }: { strengths: string[]; weaknesses: string[] }) {
  return (
    <div className="good-bad">
      {strengths.length > 0 && <div><h3>Use this</h3><ul>{strengths.map((s) => <Fact key={s} text={s} />)}</ul></div>}
      {weaknesses.length > 0 && <div><h3>Watch out for</h3><ul>{weaknesses.map((s) => <Fact key={s} text={s} />)}</ul></div>}
    </div>
  )
}
