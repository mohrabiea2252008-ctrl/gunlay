// Photographs public/og.png (1200 x 630), the link preview, in the site's own type and paint.
// Usage: node scripts/og.mjs <path to a puppeteer module> <chrome path>, with the dev server on port 5187.
import { pathToFileURL } from 'node:url'
const { default: puppeteer } = await import(pathToFileURL(process.argv[2]).href)
const b = await puppeteer.launch({ headless: true, executablePath: process.argv[3] })
const p = await b.newPage()
await p.setViewport({ width: 1200, height: 630 })
await p.goto('http://localhost:5187/#/about', { waitUntil: 'networkidle2' })
await p.evaluate(async () => {
  const art = (await (await fetch('/data/art.json')).json()).tanks.germ_pzkpfw_vi_ausf_h1_tiger.file
  const card = document.createElement('div')
  card.innerHTML = `<div style="position:fixed;inset:0;z-index:999;background:oklch(0.79 0.055 88);color:#1b170c;font-family:'Archivo Variable',sans-serif">
    <img src="${art}" style="position:absolute;right:-6px;bottom:24px;width:800px">
    <b style="position:absolute;left:56px;top:44px;font-size:34px;font-weight:600;font-stretch:118%">Gunlay</b>
    <p style="position:absolute;left:56px;top:128px;margin:0;font-size:92px;line-height:.94;font-weight:600;font-stretch:66%;letter-spacing:-.012em">Every tank, jet and ship<br>in War Thunder</p></div>`
  document.body.append(card); await document.fonts.ready; await card.querySelector('img').decode()
})
await p.screenshot({ path: 'public/og.png' }); await b.close()
