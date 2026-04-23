# Tagawa Design System

A design system distilled from **Tagawa**, a Brazilian creative agency in São Paulo with a distinctly Japanese sensibility. The agency's space is decorated in oriental motifs; the brand reads **sóbrio (sober), clean, creative, warmly minimalist** — never aggressive, never loud. Red and cream are the two voices.

> Small gestures, generous whitespace, one confident red. The rest whispers.

---

## Brand context

- **Company:** Tagawa — an independent Brazilian communications / creative agency.
- **Reference site:** `tagawa.com.br` (used as the primary visual reference; direct fetch was blocked, so the system is reconstructed from the provided logo + brief description).
- **Cultural anchor:** Japanese-Brazilian heritage. Oriental calligraphic restraint meets Brazilian warmth (the cream is warmer than neutral Japanese paper — closer to sun-washed washi).
- **Tone:** Sober, considered, human. Never shouty.

## Source materials

| Source | Notes |
|---|---|
| `uploads/logo-footer.svg` | Tagawa footer wordmark (white on dark). Copied into `assets/` in three tonalities. |
| `tagawa.com.br` | Reference aesthetic. Red pulled from on-site brand usage (`#B4161B`-family). |
| User brief | "Sóbria, criativa, traços sóbrios orientais, linguagem clean mas não agressiva, leve usando vermelho e creme." |

---

## Index

Root of this project:

- `README.md` — this file.
- `SKILL.md` — agent-skill entry point for reuse in other projects / Claude Code.
- `colors_and_type.css` — CSS custom properties: colors, type, spacing, radii, shadows, motion. **Always `@import` this first.**
- `assets/` — logos (red, dark, white), and any brand imagery.
- `fonts/` — webfont stash (currently empty — see *Typography* note below).
- `preview/` — design-system cards that render in the Design System tab.
- `ui_kits/website/` — React component recreations of the Tagawa marketing site.

---

## Content fundamentals

*How Tagawa talks.*

- **Language:** Portuguese-BR primarily. English is used sparingly, typically for project names or technical labels.
- **Person:** Mostly **nós / a gente** — the agency as a collective. Client-facing copy uses **você**, never the formal **o senhor / a senhora**.
- **Tone:** Sober, warm, confident. Thinks before it speaks. No hype vocabulary ("disruptivo", "ninja", "rockstar" are forbidden). No exclamation points except in direct quotes.
- **Cadence:** Short sentences. Room to breathe. A comma is preferred over an em-dash; an em-dash is preferred over parentheses.
- **Casing:** Sentence case everywhere. Titles are sentence case. **Never ALL CAPS** in body copy — uppercase is reserved for tight-tracked eyebrow labels (11px, 0.18em tracking).
- **Numerals:** Spell out one through nine in prose; digits for 10+. Currency as `R$ 1.240` (BR format).
- **Emoji:** No. The brand does not use emoji. Decorative unicode (•, —, ·) is allowed as typographic punctuation.
- **Kanji / JP glyphs:** Used rarely as visual punctuation — a single kanji (e.g. 田, from the Tagawa name meaning "rice field + river") or a circle stamp (◯) can appear as a decorative mark, never as UI copy.

### Voice examples

> **Yes.** *"Fazemos marcas que duram. Começamos pelas perguntas difíceis."*
> **No.** *"Transforme seu negócio com branding de alta performance! 🚀"*

> **Yes.** *"Um cliente. Um ano. Uma campanha que não precisa gritar."*
> **No.** *"Cases incríveis que VÃO mudar sua vida."*

---

## Visual foundations

### Palette

- **Primary red — `#B4161B`** (`--tg-red`). A deep, slightly warm sumi-red. Not fire-engine, not crimson. One red per screen; it carries weight. Pressed/emphasis: `#8A0F14`. Hover on dark: `#D94A4E`.
- **Cream — `#F4EBDD`** (`--tg-cream`). The default canvas. Warmer than paper-white, never yellow. Step-down `#E8DAC4` for raised cards on cream.
- **Ink — `#1A1512`** (`--tg-ink`). Body text. Near-black but warm — no pure `#000`.
- **Paper — `#FFFCF6`** — elevated surfaces (modals, input fields).
- **Accents** (rare): muted gold `#B08A4A`, matcha green `#6B7A4E`. Use once per layout, or not at all.

### Typography

- **Display / headings:** a high-contrast transitional serif (**Cormorant Garamond** is the current Google Fonts stand-in). Weight 400–500 at display size, italic for leads/pull-quotes.
- **Body:** a humanist sans (**Inter** currently). Weight 400 body, 500 UI, 600 emphasis. 16px baseline.
- **JP accent:** **Noto Serif JP** for occasional kanji/hiragana ornamentation.
- **Eyebrow labels:** sans, 11px, uppercase, 0.18em tracking.

> ⚠️ **Font substitution flagged.** We don't have the agency's production fonts. The nearest Google Fonts matches (Cormorant Garamond + Inter + Noto Serif JP) are in use. **If you have the real Tagawa typefaces, drop them into `fonts/` and update the `@font-face` block in `colors_and_type.css`.**

### Spacing, radii, borders

- **Spacing:** 4-base scale. Generous — default section padding is `--sp-9` (96px) vertical at desktop.
- **Radii:** **small and restrained.** `2 / 4 / 6 / 10` px plus `pill`. Cards prefer `--r-md` (6px). No 16-24px bubbly rounding.
- **Borders:** `1px solid var(--stroke-1)` (`#D9CCB8`). Hairlines, not heavy outlines.

### Shadows & elevation

Shadows are **very soft** and built from warm ink, not pure black. Three levels only:
- `--shadow-1` — hairline hover lift
- `--shadow-2` — floating card
- `--shadow-3` — modal / dropdown

Protection gradients (over imagery) fade from `ink @ 0.85` to transparent — never from pure black.

### Backgrounds & imagery

- **Default canvas:** flat cream. **No gradients** as primary backgrounds. Mesh gradients, purple-blue blends, and aurora effects are forbidden.
- **Occasional texture:** a very subtle paper grain (`opacity: 0.04`) is allowed on large hero panels. Heavy texture is not.
- **Imagery:** warm, slightly desaturated, with room to breathe. No stock "business people pointing at laptops". Photography tends toward architectural, still-life, or portrait with intentional negative space. B&W and duotone (ink + cream) are both valid treatments.
- **Illustration:** sparse, line-based, hand-feeling. If a stamp/seal is used (e.g. a circle over a kanji), it's always a single color (red or ink).

### Motion

- **Easing:** `cubic-bezier(.22,.61,.36,1)` standard, `cubic-bezier(.16,1,.3,1)` for entrances. No bounces.
- **Duration:** 160ms micro, 240ms base, 520ms for hero entrances. Never longer.
- **Defaults:** fades + small vertical translate (4–12px). No scale-heavy or skew animations.

### Interaction states

- **Hover (primary red button):** darken to `--tg-red-deep` (#8A0F14). No elevation change.
- **Hover (ghost / link):** underline appears; color holds or deepens.
- **Press:** color deepens *and* opacity drops to 0.92 — no scale change.
- **Focus-visible:** 2px outline in `--tg-red` at 2px offset, on all focusable controls.
- **Disabled:** `opacity: 0.4`, cursor `not-allowed`. Never grayscale filter.

### Layout rules

- **Max content width:** `1280px` (`--maxw-wide`). Reading width tops out at `68ch`.
- **Gutter:** `clamp(16px, 4vw, 48px)`.
- **Alignment:** left-aligned dominates. Centered layouts reserved for hero moments and single-object focus (one image, one line of type).
- **Grid:** 12-column with 24px gutters at desktop, but copy frequently breaks out to off-center 7/5 or 8/4 splits for editorial rhythm.
- **Whitespace:** treat as a first-class element. When in doubt, add more.

### Transparency & blur

- Transparency is used **only** for protection gradients over imagery, for disabled states, and for the `0.04` paper texture. **No frosted-glass / backdrop-blur panels.** If a surface needs separation, use a solid step-down cream.

---

## Iconography

See *Iconography* section in `preview/` cards for examples.

- **Primary icon set:** **Lucide** (CDN) — 1.5px strokes, open terminals, humanist shapes. This matches the restrained, line-based feel of the Tagawa aesthetic. Referenced via `https://unpkg.com/lucide@latest` or inlined SVG.
- **Stroke weight:** **1.5px** consistently. Icons sit at 16 / 20 / 24px.
- **Color:** icons inherit `currentColor` — in most contexts they render in `--fg-2`.
- **Decorative marks:** a single brand mark (田 kanji, a red circle stamp ◯, or the Tagawa wordmark in miniature) is sometimes used as an ornamental punctuation — **never** as a functional icon.
- **Emoji:** not used. See *Content fundamentals*.
- **Unicode punctuation:** `— · • ◯` are the allowed typographic marks.

> ⚠️ **Substitution flagged.** Tagawa's site likely uses custom icons; we're substituting Lucide until we have the originals. If you have a real icon set, drop SVGs into `assets/icons/` and swap the Lucide references.

---

## How to use

```css
@import url('./colors_and_type.css');

.my-button {
  background: var(--tg-red);
  color: var(--fg-on-red);
  font-family: var(--font-sans);
  font-weight: 500;
  border-radius: var(--r-md);
  padding: var(--sp-3) var(--sp-5);
  transition: background var(--dur-fast) var(--ease-std);
}
.my-button:hover { background: var(--tg-red-deep); }
```

---

## File index (manifest)

```
README.md                  — this file
SKILL.md                   — agent-skill entry point
colors_and_type.css        — all design tokens + base element styles
assets/
  logo-tagawa-red.svg      — primary logo (red)
  logo-tagawa-white.svg    — logo on red or ink
  logo-tagawa-dark.svg     — logo on cream (mono-ink)
fonts/                     — (empty — see Typography note)
preview/                   — Design System tab cards (Colors, Type, Spacing, Components, Brand)
ui_kits/
  website/                 — tagawa.com.br recreation
    index.html, Nav.jsx, Hero.jsx, WorkGrid.jsx, AboutStripe.jsx, ContactBlock.jsx, Footer.jsx
```

See `ui_kits/website/` for a full working example.
