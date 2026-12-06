# F2 候选独立审查交接

- 目标：独立检查 `@jackice/pi-message-metrics` 0.1.0 候选的记录、索引和 TUI 表面。依据 `dotfiles/docs/pi-conversation-execution-ux-implementation-plan-v1.2.md` §3、§5、§8–10，以及用户批准的 §5.2 裁决（真实追加失败的轮次可缺失；不回填）。[宿主门禁](h0/README.md) 已独立 PASS。
- 范围：`src/{index,metrics,renderer,config}.ts`、`tests/unit/`、`tests/pty/probe.py` 的候选模式、npm 包清单和说明。没有修改 Pi、pi-ui、其他功能、账号或生产配置。无直接 pi-tui 依赖，也不依赖内部 `entry_appended`。
- 摘要：`turn_end` 只追加自身的 UI-only custom 草稿，保留其他草稿及宿主 continue。以当前分支的公开叶子和父链接确认真实写入：常态只检查上次叶子以后的新段，切树或断链后必须重新建立索引。失败的草稿不计为已写入，不补记原助手。单行按优先级隐藏完整字段；无效或禁用记录不返回组件。
- `npm run typecheck && npm test && npm run build`：全部退出 0，2 个单测文件、11 例。反证：产品未安装时真实 PTY 得到 3 个 assistant、0 个 stats，`--candidate` 断言失败。
- `npm pack --dry-run --json` / `npm pack --json --pack-destination "$PACK"`：退出 0，8 文件，有 `dist/index.js`，无测试或证据。候选 SHA-256 `73233fd2e5fa9eddc175a47bb7068e60d2661fe45a5ec9d3ac3091fcbe0124ad`，离线安装 Pi 1.8.0 和 pi-ui 0.10.2 于独立前缀后验收。
- 从本仓库运行 `python3 -u tests/pty/probe.py --install "$INSTALL" --candidate "$INSTALL/node_modules/@jackice/pi-message-metrics/dist/index.js" --out docs/evidence/conversation-ux/pty --long --resume-perf`：退出 0。两种 handler 顺序、context/tools 等价、同 ID 去重、80/8 列行差、禁用/未安装、`/tree`、压缩与 error/abort、真实 EISDIR 缺失不补写均过。100/500/1000 历史消息各 30 个热样本，P95 开关差值 0.273 / 0.372 / 0.487 ms；增量访问次数另由单元测试断言。1000 条历史加 500 条统计的重启以 5 轮预热、30 轮交错取样，开启/关闭 P95 466.6/462.2 ms，RSS 中位数 235344/235536 KiB；不追加记录，不调用模型。见 [report.json](pty/report.json)，SHA-256 `c5d9fe64f2df0d74fcecd92e337dfedd14d2b97d5a2d644a66455fafcd684e68`。
- `npm ci --offline --no-audit --no-fund --ignore-scripts` 以及其后的 typecheck、11 例、build 复验退出 0。锁 SHA-256 `bb27cd28894572a30c4f49773017675129734e45706670ea85efc847ca85e7e2`。另将同一 F2 tarball 和 F1 的本地候选同时安装于临时 npm 前缀，使用 Pi 1.8.0 / 120×42 本地 faux 工具用例：整轮冻结 3s，恰好 3 条按助手 ID 匹配的统计及 3 次模型请求。该用例不代表全生态联合验收。
- 未宣称发布。请审查锚点与失效恢复、分支污染、数据合法性、宽度与未来兼容、是否有任何额外模型上下文或主请求。全生态、未经测试宿主版本与发布验收不在此交接范围。

## 独立审查

- `MetricsSpecReview`：**PASS**，覆盖锚点、草稿顺序、获批的写失败规则、历史显示、数据与 F2-LONG。Reviewer 所述 RSS 缺口已由以上 70 次候选重启样本补测；仓库名尾部 `-` 为用户提供的实际远端，保留。
- `MetricsQualityReview`：**PASS**，无发现；复核了分支增量索引、真实写失败不误确认、无效记录、类型和依赖。两项均不替代全栈发布门禁。
