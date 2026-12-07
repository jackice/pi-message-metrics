import { displayWidth, Inset } from "@jackice/pi-ui";
import type { MetricsConfig } from "./config.js";
import { decodeMetrics } from "./metrics.js";

interface MetricsComponent {
  render(width: number): readonly string[];
  invalidate(): void;
}

const GAP = "  ";
const EMPTY: readonly string[] = [];
const PRIORITY = { timestamp: 0, cacheWrite: 1, cacheRead: 2, rate: 3, duration: 4, input: 5, output: 6 } as const;

function decimal(value: number): string {
  return value.toFixed(1).replace(/\.0$/, "");
}

function formatTokens(value: number): string {
  if (value < 1000) return String(value);
  if (value < 999_950) return `${decimal(value / 1000)}K`;
  return `${decimal(value / 1_000_000)}M`;
}

function formatTimestamp(value: number): string {
  const date = new Date(value);
  const year = date.getFullYear();
  const formattedYear = `${year < 0 ? "-" : ""}${String(Math.abs(year)).padStart(4, "0")}`;
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${formattedYear}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function createMetricsComponent(value: unknown, config: MetricsConfig, dim: (text: string) => string, outputPad: number): MetricsComponent | undefined {
  if (!config.enabled) return undefined;
  const metrics = decodeMetrics(value);
  if (!metrics) return undefined;
  const { requestStartedAt, input, output, cacheRead, cacheWrite, durationMs, durationSource } = metrics;
  const ascii = config.icons === "ascii";
  const fields: Array<{ text: string; columns: number; priority: number }> = [];
  const add = (text: string, priority: number) => fields.push({ text, columns: displayWidth(text), priority });
  if (requestStartedAt !== undefined) add(formatTimestamp(requestStartedAt), PRIORITY.timestamp);

  const sum = input !== undefined && cacheWrite !== undefined ? input + cacheWrite : NaN;
  const combined = Number.isFinite(sum);
  if (combined) add(`${ascii ? "in" : "⇥"} ${formatTokens(sum)}`, PRIORITY.input);
  else if (input !== undefined) add(`I ${formatTokens(input)}`, PRIORITY.input);
  if (output !== undefined) add(`${ascii ? "out" : "⇤"} ${formatTokens(output)}`, PRIORITY.output);
  if (cacheRead !== undefined) add(`${ascii ? "R" : "↺"} ${formatTokens(cacheRead)}`, PRIORITY.cacheRead);
  if (cacheWrite !== undefined && (config.showCacheWrite || !combined)) add(`${ascii ? "W" : "↻"} ${formatTokens(cacheWrite)}`, PRIORITY.cacheWrite);
  if (durationMs !== undefined) {
    const observed = durationSource === "observed" ? "~" : "";
    add(`${ascii ? "time" : "◷"} ${observed}${decimal(durationMs / 1000)}s`, PRIORITY.duration);
    if (durationSource && durationMs > 100 && output !== undefined && output > 0) {
      const rate = output / (durationMs / 1000);
      if (Number.isFinite(rate)) add(`${ascii ? "rate " : ""}${decimal(rate)}/s`, PRIORITY.rate);
    }
  }
  if (!fields.length) return undefined;

  const fullWidth = fields.reduce((width, field) => width + field.columns + GAP.length, -GAP.length);
  const removal = fields.toSorted((a, b) => a.priority - b.priority);
  const content: MetricsComponent = {
    render(width) {
      let remaining = fullWidth;
      let removed = -1;
      for (const field of removal) {
        if (remaining <= width) break;
        removed = field.priority;
        remaining -= field.columns + GAP.length;
      }
      let text = "";
      for (const field of fields) {
        if (field.priority > removed) text = text ? `${text}${GAP}${field.text}` : field.text;
      }
      return text ? [dim(text)] : EMPTY;
    },
    invalidate() {},
  };
  if (outputPad === 0) return content;
  const inset = new Inset(content, outputPad);
  return {
    render: (width) => [...inset.render(width)],
    invalidate: () => inset.invalidate(),
  };
}
