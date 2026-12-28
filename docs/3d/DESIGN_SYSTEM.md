# Design system: a clay companion that walks home with you

In force since 28 December 2026. Earlier looks (the harbour, the glass and lantern design) are in git only;
the tag `before-clay-redesign` holds the last one.

## The idea

One clay animal, made by hand, stands beside the person. The page around it is warm, quiet and roomy.
It is a companion, not an alarm system: it can be funny on every page, and it stays away where it matters.

## Rules

1. "I need help" and "Call 112" are ordinary HTML on solid red. They work before any picture, script or 3D, and
   nothing covers them: the pet's bubble works out its place around them (`placeBeside` in `web/src/ui/tours.js`).
2. No pet, no 3D and no entrance motion on the journey, check-in and Help pages.
3. The pet shows what the assistant really does. It never looks as if it listens when it does not, never says that
   a person or place is safe, and never jokes about danger. It stops playing when somebody asks for help.
4. Everything stands still for "reduce motion" and for "Pause moving pictures".
5. Every text is in English and Kannada. The Kannada is **not yet reviewed** by a speaker.
6. Red is only for help, 112 and delete.

## Look

- **Light:** cream page, evergreen actions, lamp gold, clay orange. **Dark:** warm black with one lamp-gold arc.
  All colours are tokens in `web/src/ui/design.css`.
- **Type:** Inter, ExtraBold and Black for headlines and the giant word; Lohit Kannada with more line height.
- **Shape:** 28 px large panels, 20 px cards, full pills for buttons, 44 px targets.
- **Glass** only on the bars and on cards over a clay scene.

## The five pets

| Part | File | What it does |
| --- | --- | --- |
| Figures | `web/src/three/companion.js`, `clay.js` | One set of parts builds dog, cat, rabbit, parrot and owl |
| Acting | `web/src/three/acts.js` | 27 short acts: laugh, giggle, cry, sneeze, yawn, dance, faint, a butterfly on the nose … |
| Behaviour | `web/src/ui/pet-life.js` | What it answers: nose, belly, ears, a quick hand, too much poking, being left alone, coming back |
| Words | `web/src/ui/pet-lines.js` | Five jokes for each pet, and short answers |
| Tour | `web/src/ui/tours.js`, `guide.js` | Nine tours by need; the pet hops to each part and points |
| Moving pictures | `web/src/ui/flipbook.js` | The same acts as small clay films where no 3D runs |

Live 3D runs on the front page, the Overview and AI Companion, one canvas at a time. All other pages use pictures
that `web/scripts/render-companions.mjs` renders from the same figures. Run it again after changing a figure:

```powershell
node web/scripts/render-companions.mjs
```

The tour is offered once in a visit and can be asked for at any time ("Show me around"). Without a contact who
accepted, "Add someone I trust" comes first. "No more jokes" is kept on the device; asking for a joke undoes it.

## Motion

- One curve for coming and going (`--ease-out`), one with a soft landing (`--ease-land`), 120 to 760 ms.
- Between pages the bars stay, the mark in the menu glides, and the content slides (view transitions; browsers
  without them simply change the page).
- Parts below the first screen rise once they are reached. What is on the screen never blinks.
- Light and dark open as a circle from the switch.
- The three clay things on the front page do what they stand for: rings of sound, steps, a dot on the route.

## The twelve techniques

| Technique | State |
| --- | --- |
| Noise | Done: clay, grass, walls, road, dust and leaves |
| Normal maps | Done: fingerprints; tracks, repairs and paving on the street |
| Roughness | Done: matt clay, shiny eyes, star, lamps |
| Contact shade | Done, tinted |
| Sky light | Done: one painted dusk sky for both scenes |
| Soft shadows | Done for the pets: a real soft shadow on the body, and a long one on the floor made from the figure itself. The street keeps painted shadows |
| Reflection | Simplified: painted sky and a lamp glint in eyes and windows |
| Light through | Done with a colour trick in ears, leaves and awning |
| Particles | Done, at most 80 points |
| Light in the air | Done: lamp cones, a glow behind the pet, the dusk arc |
| Motion | Done: springs on ears and tail, stretch and settle, a fading trail in the street |
| Colour grade | Done through lights and materials, no full-screen effect |
