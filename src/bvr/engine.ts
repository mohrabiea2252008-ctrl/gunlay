import type { Aircraft, BvrPlan, Missile } from '../types2'
import { SPREAD } from '../ui/matchmaking'
import data from './facts.json'

/**
 * Long-range missile plan for one aircraft. Pure: the same input always gives the same plan.
 *
 * facts.json comes from the game files with missiles.json (scripts/data/missiles.mjs):
 * - low, mid, high: the launch table at 1,000, 5,000 and 10,000 m, shooter and target both at Mach 0.9 and head on.
 *   First number: outer limit, a target that flies straight on. Second: the table's closer "dogfight" limit.
 * - radar.look: "all" finds targets against the ground from any side, "head-on" only ones that close on you,
 *   "mti" is an older moving-target filter, "none" is a plain pulse radar that needs sky behind the target.
 */
interface MissileFacts {
  low?: number[]; mid?: number[]; high?: number[]
  loft?: boolean; inertial?: boolean; doppler?: boolean; multipath?: number; seekerKm?: number; heatKm?: number[]; irccm?: boolean
}
interface AirFacts {
  load: Record<string, number>
  radar?: { name: string; km: number; look: string; tws: boolean; pod?: boolean }
  irst?: boolean; rwr: boolean
}
const FACTS = data as unknown as { missiles: Record<string, MissileFacts>; aircraft: Record<string, AirFacts> }

type Carried = { m: Missile; f: MissileFacts; short: string; load?: number; inner: number; outer: number; power: number }

/** Below this inner limit, km, a radar missile is a head-on opener and no long-range weapon. */
const CLOSE_ONLY = 5
/** A heat seeker counts as long range when the game lists at least this, km. */
const LONG_HEAT = 45
/** Same groups as the matchmaking view: equal rating, up to SPREAD above, up to SPREAD below. */
const SAME = 0.01

const km = (x: number) => `${Math.round(x)} km`
/** "AIM-120A AMRAAM" reads better as "AIM-120A" inside a sentence. */
export const shortName = (n: string) => n.replace(/^(AIM-[\w/+-]+).*$/, '$1').replace(/ \(Dogfight\)$/, '')

/** Inner and outer launch limit in km, averaged between 1,000 and 5,000 m. Older missiles have no table, so scale the listed range the way it scales for the ones that do. */
function reach(m: Missile, f: MissileFacts): [number, number] {
  if (f.low && f.mid) return [(f.low[1]! + f.mid[1]!) / 2, (f.low[0]! + f.mid[0]!) / 2]
  const listed = m.rangeKm ?? 0
  return [Math.min(listed * 0.19, 14), Math.min(listed * 0.6, 95)]
}

/**
 * One number to rank missiles by. Mostly the inner limit, some of the outer one, less for a missile that cannot turn hard,
 * more for one that finishes alone, less for a seeker that loses its target in ground returns. Never shown to the player.
 */
function carried(m: Missile, load?: number): Carried {
  const f = FACTS.missiles[m.name] ?? {}
  const [inner, outer] = reach(m, f)
  const pull = Math.sqrt(Math.min(1, Math.max(0.35, (m.g ?? 25) / 35)))
  const self = m.guidance === 'arh' ? 1.5 : m.guidance === 'sarh' ? 1 : 0.45
  const clutter = m.guidance === 'sarh' && f.doppler === false ? 0.7 : 1
  const power = (inner * 0.8 + outer * 0.1) * pull * self * clutter + (f.high?.[0] ?? 0) / 1000 + (m.speed ?? 0) / 1e6
  return { m, f, short: shortName(m.name), load, inner, outer, power }
}

const isRadar = (m: Missile) => m.guidance === 'arh' || m.guidance === 'sarh'
function arsenal(a: Aircraft, missiles: Record<string, Missile>): Carried[] {
  const load = FACTS.aircraft[a.id]?.load
  const names = [...new Set(a.aam.map((w) => w.name))]
  // The missile file decides how a missile guides. The aircraft file repeats it.
  return names.flatMap((n) => missiles[n] ?? [])
    .filter((m) => isRadar(m) || (m.guidance.startsWith('ir') && (m.rangeKm ?? 0) >= LONG_HEAT))
    .map((m) => carried(m, load?.[m.name]))
    .sort((x, y) => Number(isRadar(y.m)) - Number(isRadar(x.m)) || y.power - x.power || x.m.name.localeCompare(y.m.name))
}

const LOOK: Record<string, number> = { all: 1, 'head-on': 0.92, mti: 0.8, none: 0.65 }
/** The aircraft as a long-range threat: its best radar missile, held back by a radar that cannot look down and by a small load. */
function threat(a: Aircraft, missiles: Record<string, Missile>): { best?: Carried; score: number } {
  const best = arsenal(a, missiles).find((c) => isRadar(c.m))
  if (!best) return { score: 0 }
  const look = LOOK[FACTS.aircraft[a.id]?.radar?.look ?? 'none'] ?? 0.65
  const few = best.load !== undefined && best.load <= 2 ? 0.88 : 1
  return { best, score: best.power * look * few }
}

// ---------------------------------------------------------------- how it stands

type Standing = BvrPlan['standing'][number]
interface Field { jets: Aircraft[]; better: number; worse: number; /** How many of the armed ones have a shorter close limit */ shorter: number; armed: number; active: number; closeOnly: number; top?: { a: Aircraft; c: Carried }; verdict: Standing['verdict'] }

function field(me: Aircraft, mine: { best?: Carried; score: number }, peers: Aircraft[], missiles: Record<string, Missile>, from: number, to: number): Field {
  const jets = peers.filter((p) => p.id !== me.id && p.jet && p.cls !== 'helicopter' && p.br.rb - me.br.rb > from && p.br.rb - me.br.rb <= to)
  const rated = jets.map((a) => ({ a, ...threat(a, missiles) }))
  const strong = [...rated].sort((x, y) => y.score - x.score || x.a.id.localeCompare(y.a.id))[0]
  const better = rated.filter((r) => r.score > mine.score * 1.1).length
  const worse = rated.filter((r) => r.score < mine.score * 0.9).length
  const lead = jets.length ? (worse - better) / jets.length : 0
  let verdict: Standing['verdict'] = lead >= 0.34 ? 'ahead' : lead <= -0.34 ? 'behind' : 'even'
  if (verdict === 'ahead' && mine.best!.inner < CLOSE_ONLY) verdict = 'even'
  return {
    jets, verdict, better, worse,
    shorter: rated.filter((r) => r.best && r.best.inner >= CLOSE_ONLY && r.best.inner < mine.best!.inner - 0.3).length,
    armed: rated.filter((r) => r.best && r.best.inner >= CLOSE_ONLY).length,
    closeOnly: rated.filter((r) => r.best && r.best.inner < CLOSE_ONLY).length,
    active: rated.filter((r) => r.best?.m.guidance === 'arh').length,
    top: strong?.best && { a: strong.a, c: strong.best },
  }
}

const br = (x: number) => x.toFixed(1)
function explain(f: Field, mine: Carried): string {
  const n = f.jets.length
  const lo = br(Math.min(...f.jets.map((j) => j.br.rb)))
  const hi = br(Math.max(...f.jets.map((j) => j.br.rb)))
  const rated = lo === hi ? `at ${lo}` : `from ${lo} to ${hi}`
  const who = n === 1 ? `the one other jet rated ${rated}` : `the ${n} jets rated ${rated}`
  if (!f.armed) return `${cap(who === `the ${n} jets rated ${rated}` ? `none of ${who}` : `${who} does not`)} ${n === 1 ? 'have' : 'has'} a long-range radar missile${mine.inner < CLOSE_ONLY ? ', and yours is a close-range one' : ''}. ${mine.inner < CLOSE_ONLY ? 'This fight is decided up close.' : 'You shoot first.'}`
  const count = f.armed === n ? (n === 1 ? cap(who) : `All of ${who}`) : `${f.armed} of ${who}`
  const has = f.armed === 1 || n === 1 ? 'carries' : 'carry'
  const kind = f.active === 0 ? 'none of them active' : f.active >= f.armed ? (f.armed === 1 ? 'an active one' : 'all of them active') : `${f.active} of them active`
  const best = f.top ? ` The one to watch is the ${f.top.a.name} with the ${f.top.c.short}.` : ''
  const mineActive = mine.m.guidance === 'arh'
  let point = ''
  if (mine.inner < CLOSE_ONLY) point = ' They can fire long before you can.'
  else if (!mineActive && f.active > f.jets.length / 2) point = ' They can turn away after firing and you can’t.'
  else if (mineActive && f.active < f.jets.length / 2) point = ` Your ${mine.short} lets you turn away while many of them must keep a lock.`
  else if (f.verdict === 'ahead') point = f.shorter > f.armed / 2 ? ` The ${mine.short} reaches further than most of theirs.` : ' Few of them carry anything clearly better.'
  else if (f.verdict === 'behind') point = f.shorter < f.armed / 2 ? ' Most of them have a better shot than you.' : ' Most of them have the better mix of missile and radar.'
  else point = f.better && f.worse ? ' Some have a better shot than you, some a worse one.' : f.better ? ' Most match yours, a few are better.' : f.worse ? ' Most match yours, a few are worse.' : ' Their missiles are close to yours.'
  return `${count} ${has} a long-range radar missile, ${kind}.${point}${best}`
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function standing(me: Aircraft, mine: { best: Carried; score: number }, peers: Aircraft[], missiles: Record<string, Missile>): { rows: Standing[]; fields: Record<Standing['tier'], Field> } {
  const fields = {
    same: field(me, mine, peers, missiles, -SAME, SAME),
    up: field(me, mine, peers, missiles, SAME, SPREAD + SAME),
    down: field(me, mine, peers, missiles, -SPREAD - SAME, -SAME),
  }
  const rows = (['same', 'up', 'down'] as const).map((tier): Standing => {
    const f = fields[tier]
    if (f.jets.length) return { tier, verdict: f.verdict, why: explain(f, mine.best) }
    const verdict = tier === 'same' ? 'even' : fields.same.verdict
    const why = tier === 'up' ? `No jet is rated above ${br(me.br.rb)}, so you never meet a higher one.`
      : tier === 'down' ? `No jet sits within reach below ${br(me.br.rb)}, so you won’t meet lower ones.` : `No other jet has exactly this rating.`
    return { tier, verdict, why }
  })
  return { rows, fields }
}

// ---------------------------------------------------------------- missiles in words

function reasonFor(c: Carried, best: Carried, i: number): string {
  const { m, f } = c
  const out: string[] = []
  const same = i > 0 && m.guidance === best.m.guidance && f.mid && best.f.mid && Math.abs(c.inner - best.inner) < 0.3
  const at5 = f.mid ? `${Math.round(f.mid[1]!)} km` : ''
  if (m.guidance === 'arh') {
    out.push(i === 0 ? `Active: it has its own radar, which takes over about ${m.activeKm} km from the target. You can turn away then.` : 'Active as well, so you can turn away.')
    if (at5 && !same) out.push(`At 5,000 m height, fire inside about ${at5}.`)
  } else if (m.guidance === 'sarh') {
    out.push('Semi-active: it follows your radar, so keep the lock until it hits.')
    if (at5 && !same) out.push(`At 5,000 m height, fire inside about ${at5}.`)
    else if (!f.mid && m.rangeKm) out.push(`The game lists ${m.rangeKm} km, but only for a target that never turns.`)
    if (f.doppler === false) out.push('It loses a target that has ground behind it, so fire upwards.')
    else if (m.datalink) out.push('Your radar can correct its course on the way.')
    else if (f.inertial) out.push('If the lock drops for a moment, it flies on to where the target should be.')
  } else {
    const front = f.heatKm?.[1]
    out.push('Heat-seeking: it follows the hot engine and gives no radar warning.')
    if (f.heatKm) out.push(`${f.inertial ? 'It can find the target after you fire. It sees a jet' : 'It must see the target before you fire,'} ${front ? `about ${round1(front)} km from the front and ${round1(f.heatKm[0]!)} km from behind` : `and only from behind, at up to ${round1(f.heatKm[0]!)} km`}.`)
    if (!f.inertial && front) out.push('Best against a jet that has turned away.')
  }
  if (same) {
    const far = f.mid![0]! - best.f.mid![0]!
    out.push(far < -5 ? `Fire at the same distance as the ${best.short}. It reaches less far against a target that flies straight.`
      : (m.g ?? 0) < (best.m.g ?? 0) ? `Same distance as the ${best.short}, but it turns less hard: ${m.g} g against ${best.m.g} g.` : `Same distance as the ${best.short} in the game files.`)
  } else if (m.g && isRadar(m) && (m.g <= 22 || m.g >= 45)) out.push(m.g <= 15 ? `It turns weakly (${m.g} g), so any hard turn beats it.` : m.g <= 22 ? `It turns weakly (${m.g} g), so a pilot who sees it can turn away from it.` : `It turns very hard (${m.g} g), so it also works up close.`)
  if (c.load && c.load <= 2 && isRadar(m)) out.push(c.load === 1 ? 'You carry one.' : 'You carry two.')
  return out.join(' ')
}
const round1 = (x: number) => Math.round(x * 10) / 10

// ---------------------------------------------------------------- the plan

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const count = (n: number) => WORDS[n] ?? String(n)

export function bvr(aircraft: Aircraft, missiles: Record<string, Missile>, peers: Aircraft[]): BvrPlan | null {
  const all = arsenal(aircraft, missiles)
  const best = all.find((c) => isRadar(c.m))
  if (!best) return null
  const own = threat(aircraft, missiles)
  const { rows, fields } = standing(aircraft, { best, score: own.score }, peers, missiles)
  const facts = FACTS.aircraft[aircraft.id]
  const radar = facts?.radar
  const look = radar?.look ?? 'none'
  const tws = !!radar?.tws
  const rwr = facts?.rwr ?? true
  const active = best.m.guidance === 'arh'
  const close = best.inner < CLOSE_ONLY
  const lookUp = look === 'none' || look === 'mti' || best.f.doppler === false
  const strike = aircraft.cls === 'attacker' || aircraft.cls === 'bomber' || aircraft.style === 'strike'
  const versus = fields.same.jets.length ? rows[0]!.verdict : 'even'
  /** Active missiles are common enough at this rating to plan around, or only in an uptier */
  const share = (f: Field) => (f.jets.length ? f.active / f.jets.length : 0)
  const facesActive = share(fields.same) >= 0.25
  const activeAbove = !facesActive && share(fields.up) >= 0.25
  const second = all.find((c) => c !== best && isRadar(c.m) && c.m.guidance !== best.m.guidance)
  const heat = all.find((c) => !isRadar(c.m))
  const heatClose = aircraft.aam.map((w) => missiles[w.name]).filter((m): m is Missile => !!m && m.guidance.startsWith('ir')).sort((x, y) => Number(y.guidance === 'ir-all') - Number(x.guidance === 'ir-all') || (y.g ?? 0) - (x.g ?? 0))[0]
  const n = best.short
  const gun = aircraft.guns.length > 0

  const height: BvrPlan['height'] = lookUp || strike ? 'low'
    : active ? (versus === 'behind' ? 'low' : 'high')
    : versus === 'behind' || facesActive ? 'low' : look === 'head-on' ? 'either' : versus === 'ahead' ? 'high' : 'either'

  /** A heavy missile with a very long table and little turn: worth a first shot far out, from height */
  const opener = height !== 'low' && active && (best.m.g ?? 99) <= 25 && best.outer >= 90
  const { low, mid } = best.f
  const steps: string[] = []

  // 1. Height and approach
  const podNote = radar?.pod ? 'Fit the radar pod, without it the radar missiles have no guidance. ' : ''
  if (height === 'high') {
    steps.push(low && mid
      ? `Climb first, off to one side of the direct line between the airfields. Height makes the missile fly further: the ${n} works inside about ${km(mid[1]!)} at 5,000 m, but only ${km(low[1]!)} at 1,000 m.`
      : `Climb first, off to one side of the direct line between the airfields. High up the air is thin, so any missile flies further.`)
  } else if (close) {
    steps.push(`Come in below the enemy, with your nose slightly up. ${best.f.doppler === false ? `The ${n} needs sky behind the target, or the ground hides it.` : 'Your radar needs sky behind the target, or the ground hides it.'}`)
  } else if (lookUp) {
    steps.push(look === 'mti' && best.f.doppler
      ? `Fly below the enemy. Your radar can pick a moving jet out from the ground, but it sees it from further away with sky behind it.`
      : best.f.doppler === false && (look === 'all' || look === 'head-on')
        ? `Fly below the enemy. Your radar can look down, but the ${n} can’t. The target needs sky behind it.`
        : `Fly below the enemy and look up. Your radar is an old type. The ground sends an echo too, and it hides any jet below you.`)
  } else if (height === 'low') {
    steps.push(strike
      ? `${podNote}Stay low and near your team. This is an attacker, so the ${n} is there to punish jets that come for you or fly straight at your side.`
      : versus === 'behind'
        ? `Stay low, near the ground. Most jets at your rating have the better shot high up. Below about 60 m, radar missiles lose their target.`
        : `Stay low and let the jets high up fight each other first. Many at your rating carry active missiles, which let them fire and turn away. Below about 60 m, radar missiles lose their target.`)
  } else {
    steps.push(look === 'head-on'
      ? `Pick a side of the map and fly at the enemy at medium height. With ground behind a jet, your radar only sees it while it flies towards you. So meet them nose to nose.`
      : `Take medium height, with room to dive. High up the ${n} reaches further${mid && low ? `, about ${km(mid[1]!)} at 5,000 m against ${km(low[1]!)} at 1,000 m` : ''}. But you must keep the lock up there, with nowhere to hide.${activeAbove ? ' If most enemies are rated higher (an uptier), stay low instead. Many of them carry active missiles.' : ''}`)
  }

  // 2. Find and lock
  const irst = facts?.irst ? ' Your infrared search (IRST) finds hot jets without warning them.' : ''
  if (active && tws) {
    steps.push(`Search with track while scan (TWS), the mode that follows several jets at once. You can fire the ${n} from it, and the target gets no lock warning.${look === 'head-on' ? ' This radar works best against jets that fly towards you.' : ''}${irst}`)
  } else if (active) {
    steps.push(`Lock one jet, which makes your radar watch only that one. Check that it flies towards you. The lock warns the other pilot, so fire soon after.${irst}`)
  } else if (!close) {
    steps.push(tws
      ? `Use track while scan (TWS), the mode that follows several jets at once, to see the group. Then lock one jet, because the ${n} only follows a full lock.${irst}`
      : `Search, pick one jet that comes towards you and lock it. A lock means your radar watches only that jet.${lookUp ? '' : ' This radar loses jets that fly across your nose.'}${irst}`)
  }

  // 3. Fire
  const outerFar = mid && mid[0]! > mid[1]! * 1.6
  const shot = mid && low
    ? height === 'low'
      ? `Fire at a jet that flies towards you, inside about ${km(low[1]!)} near the ground, or inside ${km(mid[1]!)} at 5,000 m.`
      : `Fire at a jet that flies towards you, inside about ${km(mid[1]!)} at 5,000 m.`
    : close
      ? `Fire at a jet that comes towards you, hasn’t seen you and flies straight. Be well inside the ${best.m.rangeKm} km the game lists.`
      : `Fire at a jet that flies towards you, well inside the ${best.m.rangeKm} km the game lists. That number is for a target that never turns.`
  const save = best.load && best.load <= 2 ? ` You have only ${count(best.load)}, so wait for a sure shot.`
    : outerFar && height !== 'low' ? ` It can reach ${km(mid![0]!)}, but only if the target never turns.` : ''
  steps.push(opener
    ? `The first ${n} can go early, at a jet that climbs straight at you: ${mid ? `it can reach ${km(mid[0]!)} at 5,000 m if the target never turns` : `the game lists ${best.m.rangeKm} km`}. It turns weakly (${best.m.g} g), so a jet that reacts gets away. Keep the rest for ${mid ? `inside about ${km(mid[1]!)}` : 'close, busy targets'}.`
    : shot + save)

  // 4. After launch
  if (active) {
    const soon = !opener && mid && mid[1]! <= (best.m.activeKm ?? 0) + 6
    steps.push(`Turn to the side until the target is near the edge of your radar screen (cranking). Your radar still helps the missile, and you no longer fly straight at the enemy. ${soon
      ? `After a few seconds the ${n} uses its own radar, about ${best.m.activeKm} km from the target.`
      : `Stay there until the ${n} is about ${best.m.activeKm} km from the target.`} Then turn away and drop towards the ground.`)
  } else if (close) {
    steps.push(`Keep the lock and your nose near the target until the missile hits or misses. At this distance that takes seconds.`)
  } else {
    const drop = best.m.datalink ? ` If you lose the lock, take it again. The ${n} flies on to where the target should be, and your radar can correct it.`
      : best.f.inertial ? ` If you lose the lock, take it again at once. The ${n} flies on to where the target should be for a short while.`
      : ` If you lose it, the missile is gone.`
    steps.push(`Hold the lock until impact. Turn to the side until the target is near the edge of your radar screen (cranking), so you no longer fly straight at the enemy.${drop}`)
  }

  // 5. What next
  if (close) {
    steps.push(heatClose ? `Whatever happens, you’re now in a close fight. Go on with the ${shortName(heatClose.name)}${gun ? ' and guns' : ''}.` : gun ? 'Whatever happens, you’re now in a close fight. Go on with guns.' : 'Then turn away and leave. You have nothing for a close fight.')
  } else if (!active && (facesActive || activeAbove)) {
    steps.push(rwr
      ? `If your warning display (RWR) shows a missile coming, forget your own shot. Turn until the danger is exactly at your side, drop chaff (metal strips that confuse radar) if you carry it, and get below 60 m.`
      : `Your jet has no warning display (RWR). If an enemy has pointed at you for more than a few seconds, act as if it has fired. Turn until it’s exactly at your side and get below 60 m.`)
  } else if (heat && heat.m.guidance === 'ir-all') {
    steps.push(`If the target turns away, follow up with the ${heat.short}. It follows the hot engine and gives no radar warning.`)
  } else if (second && active) {
    steps.push(`Once your ${n} missiles are gone, the ${second.short} needs your lock until it hits. Use it on jets that are busy or alone.`)
  } else if (active) {
    steps.push(best.load && best.load >= 8
      ? `Look back once you’re clear. With up to ${count(best.load)} on board you can afford a second shot at a jet that has just used up its speed dodging.`
      : `Come back only when you’re clear and have speed again. A second shot at a jet that just dodged one is your best chance.`)
  } else if (!rwr) {
    steps.push('Your jet has no warning display (RWR), so look around before every lock. Nothing will tell you that someone is aiming at you.')
  } else {
    steps.push(`After the hit or miss, dive and turn away before you look for the next one. A straight line after a shot is how the other jet gets its turn.`)
  }

  // ---- what to avoid
  const avoid: string[] = []
  if (close) avoid.push(`Don’t fight at long range. The ${n} is a short-range missile that happens to use radar.`)
  if (!active && !close) avoid.push(facesActive ? 'Don’t fire nose to nose at jets with active missiles. They can turn away and you can’t.' : 'Don’t keep a lock while a second enemy comes at you.')
  if (lookUp && best.f.doppler === false) avoid.push(`Don’t fire the ${n} downwards. The echo from the ground pulls it off the target.`)
  else if (lookUp) avoid.push('Don’t fire a radar missile down at a low target. Get level with it or below it first.')
  if (active) avoid.push('Don’t fire from high up at a jet hugging the ground. Below about 60 m the missile loses it.')
  if (active && look === 'head-on') avoid.push('Don’t expect to track a jet that turns away. With ground behind it, this radar loses it.')
  if (height === 'high') avoid.push('Don’t stay high when a missile comes. Start to dive and turn early, because the way down takes time.')
  if (!lookUp && !active && look === 'head-on') avoid.push('Don’t chase from behind with radar missiles. With ground behind it, your radar only sees a jet that flies towards you.')
  if ((best.m.g ?? 99) <= 22 && !close) avoid.push(`Don’t fire the ${n} at a jet that’s already turning. It turns weakly (${best.m.g} g).`)
  if (rows[1]!.verdict === 'behind' && height !== 'low' && !close) avoid.push('If most enemies are rated higher (an uptier), don’t climb out of habit. Go low and take jets that are busy or have lost sight of you.')
  if (best.load && best.load <= 2 && !close) avoid.push(`Don’t fire both ${n} missiles at one jet unless it’s the only threat.`)

  return {
    ranked: all.map((c, i) => ({ name: c.m.name, why: reasonFor(c, best, i) })),
    standing: rows,
    height,
    headline: headline(aircraft, best, { close, active, height, versus, lookUp, opener, strike, longer: fields.same.shorter > fields.same.armed / 2 }),
    steps: steps.slice(0, 5),
    avoid: avoid.slice(0, 4),
  }
}

function headline(a: Aircraft, best: Carried, s: { close: boolean; active: boolean; height: string; versus: string; lookUp: boolean; opener: boolean; strike: boolean; longer: boolean }): string {
  const n = best.short
  const shots = best.load && best.load > 2 ? `up to ${count(best.load)} ` : best.load === 2 ? 'two ' : best.load === 1 ? 'one ' : ''
  if (s.close) return `The ${n} is only good for one early shot, so win the fight up close`
  if (s.active) {
    if (s.strike) return `An attacker with ${shots}${n}: stay low and punish whoever comes for you`
    if (s.versus === 'behind') return `You have ${shots}${n}, but most jets here have a better shot: come in low and pick your shots`
    if (s.opener) return `Climb, send one ${n} early, then keep the rest for jets that don’t see you`
    return `Climb, fire the ${n} inside ${Math.round(best.f.mid?.[1] ?? best.inner)} km, turn away and come back`
  }
  if (s.strike) return `An attacker with ${shots}${n}: hold the lock on one jet at a time and stay low`
  if (s.lookUp) return `Stay below them, look up and hold the lock for the ${n}`
  if (s.height === 'low') return `The ${n} needs your lock to the end, so stay low and catch jets that are busy`
  if (s.versus === 'ahead' && s.longer) return `The ${n} outranges most of what you meet, as long as you hold the lock`
  return `One jet at a time: lock it, fire the ${n} and stay on it until it hits`
}
