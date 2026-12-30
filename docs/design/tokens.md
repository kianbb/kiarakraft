# Kiara Kraft design tokens

The shadcn variables in `app/globals.css` supply the Tailwind semantic utilities sitewide. The local components gallery uses the same tokens.

| Role                    | CSS variable                                      | Value                |
| ----------------------- | ------------------------------------------------- | -------------------- |
| Page, card, popover     | `--background`, `--card`, `--popover`             | `#ffffff`            |
| Main text               | `--foreground`                                    | `#17211f`            |
| Muted text              | `--muted-foreground`                              | `#5d6966`            |
| Soft surface            | `--surface`, `--secondary`, `--muted`, `--accent` | `#f4f8f7`            |
| Primary, hover          | `--primary`, `--primary-hover`                    | `#007a75`, `#00605c` |
| Gold with ink text      | `--gold`                                          | `#d7a11c`            |
| Divider, control border | `--border`, `--input`                             | `#e3e8e6`, `#85918e` |
| Keyboard focus          | `--ring`                                          | `#007a75`            |
| Destructive, hover      | `--destructive`, `--destructive-hover`            | `#922f35`, `#77242a` |
| Success text, surface   | `--color-success`, `--color-success-surface`      | `#23543a`, `#dceee1` |
| Warning text, surface   | `--color-warning`, `--color-warning-surface`      | `#68420d`, `#f6e7c1` |

Vazirmatn and Inter use the existing self-hosted font definitions. The component scale uses 14 px captions, 16 px body text, 18 px introductions, 22–28 px section headings and 32–56 px display headings. Persian body line height is 1.85. English uses 1.6. Toman prices and cart counts use Persian digits and grouping in Persian.

The shell uses 20 px gutters and a 1240 px maximum width. The desktop header is at least 72 px tall. Shared controls are at least 44 px tall, with 44 px square icon buttons. Cards and rounded controls use 14 px corners. Reduced motion shortens transitions and animations and disables smooth scrolling.

## Measured contrast

Ratios use WCAG relative luminance for the sRGB token pairs below. The shared text pairs clear 4.5:1. Control boundaries and the focus outline clear 3:1 against their adjacent light surfaces. The 3 px focus outline has a 2 px offset. Dividers and skeletons are decorative. [WCAG 2.2 text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), [WCAG 2.2 non-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)

| Use                               | Pair                             | Contrast         |
| --------------------------------- | -------------------------------- | ---------------- |
| Body, headings and quiet actions  | Ink on white and soft surface    | 16.49:1, 15.40:1 |
| Secondary text and placeholders   | Muted text on white and soft     | 5.71:1, 5.33:1   |
| Primary action and badge          | White on teal and dark teal      | 5.20:1, 7.43:1   |
| Links, focus and primary outlines | Teal on white and soft           | 5.20:1, 4.85:1   |
| Hovered links                     | Dark teal on white and soft      | 7.43:1, 6.94:1   |
| Cart count and handmade badge     | Ink on gold                      | 7.07:1           |
| Input and outline controls        | Control border on white and soft | 3.26:1, 3.05:1   |
| Destructive action                | White on danger and danger hover | 7.84:1, 10.14:1  |
| Invalid field and error text      | Danger on white and soft         | 7.84:1, 7.32:1   |
| Success badge                     | Success text on success surface  | 7.23:1           |
| Warning badge                     | Warning text on warning surface  | 7.21:1           |
