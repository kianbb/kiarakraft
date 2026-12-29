# Turquoise and saffron tokens

The design previews opt in with `data-design` on their document root. Tailwind’s existing colour utilities resolve to the preview palette inside that scope. The legacy `--primary` and other HSL tokens still serve the live site. The peak solid teal and gold samples in `public/kk-logo-original.png` supply turquoise and saffron.

| Role                                     | Token                          | Value                |
| ---------------------------------------- | ------------------------------ | -------------------- |
| Background, raised surface               | `paper`, `porcelain`           | `#f9f6ef`, `#fffdf8` |
| Main text, secondary text                | `ink`, `ink-soft`              | `#232923`, `#62574e` |
| Primary action, hover                    | `turquoise`, `turquoise-hover` | `#007f7a`, `#006762` |
| Handmade badge                           | `saffron`                      | `#d7a11c`            |
| Secondary surface, stronger surface      | `clay`, `clay-strong`          | `#f2e7d9`, `#e9d9c8` |
| Decorative divider, control boundary     | `seam`, `control-edge`         | `#ded4c7`, `#807367` |
| Keyboard focus                           | `design-focus`                 | `#153d37`            |
| Success text, surface                    | `success`, `success-surface`   | `#23543a`, `#dceee1` |
| Warning text, surface                    | `warning`, `warning-surface`   | `#68420d`, `#f6e7c1` |
| Danger text or action fill, action hover | `danger`, `danger-hover`       | `#922f35`, `#77242a` |

The type scale starts at 14 px for captions, 16 px for body and controls, and 18 px for introductions. Section headings scale from 22 to 28 px and display headings from 32 to 56 px. Persian uses Vazirmatn with line heights of 1.75 for captions, 1.9 for body and 1.4 for headings. Inter uses 1.5, 1.6 and 1.2 respectively. The existing `next/font` definitions self-host and preload both faces with metric-adjusted fallbacks. Fixed image aspect ratios reserve the geometry for the fixture, and prices use extended Arabic-Indic digits and Persian grouping in `fa`. [Next.js Font Module](https://nextjs.org/docs/app/api-reference/components/font)

Spacing uses the existing 4 px scale with a 20 px mobile gutter, 48 px between major sections and a 44 px minimum control size. Controls and panels use 10 px and 18 px corners. The soft `lift` shadow is used for the select popover. Colour transitions use 140 ms and the gallery zoom uses 220 ms. Both respect the existing reduced-motion rule.

## Measured contrast

Ratios use WCAG relative luminance from the declared sRGB values. Every preview text style meets 4.5:1 against its assigned surface. Essential control boundaries, state cues and icons meet 3:1. The 2 px focus outline has a 2 px offset so its adjacent colour is the surrounding light surface. Dividers and loading blocks are decorative. [WCAG 2.2 text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), [WCAG 2.2 non-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)

| Preview use                                                                              | Foreground or boundary | Adjacent surface and ratio                                          |
| ---------------------------------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------- |
| Body, headings, prices, regular form values and quiet action labels                      | Ink                    | Paper 13.77:1, porcelain 14.62:1, clay 12.18:1, clay strong 10.77:1 |
| Secondary text, placeholder, disabled label and select chevron                           | Soft ink               | Paper 6.50:1, porcelain 6.90:1, clay 5.75:1                         |
| Underlined button text, home entry icons and product terms icon                          | Dark turquoise         | Paper 6.24:1, porcelain 6.63:1, clay 5.52:1                         |
| Primary button text and icon, primary badge text                                         | Porcelain              | Turquoise 4.79:1, dark turquoise hover 6.63:1                       |
| Destructive button and badge text                                                        | Porcelain              | Danger 7.71:1, danger hover 9.98:1                                  |
| Handmade badge text                                                                      | Ink                    | Saffron 6.37:1                                                      |
| Success badge text                                                                       | Success                | Success surface 7.23:1                                              |
| Warning badge text                                                                       | Warning                | Warning surface 7.21:1                                              |
| Invalid input boundary and error text                                                    | Danger                 | Porcelain 7.71:1, paper 7.26:1                                      |
| Input/select edges, secondary and outlined buttons, gallery buttons and home entry links | Control edge           | Paper 4.26:1, porcelain 4.52:1, clay 3.77:1, clay strong 3.33:1     |
| Primary fill and brand rule                                                              | Turquoise              | Paper 4.51:1, porcelain 4.79:1                                      |
| Primary hover fill and selected gallery edge                                             | Dark turquoise         | Paper 6.24:1, porcelain 6.63:1, clay 5.52:1                         |
| Destructive fill and hover fill                                                          | Danger, danger hover   | Porcelain 7.71:1 and 9.98:1, paper 7.26:1 and 9.40:1                |
| Keyboard focus outline                                                                   | Design focus           | Paper 11.09:1, porcelain 11.77:1, clay 9.81:1, clay strong 8.68:1   |
