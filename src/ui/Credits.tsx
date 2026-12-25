import { useState } from 'react'
import { useJson } from '../data/more'
import { Sheet } from './Picker'
import type { Photo } from './PhotoStage'

/** The licences of the photographs ask for the author to be named. One list, one click from every vehicle page. */
export function Credits() {
  const [open, setOpen] = useState(false)
  const all = useJson<{ photos: Record<string, Photo> }>(open ? '/data/photos.json' : null)
  return (
    <>
      <button type="button" className="quiet" aria-haspopup="dialog" onClick={() => setOpen(true)}>Photo credits</button>
      <Sheet open={open} wide title="Photo credits" onClose={() => setOpen(false)}>
        <ul className="credits">{Object.entries(all?.photos ?? {}).sort((a, b) => a[1].shows.localeCompare(b[1].shows)).map(([k, p]) => (
          <li key={k}><img src={p.file} alt="" width="72" height="44" loading="lazy" /><span>{p.shows}</span><small>{p.author}, <a href={p.source} target="_blank" rel="noreferrer">source</a>, <a href={p.licenceUrl} target="_blank" rel="noreferrer">{p.licence}</a>, {p.changes ?? 'cropped and resized'}</small></li>
        ))}</ul>
      </Sheet>
    </>
  )
}
