---
name: tagawa-design
description: Use this skill to generate well-branded interfaces and assets for Tagawa, either for production or throwaway prototypes/mocks/etc. Contains essential design guidelines, colors, type, fonts, assets, and UI kit components for prototyping.
user-invocable: true
---

Read the README.md file within this skill, and explore the other available files.
If creating visual artifacts (slides, mocks, throwaway prototypes, etc), copy assets out and create static HTML files for the user to view. If working on production code, you can copy assets and read the rules here to become an expert in designing with this brand.
If the user invokes this skill without any other guidance, ask them what they want to build or design, ask some questions, and act as an expert designer who outputs HTML artifacts _or_ production code, depending on the need.

## Quick start

1. `@import url('./colors_and_type.css')` at the top of any CSS/HTML.
2. Canvas is cream (`--bg-1`), body is ink (`--fg-1`). One red per screen (`--tg-red`).
3. Display copy: Cormorant Garamond serif, often italic. UI: Inter sans.
4. Radii are small (6px cards). Shadows are soft and warm. No gradients as backgrounds. No emoji.
5. See `ui_kits/website/` for a working reference.
