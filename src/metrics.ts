export const METRICS_TYPE = "jackice.message-metrics.v1";

export interface MessageMetricsV1 {
  version: 1;
  messageEntryId: string;
  requestStartedAt?: number;
  durationMs?: number;
  durationSource?: "host" | "observed";
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
}

const TOKEN_FIELDS = ["input", "output", "cacheRead", "cacheWrite"] as const;
type TokenField = (typeof TOKEN_FIELDS)[number];
interface HostMetrics {
  timestamp?: unknown;
  durationMs?: unknown;
  usage?: Partial<Record<TokenField, unknown>>;
}

function isTimestamp(value: unknown): value is number {
  return typeof value === "number" && Math.abs(value) <= 8_640_000_000_000_000;
}

function isDuration(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isTokenCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

export function collectMetrics(messageEntryId: string, message: HostMetrics): MessageMetricsV1 {
  const data: MessageMetricsV1 = { version: 1, messageEntryId };
  if (isTimestamp(message.timestamp)) data.requestStartedAt = message.timestamp;
  if (isDuration(message.durationMs)) {
    data.durationMs = message.durationMs;
    data.durationSource = "host";
  }
  for (const field of TOKEN_FIELDS) {
    const count = message.usage?.[field];
    if (isTokenCount(count)) data[field] = count;
  }
  return data;
}

export function decodeMetrics(value: unknown): MessageMetricsV1 | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const data = value as Record<string, unknown>;
  if (data.version !== 1 || typeof data.messageEntryId !== "string" || !data.messageEntryId.trim()) return undefined;
  if (data.requestStartedAt !== undefined && !isTimestamp(data.requestStartedAt)) return undefined;
  if (data.durationMs !== undefined && !isDuration(data.durationMs)) return undefined;
  if (data.durationSource !== undefined && data.durationSource !== "host" && data.durationSource !== "observed") return undefined;
  for (const field of TOKEN_FIELDS) {
    if (data[field] !== undefined && !isTokenCount(data[field])) return undefined;
  }
  return value as MessageMetricsV1;
}
