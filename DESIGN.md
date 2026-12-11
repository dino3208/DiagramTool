# DiagramTool Design System

The UI follows a dark product-tool tone in the Linear and VS Code family, applied with Apple HIG discipline. The reference is restraint: one accent, quiet surfaces, and clear hierarchy. Glass and motion are reserved for things that float.

## Principles
1. **One accent.** System blue (`--accent`) marks the primary action, selection and focus. Everything else is grayscale. Diagram data colors (owner colors, in/out flow) are content, not chrome.
2. **Hierarchy over boxes.** Group with spacing and hairlines, not nested bordered cards. A screen has one primary button at most.
3. **Readable sizes.** UI text is never below 11px. Body and controls use 13px. Counts use `tabular-nums`.
4. **Hit targets.** Interactive controls are at least 28px tall on desktop, and icon buttons at least 32×32.
5. **Glass only when floating.** Menus, popovers, hover cards, canvas controls, modals and tour controls use the glass recipe. Docked panels stay solid.
6. **Motion explains.** Things enter with ease-out and respond to presses with a short spring. Nothing loops except progress and data flow.
7. **Never:** emoji, decorative color gradients, neon glow, pill-shaped buttons, three identical cards in a row, NEW/BETA badges.

## Tokens (`css/viewer.css :root`)
| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#0b0c0f` | app background |
| `--surface-0` | `#0e1014` | canvas, editor |
| `--surface-1` | `#13151a` | docked panels, header |
| `--surface-2` | `#1a1d23` | hover, inputs, segmented track |
| `--surface-3` | `#22262e` | pressed, selected rows |
| `--line-1` | `rgba(255,255,255,0.06)` | hairline dividers |
| `--line-2` | `rgba(255,255,255,0.10)` | control borders |
| `--text-1` | `#ececf1` | primary text |
| `--text-2` | `#b4b6be` | secondary text |
| `--text-3` | `#8b8e98` | tertiary, meta |
| `--text-4` | `#6b6e78` | disabled, line numbers (never body copy) |
| `--accent` | `#0a84ff` | primary action, focus, selection |
| `--accent-hover` | `#3d9bff` | primary hover |
| `--accent-text` | `#6cb6ff` | accent-colored text on dark |
| `--accent-fill` | `#0071e3` | filled buttons and badges with white text (4.7:1) |
| `--accent-fill-hover` | `#0a7ae8` | filled hover |
| `--accent-soft` | `rgba(10,132,255,0.14)` | selected background |
| `--flow-in` | `#64d2ff` | incoming flow (data) |
| `--flow-out` | `#ffd60a` | outgoing flow, selection on canvas (data) |
| `--positive` | `#30d158` | success state |
| `--negative` | `#ff453a` | errors |

## Type
- Family: `--font-sans`, a system stack that prefers Pretendard and SF Pro and falls back to Malgun Gothic. No web fonts are loaded, so the single-file bundle stays self-contained.
- Scale: 11 caption · 12 meta · 13 body/controls · 15 section title · 17 panel title · 20 app title. Weights: 400, 500, 600 (700 only for the app title).
- Mono: `--font-mono` for code, paths and symbol names.

## Shape and spacing
- Radius: 6 controls · 8 buttons and inputs · 12 cards and panels · 14 floating glass. Round shapes only for dots and avatars.
- Spacing on a 4px grid: 4 · 8 · 12 · 16 · 24 · 32.

## Glass recipe (`.glass`)
- Background `rgba(30,32,38,0.62)`, `backdrop-filter: blur(18px) saturate(160%)`.
- 1px `--line-2` border, a top inner hairline `inset 0 1px 0 rgba(255,255,255,0.08)`, and a soft drop shadow. No glow, no colored tint.

## Motion
- Hover color: 120ms ease.
- Enter: 220ms `cubic-bezier(0.22, 1, 0.36, 1)`, fading from 4px offset and 0.98 scale.
- Press: scale to 0.96 on `:active`, released with the `--spring` easing (a slight overshoot, the "jelly" response).
- Respect `prefers-reduced-motion`: no transforms, instant transitions.

## Components
- **Header (one row):** app title and revision · mode segmented control · spacer · primary action · file menu.
- **Segmented control:** surface-2 track; the selected item is a raised surface-3 thumb. Used for mode switch, view tabs and sub-modes.
- **Buttons:** `default` (transparent, line-2 border), `primary` (accent fill, one per screen), `ghost` (no border, toolbars), and `icon` (32×32).
- **Chips:** 6px radius, surface-2 fill, text-2. Never full pill.
- **Menus and popovers:** glass, 14px radius, 32px rows, keyboard-dismissable (Esc).
