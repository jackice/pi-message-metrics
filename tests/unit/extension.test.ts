import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BoundaryResult, ExtensionAPI, ExtensionContext, SessionBoundaryDraft } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import extension from "../../src/index.js";
import { METRICS_TYPE } from "../../src/metrics.js";

type Entry = { id: string; parentId: string | null; type: string; message?: object; customType?: string; data?: unknown };
type Handler = (event: unknown, ctx: ExtensionContext) => BoundaryResult | undefined;
const assistant = { role: "assistant", timestamp: 1000, usage: { input: 12, output: 0, cacheRead: 3, cacheWrite: 1 } };


let agentDir: string;
beforeEach(() => {
  agentDir = mkdtempSync(join(tmpdir(), "metrics-agent-"));
  vi.stubEnv("PI_CODING_AGENT_DIR", agentDir);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(agentDir, { recursive: true, force: true });
});
function fixture(mode = "tui") {
  let leaf: string | null = null;
  let reads = 0;
  const entries = new Map<string, Entry>();
  const handlers = new Map<string, Handler>();
  const manager = {
    getLeafId: () => leaf,
    getEntry: (id: string) => { reads++; return entries.get(id); },
  };
  const ctx = { mode, sessionManager: manager } as unknown as ExtensionContext;
  extension({ on: (event: string, handler: Handler) => handlers.set(event, handler), registerEntryRenderer() {} } as unknown as ExtensionAPI);
  const emit = (event: string, payload: object = {}) => handlers.get(event)?.(payload, ctx);
  const append = (entry: Omit<Entry, "parentId">) => {
    entries.set(entry.id, { ...entry, parentId: leaf });
    leaf = entry.id;
  };
  const turn = (id: string, entries: SessionBoundaryDraft[] = []) => emit("turn_end", {
    messageEntryId: id, message: assistant, entries, continue: true,
  });
  emit("session_start");
  return { append, emit, turn, readCount: () => reads, navigate: (id: string) => { leaf = id; emit("session_tree"); } };
}

describe("消息统计持久化", () => {
  it("保留所有其他草稿，不写 continue，不误确认未落盘记录", () => {
    const { append, turn } = fixture();
    append({ id: "assistant", type: "message", message: assistant });
    const prior = [{ type: "custom", customType: "other" }] satisfies SessionBoundaryDraft[];
    const first = turn("assistant", prior);
    expect(first).toEqual({ entries: [prior[0], { type: "custom", customType: METRICS_TYPE, data: {
      version: 1, messageEntryId: "assistant", requestStartedAt: 1000, input: 12, output: 0, cacheRead: 3, cacheWrite: 1,
    } }] });
    expect(prior).toEqual([{ type: "custom", customType: "other" }]);
    expect(turn("assistant", prior)).toEqual(first);
    const saved = first?.entries?.at(-1);
    if (!saved || saved.type !== "custom") throw new Error("缺少统计草稿");
    expect(turn("assistant", [...prior, saved])).toBeUndefined();
    append({ ...saved, id: "saved" });
    expect(turn("assistant", prior)).toBeUndefined();
  });

  it("切支后旧分支的统计不影响新分支，切回不回填或重复记账", () => {
    const { append, turn, navigate } = fixture();
    append({ id: "base", type: "message", message: { role: "user" } });
    append({ id: "left", type: "message", message: assistant });
    append({ id: "left-stats", type: "custom", customType: METRICS_TYPE, data: { version: 1, messageEntryId: "left", output: 3 } });
    expect(turn("left")).toBeUndefined();
    navigate("base");
    append({ id: "right", type: "message", message: assistant });
    expect(turn("left")).toBeUndefined();
    expect(turn("right")?.entries).toEqual([expect.objectContaining({ data: expect.objectContaining({ messageEntryId: "right" }) })]);
    navigate("left-stats");
    expect(turn("left")).toBeUndefined();
    expect(turn("right")).toBeUndefined();
  });

  it("同时间戳不会合并不同锚点；非交互模式不写草稿", () => {
    const tui = fixture();
    const rpc = fixture("rpc");
    for (const id of ["first", "second"]) {
      tui.append({ id, type: "message", message: assistant });
      rpc.append({ id, type: "message", message: assistant });
      expect(tui.turn(id)?.entries?.[0]).toMatchObject({ data: { messageEntryId: id } });
      expect(rpc.turn(id)).toBeUndefined();
    }
  });

  it.each([100, 500, 1000])("已有 %i 个历史条目时，30 个新轮次只跟踪新增链接", (history) => {
    const { append, turn, readCount } = fixture();
    for (let n = 0; n < history; n++) append({ id: `history-${n}`, type: "message", message: assistant });
    append({ id: "warm", type: "message", message: assistant });
    expect(turn("warm")?.entries?.[0]).toMatchObject({ data: { messageEntryId: "warm" } });
    const before = readCount();
    for (let n = 0; n < 30; n++) {
      const id = `active-${n}`;
      append({ id, type: "message", message: assistant });
      const draft = turn(id)?.entries?.[0];
      if (!draft || draft.type !== "custom") throw new Error("新回应没有统计草稿");
      expect(draft.data).toMatchObject({ messageEntryId: id });
      append({ ...draft, id: `metrics-${n}` });
    }
    expect(readCount() - before).toBeLessThanOrEqual(90);
  });
});
