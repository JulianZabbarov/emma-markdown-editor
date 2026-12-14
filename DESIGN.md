# Design rules

Rules that every part of the editor UI follows. The styles live in `src/editor/editor.css`.

## 1. Concentric corner radii

When a rounded shape sits inside another rounded shape, both corners share one center.
The inner radius is the outer radius minus the gap between the two edges:

```
inner radius = outer radius - gap
gap          = padding + border (+ margin of the inner element)
```

If the inner corner had the same radius as the outer one, the gap would look thicker at
the corner than along the sides. Reference:
[Concentric border radius](https://unlimited.studio/en/blog/craft/concentric-border-radius).

### How to apply it

- **Derive, don't guess.** Start from the radius of the content (`--radius-item`) and build the
  container radius from it with `calc()`, like `--radius-menu` and `--radius-outline` in `:root`:

  ```css
  --radius-menu: calc(var(--radius-item) + var(--menu-pad) + var(--border-w));
  ```

  Content that sits flush against a bordered card uses `calc(var(--radius-card) - var(--border-w))`.
- **Use the tokens.** New rounded UI uses the radius variables in `:root`. A raw `px` radius on
  a nested element needs a comment that shows the calculation.
- **Pills hold pills.** One-row pop-ups (toolbars, the find bar, the link pop-up, toasts) are
  pills (`--radius-pill`), and the round buttons inside them are pills too. Two pills are
  concentric only when the gap is the **same on every side**, so the end padding next to a
  round button equals the gap above and below it. A side that starts with plain text or an
  input, not a button, may have more padding.
- **Clipped content needs no radius.** Rows that touch the edge of a container with
  `overflow: hidden` (table cells, the language list) take their corners from the clip.
- **Large gaps break the link.** When the gap is as large as the outer radius or larger, the
  inner shape no longer reads as nested in the corner, and its radius is free. Example: the
  code-block toolbar sits 11px from the corner of a card with a 10px radius.
- **Computed in code too.** Corners drawn from TypeScript (the table selection outline) read
  the radius and border of the container from `getComputedStyle` instead of hard-coding it.

### Tokens

| Token                 | Value                    | Use                                        |
| --------------------- | ------------------------ | ------------------------------------------ |
| `--border-w`          | 1px                      | border of floating surfaces and cards      |
| `--radius-item`       | 6px                      | menu rows, fields, small square buttons    |
| `--menu-pad`          | 4px                      | menu padding                               |
| `--radius-menu`       | item + pad + border = 11px | slash menu, context menus, language picker |
| `--outline-pad`       | 6px                      | heading outline padding                    |
| `--outline-search-h`  | 32px                     | pill-shaped filter field of the outline    |
| `--radius-outline`    | field/2 + pad + border = 23px | open heading outline, its rows are pills |
| `--radius-card`       | 10px                     | code blocks, tables                        |
| `--radius-card-inner` | card - border = 9px      | content flush with a card border           |
| `--radius-overlay`    | 12px                     | full-screen diagram overlay                |
| `--radius-pill`       | 999px                    | one-row pop-ups and their round buttons    |

## 2. Every button lights up on hover

Every clickable control, an icon button or a text button such as **Next**, shows a background
on hover. In a pill the background is a pill (`--radius-pill`), the same shape as the round
buttons next to it, so a text button looks like a wide round button.

- **Mix from the surface below.** On the page, the hover is `--hover`. Inside a pop-up or a
  toolbar on `--menu-bg`, mix the hover from that color, for example
  `color-mix(in srgb, var(--fg) 10%, var(--menu-bg))`. `--hover` is mixed from the page color
  and is darker than `--menu-bg` in dark themes, so it would not show there.
- **Text turns to the foreground.** A muted icon or label turns `--fg` on hover. Buttons with a
  meaning keep their color: accept turns green, reject red.
- **Same height as its neighbours.** A text button in a row of round buttons has their height,
  with the same padding left and right.
