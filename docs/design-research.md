# Design research: motion and product framing

24 December 2026, headless Chrome, 1440 x 900, one or two visits per site. We borrow mechanisms only, never a look, layout, picture or
text. "Measured" means positions read on every frame, good to about 20 ms. "Declared" means the duration the page's own animation reported.

## Ten changes that would help most, in order

Each should fit in 30 minutes. They build on the change into ones and noughts (800 ms, `codeMorph.ts`) and the muzzle smoke. Timings are
recommendations and have not been tried. `ARRIVE` is `cubic-bezier(.16,1,.3,1)`. With reduced motion, each one simply shows its end state.

1. **One clock for the vehicle change.** `App.tsx`, `choose`, and the same for aircraft and ships. Text and paint start at once today, while the
   picture waits to be decoded, so on a slow line they drift apart. Export `picture()` from `Stage.tsx` and wait for it before changing the
   vehicle, 200 ms at most. Then paint (620), picture (800) and text start in the same frame. Mark the pressed button within 100 ms.
2. **Calm under fast clicks.** `Stage.tsx`. A new vehicle chosen mid-change snaps to the whole picture before breaking up again. If the last change
   began under 160 ms ago, fade the picture (120 ms) and run the characters only for the last choice, once 160 ms pass without a click.
3. **Direction means something.** `Paint` in `Stage.tsx`, `WAVE` delay in `codeMorph.ts`. Paint always comes from the left. Pass the step: Next sweeps
   paint and characters from the right, Previous from the left. A pick from the garage keeps left. Same 620 and 190 ms.
4. **Text settles in reading order.** `Roll` in `Stage.tsx`, new `delay` prop. Name 0, type line 60, figures 200 plus 40 for each one. The eye goes
   name, vehicle, numbers. Everything still ends inside the 800 ms of the picture.
5. **Sentences rise line by line.** `hero-line` in `Showroom.tsx`, verdict in `Aim.tsx`. They swap hard today. Clip each line, move it up by its own
   height in 420 ms `ARRIVE`, 50 ms between lines. Keep characters for names and figures, so the code effect stays special.
6. **One marker that travels.** Sections in `App.tsx`, guns in `Aim.tsx`, nations in `Garage.tsx`. Each choice switches its own background on and off.
   Use one shared element per group and slide it with `translateX` and `scaleX`, 240 ms `ARRIVE`. Text colour changes in 120 ms.
7. **The vehicle stays with you.** `Showroom.tsx`. When the hero has left the screen, a 56 px bar slides down in 240 ms: small picture, name,
   Previous, Next and "Aim with it". It leaves in 160 ms. Use an `IntersectionObserver` on the hero.
8. **Chapters arrive once.** `Chapter` in `Showroom.tsx`. At 15 % visible: opacity 0 to 1 and 16 px up, 360 ms `ARRIVE`, rows 30 ms apart, first six
   only. Never repeat on scrolling back, and never hide text if the script fails.
9. **Pictures never pop in.** `.bay img`, `.lineup img`, `.ammo img`. Fade each in over 160 ms after `decode()`, on the nation's paint colour. A
   picture already in the cache shows at once.
10. **Photographs settle.** `PhotoStage.tsx`. While the strip of characters writes the new photograph, bring it from scale 1.04 to 1 in 1,100 ms `ARRIVE`,
    so it comes to rest just after the strip leaves. Move only the photograph. Text and buttons stand still.

## Defence and aircraft makers

- **Lockheed Martin** (home and F-35 pages). *Moves:* the story slider changes in 600 ms ease-in-out, small section headings type themselves in 50 steps
  over 2,000 ms, the menu slides in 350 ms (all declared). *Still:* top bar and page text. *Framing:* the F-35 page opens on one wide photograph, nose to
  the camera, name lower left, figures far below on dark. *Borrow:* only a short label types; long text never does. It loaded once. Two later
  visits to measure the slider and the five domain pictures failed, so hover movement was not seen.
- **Anduril** (home and Fury pages). *Moves:* on a tab change the old and new sentence roll upwards through a mask, one line each 50 ms. The big number moves
  133 px and was at rest by 462 ms; the last line by about 580 ms (measured; 450 and 500 declared). The marker under the tabs takes 1,000 ms. Scrolled
  sections fade and rise over 1,000 to 1,500 ms. *Still:* the panel, its frame and the text columns. *Framing:* one dark product on black under very large
  words; photographs in a tight grid. *Borrow:* change content inside a frame that stays still, line by line.
- **Boeing** (Defense page). *Moves:* top bar 250 ms linear, a 500 ms linear container move (declared). *Still:* a bar of section links stays at the top.
  *Framing:* photographs beside short text. No product is singled out. *Borrow:* the section bar that remains.
- **Saab** (Gripen E). *Moves:* the top bar leaves upwards, 200 px in about 500 ms ease-in-out (measured); picture strips fade in over 700 ms ease-in
  (declared). *Still:* body text. *Framing:* centred name over a full-width opening, whose video did not draw here. Two versions compared in plain rows,
  shortened until asked for more. *Borrow:* show the first few figures, fold the rest.
- **Dassault.** The Rafale page asked for proof of a human visitor. I stopped there, so there are no observations.

## Car makers

- **BMW USA builder.** *Moves:* the page scrolls about 3,600 px in about 650 ms to the chosen series; a marker slides under its name in 250 ms ease-in-out.
  No car rolls in. *Still:* the series bar. *Framing:* cut-out car facing left, large pale model name behind it, facts on the right.
  *Borrow:* the travelling marker. *Avoid:* pictures requested mid-move; the next row was still empty at 600 ms.
- **Mercedes-Benz** (brand site and US home). *Moves:* top bar 300 ms `cubic-bezier(0,.59,.63,1)`, pictures fade in over 300 ms, a 6,000 ms line shows when the
  next slide comes (declared). On the brand site no movement was recorded. *Still:* the star in the centre. *Framing:* cars in real places, with wide empty
  margins. *Borrow:* a timer line wherever something advances by itself.
- **Porsche** (model overview). *Moves:* a card scrolls to its series, about 290 px in 320 ms (measured). *Still:* the cards. *Framing:* the same side view
  at the same scale for every car. *Borrow:* one angle and one scale, so shapes can be compared.
- **Ferrari** (line-up). *Moves:* car pictures fade in over 300 ms; four labels of the scroll guide follow about 100 ms apart. *Still:* the scroll guide.
  *Framing:* one cut-out car per band, bands alternate light and dark, three actions beside it. *Borrow:* one vehicle per band.
- **Lamborghini** (range). *Moves:* 900 px in 300 ms `ease`; the old text fades in the same 300 ms (measured). *Still:* arrows and tabs. *Framing:* car in the
  centre, neighbours at 40 %. *Borrow:* text fades while the vehicle moves. *Avoid:* three fast clicks moved one place only.
- **Rivian** (home). *Moves:* a spring, 94 % at 456 ms, 99 % at 685 ms, rest by 1,270 ms (measured). Three fast clicks gave one unbroken move. *Still:* the slide
  control. *Framing:* full-width scene, words left, vehicle right. *Borrow:* a new click changes the destination, never restarts.
- **Polestar** (Polestar 4). *Moves:* only the paint: new picture in over 125 ms, then old out over 125 ms. *Still:* the car. *Framing:* one large side view with
  the colours beside it. *Borrow:* cover first, uncover second.
- **MINI** (line-up). *Moves:* nothing; figures vanished at 21 ms and the picture was requested at 23 ms. *Still:* the list of names. *Framing:* names left, one
  large car. *Borrow:* names stay beside the vehicle. *Avoid:* the hard swap.
- **Tesla.** Refused the automated visit twice, so no observations. The getdesign copy was not opened again.

## Product, game and studio sites

- **Apple Watch shop.** *Moves:* 872 px in 400 ms `ease`, arrow colour in 100 ms. *Still:* price and options. *Framing:* product on pale grey, no scene.
  *Borrow:* the control answers first, and the next picture is fetched on landing.
- **Marvel Rivals** (heroes). *Moves:* a new page loads; name at about 0.7 s, figure at about 1.6 s. *Still:* menu. *Framing:* full figure right, name left, both in
  the character's colours. *Borrow:* colour belongs to the character. *Avoid:* a name without its figure.
- **Helldivers 2** (PlayStation page). *Moves:* pictures fade in over 750 ms, blocks over 1,000 ms (declared). *Still:* a bar with the game's name and the main button.
  *Framing:* wide art, facts on the left. *Borrow:* name and main action stay in reach.
- **ARC Raiders.** Opened and scrolled, but no movement was recorded. *Framing:* one face fills the opening, title in the centre.
- **Igloo, Active Theory, Lusion** (studios). Not usable here: Igloo stayed on its loading text, Active Theory stayed black, Lusion did not answer.

## What the measurements agree on

- A control answers in 100 to 250 ms. One product replaces another in 300 to 500 ms. Only scenery takes 700 ms or more.
- Our 800 ms change is longer than every measured product swap that settles on a fixed time. It earns that only if the name can be read early and clicks are never lost.
- The frame stands still while its content moves. No site moved everything at once.
- **Slow pictures:** fetch on pointer down, on focus and after 80 ms of hover. If a picture is not ready after 1,200 ms, fade it in over 200 ms with no characters.
  If it fails, say "No picture for this vehicle". Never leave the old vehicle under the new name.

## Version 1 faults, to check against

Vehicle missing; same near-black for every nation; three-column dashboard; one orange for every job; nearly all text 13 or 14 px; eight equal rows
of numbers; 8 px corners on 49 elements; picker as a text table of 1,239 rows; stock drop-downs; one generic target in the sight.
In the local build tonight, vehicle, paint, layout and picker are already fixed. On the aiming page at 1440 x 900 the shell pictures were missing
from the rack (`shells` in `public/data/art.json` is empty and there is no `public/art/shells`), and the row of figures under the chosen
shell was cut off. Check both before publishing.
