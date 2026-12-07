import { join } from "node:path";
import { getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { loadMetricsConfig } from "./config.js";
import { collectMetrics, decodeMetrics, METRICS_TYPE } from "./metrics.js";
import { createMetricsComponent } from "./renderer.js";

type Session = ExtensionContext["sessionManager"];

class BranchIndex {
  readonly entries = new Set<string>();
  readonly recorded = new Set<string>();
  private tip: string | null = null;

  sync(session: Session): boolean {
    const leaf = session.getLeafId();
    if (this.advance(session, leaf)) return true;
    this.clear();
    if (this.advance(session, leaf)) return true;
    this.clear();
    return false;
  }

  clear(): void {
    this.entries.clear();
    this.recorded.clear();
    this.tip = null;
  }

  private advance(session: Session, leaf: string | null): boolean {
    // 正常追加仅遍历新叶子到上一次索引叶子；没有连到旧叶子时丢弃旧分支索引。
    for (let id = leaf; id !== this.tip;) {
      if (id === null || this.entries.has(id)) return false;
      const entry = session.getEntry(id);
      if (!entry) return false;
      this.entries.add(id);
      if (entry.type === "custom" && entry.customType === METRICS_TYPE) {
        const record = decodeMetrics(entry.data);
        if (record) this.recorded.add(record.messageEntryId);
      }
      id = entry.parentId;
    }
    this.tip = leaf;
    return true;
  }
}

export default function (pi: ExtensionAPI): void {
  const config = loadMetricsConfig(join(getAgentDir(), "pi-message-metrics.json"));
  pi.registerEntryRenderer(METRICS_TYPE, (entry, _options, theme) => {
    // 自定义条目的宿主容器不代加 outputPad；重建时现读设置即可跟随 /settings 变更。
    const outputPad = pi.getSettings().outputPad === 0 ? 0 : 1;
    return createMetricsComponent(entry.data, config, (text) => theme.fg("dim", text), outputPad);
  });
  if (!config.enabled) return;

  const index = new BranchIndex();
  let session: Session | undefined;
  pi.on("session_start", (_event, ctx) => {
    index.clear();
    session = ctx.mode === "tui" ? ctx.sessionManager : undefined;
  });
  pi.on("session_tree", (_event, ctx) => {
    if (session && ctx.sessionManager === session) index.clear();
  });
  pi.on("session_shutdown", () => {
    session = undefined;
    index.clear();
  });
  pi.on("turn_end", (event, ctx) => {
    const anchor = event.messageEntryId;
    if (!session || ctx.mode !== "tui" || ctx.sessionManager !== session || !anchor || event.message.role !== "assistant") return;
    if (event.entries.some((draft) => draft.type === "custom" && draft.customType === METRICS_TYPE &&
      decodeMetrics(draft.data)?.messageEntryId === anchor)) return;
    if (!index.sync(session) || !index.entries.has(anchor) || index.recorded.has(anchor)) return;
    const entry = session.getEntry(anchor);
    if (entry?.type !== "message" || entry.message.role !== "assistant") return;
    return {
      entries: [...event.entries, { type: "custom", customType: METRICS_TYPE, data: collectMetrics(anchor, event.message) }],
    };
  });
}
