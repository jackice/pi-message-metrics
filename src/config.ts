import { readFileSync } from "node:fs";

export interface MetricsConfig {
  readonly enabled: boolean;
  readonly icons: "unicode" | "ascii";
  readonly showCacheWrite: boolean;
}

const defaults: MetricsConfig = { enabled: true, icons: "unicode", showCacheWrite: false };

export function loadMetricsConfig(path: string): MetricsConfig {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return defaults;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return defaults;
  const config = value as Record<string, unknown>;
  return {
    enabled: config.enabled !== false,
    icons: config.icons === "ascii" ? "ascii" : "unicode",
    showCacheWrite: config.showCacheWrite === true,
  };
}
