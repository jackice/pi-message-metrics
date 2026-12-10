# @jackice/pi-message-metrics

Shows a single, dim stats line in the Pi TUI after each supported assistant turn. For a tool turn the line follows its tool results; Pi adds a spacer above the line. Stats are visible in Pi's session history and follow the active branch. They do not add messages, tools, or tokens to the model context. Print and RPC modes do not write new stats.

```text
2026-12-03 16:29:12  ⇥ 581  ⇤ 280  ↺ 247K  ◷ 3.6s  77.8/s
```

Time is the **request start** in your local timezone, not the end of the turn. Every field is an icon, one space, and its value, so a glyph that a terminal draws wider than one cell cannot cover the number. `⇥` includes input and cache writes when both are reported. When only one is reported, `I` or `W` identifies the available field. `⇤` is output (including any reasoning already counted by the provider), `↺` is cache read, and `↻` is cache write, shown only when `showCacheWrite` asks for it. `◷` is duration. `K` and `M` are decimal units, rounded to one fractional digit. Duration comes from Pi; output per second is shown only for positive output and durations greater than 100 ms. Missing values are omitted, not displayed as zero. Narrow rows drop complete fields instead of wrapping or clipping them. The row follows Pi's `outputPad` setting for its horizontal margins.

## Configuration

Installation enables the extension in the TUI. Set `${PI_CODING_AGENT_DIR:-~/.pi/agent}/pi-message-metrics.json` and reload Pi to apply changes:

```json
{"enabled":true,"icons":"unicode","showCacheWrite":false}
```

Use `"icons":"ascii"` for ASCII labels. `showCacheWrite` can expose the raw write count separately even when it is included in the input total.

Stats are written only for an assistant message that Pi has persisted and reported to the extension as a turn boundary. A failed stats write can leave that response without stats; later turns do not backfill it or borrow its metrics. Not all failed or interrupted requests reach a boundary. Switching to a point before its stats entry can also hide that record. Disabling or uninstalling hides the rows without removing their existing UI-only records from the session. There is no historical backfill or telemetry.

## Development

The peer range follows the running Pi host instead of pinning one split install. Release verification covers Pi 1.8.0 and 1.9.0; `npm ci` keeps 1.8.0 as the development baseline.

Run `npm ci`, `npm run typecheck`, `npm test`, and `npm run build`. The extension entry is `dist/index.js`. `npm pack` builds the package; it does not publish it.
