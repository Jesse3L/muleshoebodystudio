# Muleshoe Body Studio: design direction

Tokens and rules live in `/DESIGN.md`. This file is the idea, the page compositions and the signature moments. Previous direction: `docs/refresh/design-before.md`.

## Subject world

- The High Plains horizon: flat to the edge, a big sky, the sun coming up red over cotton rows and center-pivot circles.
- The tape measure: the studio's proof is inches on a tape at the same points on waist, hips and thighs, written on a card at each visit.
- The machine: one white invisa-RED ELITE with glowing red panels, standing in one private room.
- Time you can count: a 25-minute visit, 12 or 24 sessions, Monday to Thursday 8 to 5.
- Two wavelengths: 680 nm red, 980 nm near-infrared.

## The idea

**Measured at the horizon.** The flat High Plains horizon is the page's one ruler: in the hero it is the line the machine stands on and the sun rises behind, and lower on the page that same line becomes a tape with real marks on it, the minutes of a visit and the sessions of a plan, so the studio's numbers are shown as distances, not bullet points.

Boldly in two places (the hero horizon, the plan tape). Everything else is quiet: white and blush grounds, plum ink, one red for action.

## Directions considered (Hallmark deal: Refract, Almanac, Riso)

1. **Refract material: light through skin.** Sunlit plaster ground, light falling through layered tissue, pool-blue ink. Rejected: reads as any med spa, drops the place and the brand red.
2. **Almanac material: the measuring card.** A county almanac or ledger: square corners, ruled sheets, figures in tables, the client's measuring card as the main object. Borrowed: tabular figures and the card for the trial numbers.
3. **High Plains horizon as a ruler (picked).** Keeps the Phase 1 brand (plum dusk, therapy red, Anybody wide), roots it in Muleshoe, and gives the numbers a shape.

Reflex check: plum night with one red is close to "near-black plus one neon". Fixes: dark is only the hero, the light slider and the footer; everything else is light. The plains sky blue is a real second color on light sections (the visit tape, focus rings, the "who it suits" notes). No colored glow shadows; red buttons sit flat with a neutral shadow. No eyebrows, no middle dots, no tracked capitals, no newsletter box, no dark middle pricing card.

## Type

- Display: **Anybody Variable**, 800, stretch 125% (heads) to 140% (hero only). Brand face from Phase 1, kept.
- Body: **Figtree Variable** (replaces Instrument Sans, which Impeccable and Hallmark flag as saturated). 400 and 600 only.
- Figures on tapes: Anybody at stretch 75 to 100%, `tabular-nums`.
- Scale (px): 14 / 16 / 18 / 24 / 36 / 56 / hero clamp(44, 7vw, 96). Body 17px line 1.6, measure 64ch.

## Color

| Token | Hex | Use |
| --- | --- | --- |
| night | #1a0a16 | hero sky top, footer |
| dusk | #3a1430 | hero sky mid |
| ink | #22111b | text on light |
| mute | #6a5360 | secondary text (5.9:1 on white) |
| blush | #fbf3f5 | quiet ground |
| line | #eadbe0 | hairlines |
| red | #e0262f | action, the sun, tape marks |
| red-deep | #b5121d | red text on light (6.4:1) |
| sky | #8cc8ee | daytime sky, focus ring |
| sky-ink | #1d5f8f | blue text on light |
| on-dark | #f6e3e8 | body text on night (13:1) |

## Layout

Container 1240px, 12 columns, 32px gutter (16px at phone). Spacing on 8: 8, 16, 24, 32, 48, 72, 112. Section gaps vary: 112 where the eye rests, 48 inside clustered information. Radius: 20px on photos, 999px on buttons and pills; tapes and cards are square-cornered. One shadow (`0 18px 40px -20px rgb(34 17 27 / .35)`) on the machine photo and the plan tape only.

## Signature moments

1. **The machine on the horizon (home hero).** The real machine photo stands with its wheels on the horizon line, the red sun rising behind it once on load. On phones it is not hidden: the headline sits in the sky, the machine stands at the right on the horizon at about 300px tall, and the actions sit on the ground below the line.
2. **The plan tape (home price section, /plans).** Two horizontal tapes, 12 and 24 sessions, one mark per session, with the real facts placed at their distances: the free assessment at 0, the refund cutoff after visit 6, week 6 and week 12, then maintenance trailing off the end. Price and per-session price sit at the end of each tape. Phones: the tape scrolls sideways (scroll-snap, swipeable, focusable, visible scroll buttons), with the price above it.
3. **The 25-minute visit tape (home, how it works).** A minute ruler from 0 to 25 with the four steps hung at their real minutes. Phones: the ruler turns vertical down the left edge.

The light depth slider stays as built (restyled labels only).

## Page compositions

### Home (1440)

```
| logo     how it works  treatments  science  plans  visit   [Book a free assessment] |
|                                                                                     |
|  LOSE INCHES WITH RED            (sun)                                              |
|  LIGHT, NOT SURGERY.          [machine photo]                                       |
|  paragraph (cols 1-6)          [  stands  ]                                         |
|=================================[ on line ]=========================================| horizon
|  [Book a free assessment] [See how it works]   next open: Tue 9:30 AM               | ground
+-------------------------------------------------------------------------------------+
|  [studio photo, cols 1-5, bleeds up 72px over the ground]   H2 Lubbock line (6-12)  |
|                                                             two paragraphs           |
|                                                             20-25 min | none | nm    |
+-- night: light depth slider (kept), head left, slider right -------------------------+
|  H2 What people come in for (cols 1-4, sticky)  | treatment rows (cols 5-12)         |
|  FDA trial: card of four figures (cols 7-12) overlapping text column (1-6)           |
|  H2 price + plan tape (full width, tape bleeds off right edge at 1440)               |
|  visit tape: 0 --- 5 ----------- 20 ---- 25 min, steps hung under marks              |
|  questions (cols 3-10)                                                                |
|  closing horizon: headline left, button right, sun low centre                        |
|  footer                                                                               |
```

Phone (390): sky with head (4 lines) and paragraph; horizon with the machine at right, sun behind; ground holds both buttons stacked and the next-open line. Studio photo full-bleed. Rows list. Plan tape scrolls sideways. Visit tape vertical.

### Treatment page

```
| page horizon: back link, H1 sits ON the horizon line (baseline on line), no sun stub |
| prose (cols 1-7, 64ch)                    | photo (8-12) sticky, then CTA on blush,    |
|                                           | other treatments list                      |
```
Phone: H1 on the horizon, photo after the first paragraph, CTA after prose.

### Plans

```
| page horizon + H1                                                                     |
| free assessment | single session  (two big figures side by side, hairline between)    |
| plan tape 12 (full width)                                                             |
| plan tape 24 (full width)                                                             |
| maintenance trailing line                                                             |
| paying over time (cols 1-6) | fine print (cols 7-12)                                  |
```

### How it works / science / FAQ (prose pages)

Page horizon with H1 on the line; prose at 64ch on cols 1-8 with a right rail (cols 10-12) that holds the visit tape (how it works) or the key figures (science). FAQ: questions cols 1-8, contact card right.

### Book

Booking island unchanged in logic. Restyle only: flat day pills (no gradient), disabled days get fill, ink and cursor changes plus the attribute.

## Motion (after emil-design-eng)

- One load moment: the sun rises 1.6s `cubic-bezier(.19,1,.22,1)`; the machine fades and lifts 12px, 700ms, 200ms after. Nothing else animates on load.
- Section reveals: 700ms, same curve, opacity and transform only, visible by default (only hidden when JS has run and motion is allowed).
- Tapes: marks fill red as the tape scrolls into view (`animation-timeline: view()` where supported); static and fully drawn otherwise and under reduced motion.
- Buttons: `:active` scale .97, 160ms ease-out; hover color 150ms. Never `transition: all`; never animate width, height, left or top.
- `prefers-reduced-motion: reduce`: no sun rise, no reveals, no tape fill.
