import { displayWidth } from "@jackice/pi-ui";
import { describe, expect, it } from "vitest";
import type { MetricsConfig } from "../../src/config.js";
import { collectMetrics, decodeMetrics, type MessageMetricsV1 } from "../../src/metrics.js";
import { createMetricsComponent } from "../../src/renderer.js";

const config: MetricsConfig = { enabled: true, icons: "unicode", showCacheWrite: false };
const record: MessageMetricsV1 = {
  version: 1,
  messageEntryId: "assistant",
  requestStartedAt: new Date(2026, 11, 3, 16, 29, 12).getTime(),
  input: 500,
  output: 280,
  cacheRead: 247_000,
  cacheWrite: 81,
  durationMs: 3600,
  durationSource: "host",
};
const row = (data: unknown, width = 80, settings = config, outputPad = 0) =>
  createMetricsComponent(data, settings, (text) => text, outputPad)?.render(width);

describe("消息统计", () => {
  it("宿主零值保留，非法和缺失字段省略；不保存正文、reasoning 或派生值", () => {
    const usage = { input: 0, output: -1, cacheRead: NaN, cacheWrite: 2.5, reasoning: 70 };
    const metrics = collectMetrics("a", { timestamp: Infinity, durationMs: -2, usage });
    expect(metrics).toEqual({ version: 1, messageEntryId: "a", input: 0 });
    expect(collectMetrics("b", { timestamp: 0, durationMs: 0, usage: { output: 7 } })).toEqual({
      version: 1, messageEntryId: "b", requestStartedAt: 0, durationMs: 0, durationSource: "host", output: 7,
    });
  });

  it("显示请求开始本地时间、输入与缓存写入之和、独立缓存读取和每秒速率", () => {
    expect(row(record)).toEqual(["2026-12-03 16:29:12  ⇥ 581  ⇤ 280  ↺ 247K  ◷ 3.6s  77.8/s"]);
    expect(row(record, 160, { ...config, showCacheWrite: true })).toEqual([
      "2026-12-03 16:29:12  ⇥ 581  ⇤ 280  ↺ 247K  ↻ 81  ◷ 3.6s  77.8/s",
    ]);
    expect(row(record, 160, { ...config, icons: "ascii", showCacheWrite: true })).toEqual([
      "2026-12-03 16:29:12  in 581  out 280  R 247K  W 81  time 3.6s  rate 77.8/s",
    ]);
    const data = { version: 1, messageEntryId: "a", input: 12 };
    expect(row(data)).toEqual(["I 12"]);
    expect(row({ ...data, input: undefined, cacheWrite: 8 })).toEqual(["↻ 8"]);
  });

  it("只为大于 100ms 且有时长来源和正输出的记录显示速率", () => {
    expect(row({ ...record, durationMs: 100 })?.[0]).not.toContain("/s");
    expect(row({ ...record, durationMs: 101 })?.[0]).toContain("2772.3/s");
    expect(row({ ...record, durationSource: undefined })?.[0]).not.toContain("/s");
    expect(row({ ...record, output: 0 })?.[0]).not.toContain("/s");
    expect(row({ ...record, durationSource: "observed" })?.[0]).toContain("◷ ~3.6s");
    expect(row({ ...record, durationMs: undefined, durationSource: undefined })?.[0]).not.toMatch(/◷|\/s/);
  });

  it("窄屏丢弃较低优先级的完整字段，不增加行", () => {
    expect(row(record, 0)).toEqual([]);
    expect(row(record, 1)).toEqual([]);
    expect(row(record, 20)).toEqual(["⇥ 581  ⇤ 280  ◷ 3.6s"]);
    for (const width of [40, 80, 160]) {
      const shown = row(record, width);
      expect(shown).toHaveLength(1);
      expect(displayWidth(shown?.[0] ?? "")).toBeLessThanOrEqual(width);
      expect(shown?.[0]).toContain("⇥ 581  ⇤ 280");
    }
    expect(row({ version: 1, messageEntryId: "long", output: Number.MAX_VALUE }, 160)?.[0]).not.toMatch(/Infinity|NaN/);
  });

  it("左右边距跟随宿主 outputPad，且只应用一次", () => {
    expect(row(record)).toEqual(["2026-12-03 16:29:12  ⇥ 581  ⇤ 280  ↺ 247K  ◷ 3.6s  77.8/s"]);
    for (const width of [20, 40, 80]) {
      const line = row(record, width, config, 1)?.[0] ?? "";
      expect(line.startsWith(" ")).toBe(true);
      expect(line.startsWith("  ")).toBe(false);
      expect(displayWidth(line)).toBeLessThanOrEqual(width);
    }
    expect(row(record, 80, config, 1)?.[0]).toContain("2026-12-03 16:29:12  ⇥ 581");
    expect(row(record, 0, config, 1)).toEqual([]);
  });

  it("未知或损坏 schema、不可显示记录与禁用状态不创建组件", () => {
    for (const data of [null, { ...record, version: 2 }, { ...record, output: -1 }, { ...record, messageEntryId: "" },
      { ...record, requestStartedAt: 8_640_000_000_000_001 }]) {
      expect(decodeMetrics(data)).toBeUndefined();
      expect(row(data)).toBeUndefined();
    }
    expect(row({ version: 1, messageEntryId: "valid" })).toBeUndefined();
    expect(row(record, 80, { ...config, enabled: false })).toBeUndefined();
  });
});
