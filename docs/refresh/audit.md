# Refresh audit (Phase 1 branch, Dec 7 2026)

Audited the Phase 1 build (PR #1), since it replaces the one-page site on `main`. Analytics: the domain is new, so Vercel and Ubersuggest only know `/`; page types were picked by the job (book a free assessment). Raw results in `baseline/`.

**Baseline gates (mobile Lighthouse):** performance 99 to 100, accessibility 100, best practices 96 (console errors from `/api/next-open` and analytics on a static server), SEO 100. axe: 0 serious or critical at 390 and 1440.

**Detectors:** Impeccable (rendered): colored glow shadows on red buttons, footer text 4.1:1 on the dusk gradient, decorative repeating stripes (furrows), lines past 90 characters on treatment pages, stragglers. Instrument Sans flagged as overused. Hallmark: 231 color literals in classes (`text-[#f0d4dc]` and friends), en dashes in copy, eyebrow over the hero ("Now open in Muleshoe · Monday to Thursday", also a middle-dot string), middle-dot labels in the light slider, a pink-to-plum gradient on the booking picker, opacity-only disabled days, transitions on `left`, no `:active` states, nav links wrap at 1024, hero buttons wrap at 320 and 768.

## By page type

- **Home.** Hero is strong at 1440 (huge wide headline, machine on a rising sun) but the phone hero drops the machine and is just text over a gradient. Below the hero it becomes stacked full-width bands: white, night, white, blush, white, blush, white, dusk. The price ladder and the 2x2 visit grid are label/value rows with no shape. Reveal sections are invisible until scrolled, which leaves blank screens in captures.
- **Treatment pages.** Template is fine for reading: prose left, photo and dark CTA card right. The page hero is a short dusk strip with a clipped sun stub floating at the right edge. Line length runs 92 to 97 characters.
- **Plans.** Three pricing cards with the middle one dark: the SaaS pricing default. The refund rule and the plan length are prose under the cards.
- **How it works / science / FAQ.** Same dusk strip hero, then prose. Fine to read, nothing to look at.
- **Book.** Works; day picker uses a gradient pill and opacity-only disabled days.

## What works and must stay

The headline and the wide Anybody display, the High Plains horizon, the real machine photo, the light depth slider, the treatments row list, the FDA trial numbers with their source line, the booking island and its API calls, the free-assessment-first price ladder, the sticky phone call/book bar.

## SEO that must not change

Every URL in `dist/`, every title and meta description, the H1s ("Lose inches with red light, not surgery." on home), canonicals, the JSON-LD (business, FAQPage, per-treatment schema), and every internal link.
