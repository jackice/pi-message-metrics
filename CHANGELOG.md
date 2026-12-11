# Changelog

## 0.2.2

- Depend on `@jackice/pi-ui ^0.11.6` so Pi installations keep one UI copy instead of nesting 0.10.x under the stats row.

## 0.2.1

- Loosen the `@earendil-works/pi-coding-agent` peer range from `1.8.0` to `*` so the extension uses the Pi host that loads it. Pi 1.8.0 stays the development baseline; 1.9.0 is covered by the host-peer smoke.

## 0.2.0

- Show cache read as `↺` and cache write as `↻` instead of `▤` and `W`, and put one space after every icon so the row keeps an even rhythm on terminals that draw some glyphs wider than one cell.

## 0.1.4

- Correct the package repository URL after the GitHub repository rename.

## 0.1.3

- Align the stats row's horizontal margins with Pi's `outputPad` setting instead of rendering flush to the conversation edge.

## 0.1.2

- Keep a space after the cache-read icon so its glyph cannot cover the first digit on terminals that draw `▤` wider than one cell.

## 0.1.1

- Keep a space after the duration icon so the first digit stays visible when the terminal draws `◷` wider than one cell.

## 0.1.0

- Add per-response token counts, Pi request timing, and output rate to the Pi TUI without adding messages to the model context.
- Keep stats on the originating session branch, with narrow-width handling, configuration, and no history backfill.
