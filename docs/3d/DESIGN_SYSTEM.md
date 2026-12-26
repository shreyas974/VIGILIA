# Design system: the harbour

## The idea

VIGILIA is a light on the way home. The world is one small harbour on the coast of Karnataka: a lighthouse,
a keeper's house with a red tiled roof, a wooden jetty with five lamps, and boats at their moorings. A
keeper with a lantern stays awake until everyone is in. Every page is a different place in this one
harbour, so moving through the site feels like walking through it.

- **Character:** warm, watchful, unhurried.
- **One bright element per screen:** the lit lamp. Everything around it stays quiet.
- **Signature:** the lantern. Its light shows a state (awake, listening, asking), never decoration.

## Rules

1. Safety first. Call 112 and "I need help" are ordinary HTML, opaque, readable at once, and work with 3D
   off, blocked or broken.
2. Words never live only in 3D. Every number and state in a scene is also text on the page.
3. Red belongs to 112 and to asking for help. Buoys and roofs use laterite, not that red.
4. Real data and scenery are labelled apart. Nothing in a scene is a forecast.
5. During a walk there is no scene: the phone's battery and the person's attention are for the walk.
6. Anything that moves by itself can be stopped with one button, and stops under reduced motion.
7. Nothing flashes more than twice a second.

## Colour

Interface tokens stay in `web/src/ui/design.css` (parchment, ink, evergreen, lamp gold, emergency red).
The models use this palette (`PALETTE` in `scripts/blender/common.py`):

| Material | Colour | Used for |
|---|---|---|
| Limewash | `#f4ecdc` | tower, house |
| Evergreen | `#2f5d4a` | bands, doors, the keeper's scarf |
| Mangalore tile | `#b9553a` | roofs |
| Laterite | `#a9583c` | rock |
| Teak | `#8f6543` | jetty, boats |
| Brass | `#b98a44` | lamps, bell, instruments |
| Lamp | `#ffd58a` | the only glow |

### Sky

The sky follows the real sun over Bengaluru, calculated on the device from the clock.

| Sun | Look | Text on the scene |
|---|---|---|
| above 8° | clear warm day | dark |
| −4° to 8° | gold and peach, long light | dark in the morning and evening light, over a soft veil |
| below −4° | deep blue, moon, stars, lamps lit | light |

## Shape

Soft, slightly uneven, hand-made: edges are bevelled, planks differ, nothing is perfectly straight. Forms
stay readable at 48 px. No glass orbs, no neon, no robots.

## The keeper (companion)

An otter in an evergreen scarf with a gold star, carrying a brass lantern. Smooth-coated otters live on
Karnataka's rivers and coast. The five pets people could already choose (dog, cat, rabbit, parrot, owl)
join the same watch: same skeleton, same scarf, same lantern, own body. The collar colour people picked
colours the scarf.

- Head as large as the body, eyes wide apart, a small mouth. Friendly at 72 px and at full height.
- Eyes, lids, brows and mouth move separately. The mouth follows the words.
- States: idle, greeting, listening, thinking, speaking, explaining, pointing, guiding, reassuring,
  warning, error, sleeping. A state only shows what is true: "listening" means the microphone is on.

## Motion

- Interface: the existing curve `cubic-bezier(0.23, 1, 0.32, 1)`, 120 and 200 ms.
- Camera: critically damped springs, no overshoot, never faster than the reader.
- Sea, palms, boats: driven by the same wind value, so they agree with each other.
- The companion blends between states in 250 to 400 ms.

## Graphics levels

| Level | Pixels | Sea grid | Shadows | Extra |
|---|---|---|---|---|
| Off | still picture | – | – | – |
| Low | 1× | 64² | baked only | 30 fps |
| Medium | up to 1.5× | 112² | baked | clouds, lamp reflections |
| High | up to 2× | 176² | sun shadows | rain streaks, grass sway |
| Ultra | up to 2.5× | 256² | large shadow map | glow pass |
| Automatic | starts from the device, then follows the measured frame time | | | |

Automatic falls back to the still picture when the browser only has software graphics.

## Layout

The type, spacing and controls of `design.css` stay: 4 px grid, radii 6, 10, 14 and 18, controls of at
least 44 px, Inter with Lohit Kannada. Text over a scene sits on calm sky or on a panel, never on detail,
and keeps at least 4.5:1.
