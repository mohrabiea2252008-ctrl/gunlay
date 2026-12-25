import type { Aircraft, Ship, TankStats } from '../types2'

export interface Play { line: string; play: string[]; brawl: string[] }

/** General advice per role. The numbers beside it on the page are the vehicle's own. */
export const TANK_ROLES: Record<TankStats['role'], Play> = {
  brawler: {
    line: 'Built to push a point and win close fights',
    play: ['Go to the capture point the shortest way that keeps one flank against a wall or a hill.', 'Stop at the last cover before the point, switch the engine off and listen before you roll in.', 'Shoot, then reverse out of sight while you reload. Come back round a different edge.', 'Leave early if two enemies can see you. A brawler wins one fight at a time.'],
    brawl: ['Turn the hull about 30 degrees away from the enemy so shots meet the front at a slope. Don’t show the full side.', 'Rock the hull left and right while you reload, so a weak spot never stays still.', 'Shoot the gunner side of the turret first. An enemy who can’t shoot back can wait.', 'If your gun is empty and theirs isn’t, keep moving forward past their gun or back behind cover. Don’t stop moving.'],
  },
  sniper: {
    line: 'Good at long range, weak up close',
    play: ['Pick a place with a long view and a way out behind you, before the enemy reaches the middle.', 'Show only the turret over the ridge. If your gun doesn’t lower far, use a gentle slope.', 'Measure the range before the first shot, then set it in the aiming screen.', 'Move after two or three shots from one place. Enemies mark you after the first kill.'],
    brawl: ['You’re bad at close fights, so keep them short. Back up in a straight line and keep the front to the enemy.', 'Aim for the breech or the gunner. You need their gun out of action before the second shot.', 'Use smoke to leave, not to stay.'],
  },
  flanker: {
    line: 'Fast enough to get where nobody is looking',
    play: ['Use your speed in the first minute, before the enemy is set up. Reach a side road, not the front.', 'Stop before every open stretch and look with the binoculars.', 'Shoot sides and rears only. A frontal shot gives your place away and often does nothing.', 'After a kill, go somewhere else. Your armour won’t save you when they shoot back.'],
    brawl: ['Don’t trade shots. Drive past the gun and circle against the way the turret turns.', 'Shoot tracks first if you can’t get through, then go round to the side.', 'If they’re already looking at you, leave.'],
  },
  support: {
    line: 'Better at backing up a push than leading one',
    play: ['Stay one street or one ridge behind the heavier tanks.', 'Shoot what they’re fighting. An enemy who looks at them shows you the side.', 'Hold a crossing the enemy has to use, and let them come to you.', 'Capture points when the team has moved on past them.'],
    brawl: ['Wait for the enemy shot, then come round the corner while they reload.', 'Angle the hull a little and keep the distance. You don’t need to win the fight alone.', 'Reverse as soon as a second enemy appears.'],
  },
  'anti-air': {
    line: 'Keeps the sky clear for the whole team',
    play: ['Stand near the team, in the open sky but out of sight of the enemy ground.', 'Turn the radar towards where aircraft come in, if you have one, and look between passes.', 'Shoot at aircraft that fly at you or away from you. Ones that cross need a long lead.', 'Move after each attack. Pilots remember where the tracers came from.'],
    brawl: ['Against tanks, only shoot the side or rear of light vehicles, and only if you have an armour-piercing belt.', 'If a heavier tank finds you, drive away behind cover. Smoke first, if you have it.'],
  },
  missile: {
    line: 'Fires from cover at long range',
    play: ['Choose a place with a clear view for the whole flight of the missile. Trees and wires stop it.', 'Show as little of the vehicle as you can. Many launchers can fire with the hull hidden.', 'Keep the sight on the target until the missile lands, then leave.', 'Fire at enemies that stand still or drive straight. A missile is slow to turn close to you.'],
    brawl: ['Missiles need distance to arm or to turn in, so stay out of close fights.', 'Keep a wall between you and the enemy and back away until you have room to fire.'],
  },
}

export const AIR_STYLES: Record<Aircraft['style'], { line: string; use: string[]; dogfight: string[] }> = {
  turn: {
    line: 'Turns inside most of what it meets',
    use: ['Climb a little to the side of the fight and come in when others are busy.', 'Let faster aircraft attack, then turn as they pass.', 'Stay with your team. You can’t outrun a faster enemy.'],
    dogfight: ['Turn hard as they get into gun range, not before.', 'Keep the turn slightly downhill, so you keep your speed.', 'Don’t follow them up. They want you to get slow.', 'Shoot when they start to climb away, because they fly straight for a moment.'],
  },
  energy: {
    line: 'Wins by keeping its speed',
    use: ['Climb at the best climb speed until you’re above the fight.', 'Attack, go back up, and look again. You need the height for the next attack.', 'Leave a flat turning fight after half a turn.'],
    dogfight: ['Go up when they turn. Come back down on them when they’re slow.', 'Use short, gentle turns. Every hard pull costs speed you need later.', 'If they follow you up, keep climbing in a wide spiral until they fall away.'],
  },
  'boom-and-zoom': {
    line: 'Fast down, one pass, straight back up',
    use: ['Start above the fight and pick someone who is busy.', 'One pass, one burst, then climb away with the speed you have.', 'If the pass goes wrong, don’t turn. Fly on and set up again.'],
    dogfight: ['Don’t join a turning fight. Run in a straight line, slightly downhill.', 'Turn back only when you’re out of gun range.', 'Keep an eye on the speed limit of the airframe in a long dive.'],
  },
  missile: {
    line: 'Fights with missiles long before guns matter',
    use: ['Know the range of your best missile before you take off, and fire inside it, not at the edge of it.', 'Fire, then turn sideways so their missile has further to go.', 'Watch the warning receiver and fly low behind hills if you’re locked first.'],
    dogfight: ['Keep your speed high. A slow jet can’t dodge a missile.', 'Drop flares before a heat-seeking missile is fired, and ease off the throttle for a moment.', 'Use a close-range missile when they’re straight ahead, and guns only when they’re out of flares.'],
  },
  strike: {
    line: 'Made for ground targets, only dogfights if it has to',
    use: ['Fly low along the edge of the map and use hills to stay off radar.', 'Drop everything heavy in the first pass. You turn better without it.', 'Go home to rearm rather than circling over anti-air guns.'],
    dogfight: ['Turn towards the attacker and make them pass you.', 'Fly low and straight for your own anti-air guns or airfield.', 'Use any air-to-air missile as they fly past, when they can’t see it coming.'],
  },
  bomb: {
    line: 'Carries a lot of bombs and needs height',
    use: ['Climb away from the middle of the map before you turn to the target.', 'Bomb bases or ground targets, then turn for home at once.', 'Stay close to other bombers, so the gunners cover each other.'],
    dogfight: ['Keep level and let the gunners shoot. Hard turns spoil their aim.', 'Point the best-armed side at the attacker.', 'Dive gently for home once the load is gone.'],
  },
  hover: {
    line: 'Hides behind hills, pops up to fire and hides again',
    use: ['Stay behind a hill or a line of trees and rise only to look and fire.', 'Fire from as far as the missile allows. Anti-air reaches further than it seems.', 'Move sideways between shots. A still helicopter is an easy target.'],
    dogfight: ['Against jets, turn to face them and keep moving sideways.', 'Drop flares early and go down behind cover.', 'Use air-to-air missiles, if you carry them, as the jet flies away.'],
  },
}

export const SHIP_CLASSES: Record<Ship['cls'], { name: string; line: string; play: string[] }> = {
  boat: { name: 'Boat', line: 'Fast, small and fragile', play: ['Race to the capture point and stay behind islands.', 'Keep moving and change direction often. Shells need seconds to reach you.', 'Use torpedoes at bigger ships from close range, then turn away.'] },
  frigate: { name: 'Frigate', line: 'Heavier than a boat, quicker than a destroyer', play: ['Clear the boats off a point, then hold it from behind an island.', 'Keep the bow or stern to the enemy, so you’re a narrow target.', 'Stay away from open water once destroyers arrive.'] },
  destroyer: { name: 'Destroyer', line: 'Quick guns and torpedoes', play: ['Fire at the waterline of other destroyers and at the upper decks of bigger ships.', 'Turn a little every few seconds, so salvos fall beside you.', 'Launch torpedoes where the enemy will be, not where they are, and then turn away.'] },
  cruiser: { name: 'Cruiser', line: 'Strong guns, armour in the right places', play: ['Use armour-piercing rounds on other cruisers at the waterline, under the turrets.', 'Show an angle and not the full side, and keep all main turrets able to fire.', 'Fight destroyers first. They reach you with torpedoes if you let them.'] },
  battleship: { name: 'Battleship', line: 'Slow to turn, with guns nobody wants to face', play: ['Pick your side of the map early. You’re too slow to change your mind later.', 'Range in with one turret, then fire the rest.', 'Aim at the waterline under the main turrets, where the ammunition sits.', 'Turn away from torpedoes as soon as you see them. You need a long time to do it.'] },
  submarine: { name: 'Submarine', line: 'Unseen until it fires', play: ['Stay deep on the way in and come up only to look.', 'Fire torpedoes from the side of the target, then change depth and direction.'] },
  other: { name: 'Ship', line: 'An unusual vessel', play: ['Keep an island between you and most of the enemy team.', 'Use the guns that reach furthest first.'] },
}
