# F2 H0（Pi 1.8.0）— BLOCKED

计划：`dotfiles/docs/pi-conversation-execution-ux-implementation-plan-v1.2.md` §3、§5，尤其 F2-DRAFTS / F2-ROWS。这里只包含测试扩展、PTY driver 和证据；未实现、发布或推送 F2。严格门禁阻断项是**真实追加失败后没有重投原 assistant ID**，不是正常 boundary 路径或 UI 间距错误。

用户随后批准 §5.2 裁决：真实写失败可缺少统计，不补写原助手，后续轮只处理自身的 ID。原始 `BLOCKED` 字样保留为旧门禁的实测结论，不表示新门禁仍要求原位恢复；本文件不是候选验收记录。

## 复现

从本仓库执行（Python 3.10+、tmux、Node、已隔离安装的 Pi 1.8.0；不访问外部 provider）：

```sh
out=docs/evidence/conversation-ux/h0
python3 tests/pty/probe.py --install "$HOME/.local/share/pi-h0/pi-1.8.0" --out "$out" > "$out/probe-output.txt" 2>&1
status=$?
printf '%s\n' "$status" > "$out/probe-exit.txt"
cat "$out/probe-output.txt"
```

退出 0 指断言验证了这里报告的现象，包括阻断复现，不表示 H0 通过。`report.json` 记录实际 CLI/runtime/安装锁文件 SHA-256、各 Pi 进程退出码与几何。每个场景目录有（如产生）去路径标识的 `raw.ansi`、解码后的 `*.screen`、`events.jsonl`、session JSONL 与退出码。ANSI 是程序输出；不要直接把它回放到交互终端。每个场景在独立临时 agent dir、同一个合成项目目录和独立真实 tmux PTY 中运行；去掉子进程的 TMUX 环境变量以避免探测警告覆盖 8 列画面，未替换 Pi 渲染。默认未注入故障；只有 `disk-failure` 使用 `NODE_OPTIONS=--require=.../fail-append.cjs`。PTY 键盘发出真实 Escape、`/tree`、方向键；不调用私有 AgentSession API。

宿主基线：Node `v25.9.0`、tmux `3.8`，npm 装载 `@earendil-works/pi-coding-agent@1.8.0`，同一 `$HOME/.local/share/pi-h0/pi-1.8.0/node_modules/@earendil-works/` 下解析 coding-agent/ai/tui 的 `dist/index.js`，TUI 为 1.8.0。没有使用 pi-ui 或其他产品扩展、真实账号或模型。新本地仓库为未提交的探针工作树；宿主是 npm 安装快照，不将其伪报为 Git checkout。

## 评审索引

| 证据目录 | 结论 |
|---|---|
| `base`、`other-first`、`metrics-first` | 两个协作 handler 在两种加载顺序都保留上游草稿及已有相对顺序；另一 handler 的 `continue: true` 在可续跑的 turn 最终生效。原 JSONL 助手、工具结果先于统计条目，parent 链完整，TUI 每轮恰好一条且工具结果先于对应统计。每组 3 个 provider 请求；仅归一化消息时间、耗时、响应 ID 和 faux 注册实例 ID，完整 `TranscriptContext`（含 system 中的 toolsAdded）及 active tool 名单与无统计基线相同。续跑锚点由对方的 `custom_message` 提供，统计是独立的 `custom`。 |
| `duplicate`、`repeat` | 已有同类型同 ID 的有效草稿和同一 handler 重复参与同一边界，均不重复写入；不是宿主跨 commit 重投。 |
| `replacement-control` | 不合并草稿的恶意/错误后置 handler 能覆盖先前的统计草稿；continuation 仍由它设定。这是 Pi 的完整数组替换语义，不承诺兼容覆盖式第三方扩展。 |
| `invalid-preview`、`repair` | 无效 context edit 导致真实宿主拒绝 pending drafts；不修复时原 turn 无 stats。同一次 boundary 内的后置 handler 移除无效草稿并对同 ID 再构造有效 draft，能在正常 commit 一次写入。这是 commit 前 preview 重试，不算实际磁盘失败后重试。 |
| `error`、`abort` | 模拟 provider error 与真实 Escape abort 均持久化一条 assistant，`message_end` 先于 assistant 持久化，随后真实 `turn_end` 拿到已持久化 ID，再 `agent_settled`；这两个 fixture 的 `message_end` 和 `turn_end` 的助手引用相同。未外推到其他重试/中断来源。 |
| `rows-*`、`tree` | 80 列有效记录相对禁用增加 2 行（空白 + 单行）；8 列增加 1 行（仅宿主空白，无溢出）；组件独立调用 `render(0)` 返回空数组。未知 schema、损坏记录、禁用和未加载都不产生对应行或空白。纯结构 renderer（`render`/`invalidate`）只用公开 `registerEntryRenderer` 和 `theme`。真正重启后通过 `/tree` 切到最终 assistant（在其 metrics 之前），仍看到答案但少一条统计；返回真正 metrics 节点恢复显示，无新增 JSONL entry、无 provider 调用。 |
| `disk-failure` | **严格 F2-DRAFTS BLOCKED**。只对第一个 metrics append 定向调用 OS 向目录写入，得到真实 `EISDIR`；助手 A 已落盘但草稿未落盘，Pi 新建不同 ID 的 error assistant B 并只为 B 发出失败 boundary；再次提交后 C 正常写入。A 始终无统计，未被重新投递，JSONL 无悬空 parent；B、C 的统计都准确使用各自 ID，未错误补写 A。 |

公开确认路径：`agent_settled` 后只用 `ctx.sessionManager.getLeafId()` 和有限 `getEntry(id).parentId` 遍历，可在已提交的正常分支上确认最新记录 ID，并与磁盘 JSONL 对照。Pi 1.8.0 的 `entry_appended` 属于内部 AgentSession 订阅，不是 `ExtensionAPI.on` 公开事件。公开读取确认不等价于可以让宿主重投 A；不使用定时器、内部订阅或直接补写绕过门禁。

范围外：未做其他真实 provider、Pi 1.7.0、发布包或产品级长会话索引/性能验收。没有测试所有失败来源、真实磁盘故障恢复策略或上游以外的回填方案。候选实现仍须独立复核 H0 并重新验证批准后的落盘失败和治理规则。

## 修订版独立门禁

`MetricsGateReview`：**PASS**。确认两种加载顺序、模型上下文无污染、真实行差、分支和 §5.2 的真实写失败行为。评审发现旧 `report.json` 末尾的字面换行符破坏 JSON 解析；已用真实 PTY 探针重生成，`probe-exit.txt` 为 `0`，`json.load` 校验 `matrix_assertions_passed: true`。
