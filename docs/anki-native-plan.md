# Anki 原生网页复习服务实施计划

## 目标与边界

把现有「浏览器 -> Node 后端 -> 本机 AnkiConnect」链路逐步改造成可多用户、可水平扩展的网页复习服务。当前阶段只在本地验证：现有应用服务继续作为前端/鉴权入口，新增一个本地调度服务；不向云端部署，不改生产服务器，不直接调用 AnkiWeb 私有接口。

标准 Anki 互通是导入/导出边界，不是在线运行时依赖。在线复习的唯一事实来源是调度服务自己的用户隔离数据；标准 Anki 通过 `.apkg` 或后续明确实现的同步适配器交换数据。

## 当前基线

- 前端 Anki 调用集中在 `js/app/06-anki.js`、`js/app/21-anki-tasks.js`、`js/app/22-web-review.js`。
- Node 服务通过 `POST /api/proxy/anki` 把请求转发到 `127.0.0.1:8765`，依赖运行中的 Anki + AnkiConnect。
- 应用已有 Node `node:sqlite`、WAL、用户鉴权、按用户 `user_data` 隔离和完整测试基线。
- 既有工作区存在未提交改动；实现必须在独立 Anki 工作树中进行，不能覆盖这些改动。

## 目标架构

```text
浏览器
  |
  v
应用入口 :8091  -- 鉴权、用户数据、卡片任务、反向代理
  |
  v
本地调度服务 :8092  -- 用户隔离 collection、FSRS 排程、复习事务、导入导出
  |
  +-- Node ts-fsrs worker（FSRS-7 计算）
  +-- scheduler.sqlite（WAL；cards/notes/decks/revlog/schema）
  +-- 每个 user_id 的逻辑命名空间
```

调度服务不接受浏览器直连；入口服务使用内部共享密钥或本机回环连接调用它，并在每个请求中明确传递已验证的 `user_id`。服务接口不接受客户端自报的用户身份。

## 分阶段交付

### Phase 0：隔离与决策冻结

1. 在独立 Anki 工作树中保存本计划和 ADR；目标分支名为 `anki`。当前工作树已正式切换到本地 `anki` 分支，主工作区未切换或覆盖。
2. FSRS 计算改由 Node `ts-fsrs` 6.0.1 的常驻 worker 提供，默认 FSRS-7；Python API/存储层继续负责事务、鉴权上下文和数据隔离，不重写持久层。
3. 当前 FSRS 默认参数集标识为 `ts-fsrs-6.0.1-fsrs-7-default-v1`。schema v2 增加 FSRS-7 fast stability、学习步状态和实际反应时间；旧卡到期日不变，缺少双稳定度历史的卡显式标记为近似迁移状态。更改参数集必须作为显式调度迁移。
4. 记录现有 Anki 模型、字段、牌组前缀和前端接口映射，作为兼容性基线。

验收：计划、ADR、接口草案和当前行为快照均可独立审阅；现有测试不因计划阶段改变。见 `docs/anki-native-adr.md`。

### Phase 1：调度核心与数据模型

1. 新建 `scheduler/` Python 包和本地启动命令，默认监听 `127.0.0.1:8092`。
2. 建立迁移版本和表：`decks`、`notes`、`cards`、`revlog`、`scheduler_events`；媒体引用（`media_refs`）在接入真实媒体上传/导出时再加入迁移，不能提前宣称已实现。所有业务主键包含 `user_id` 作用域，唯一约束不得跨用户复用。

当前 schema 已将 `user_id` 纳入 decks/notes/cards/revlog 的主键与外键关系，允许不同用户安全复用相同的外部 note/card 标识；当前尚未实现 `media_refs`。
3. 封装 FSRS 适配器：取到期卡、计算四档预览、提交答案、更新稳定性/难度/间隔/到期时间；排程计算与写入在同一事务内完成。
4. 为 `user_id + card_id` 加锁，使用数据库事务和幂等事件号防止重复提交；并发冲突返回可重试错误而不是覆盖新状态。
5. 为卡片内容和排程状态分离版本号，保存完整 revlog，支持审计和重放。

验收：核心单元测试覆盖新卡、学习中、复习中、遗忘、四档评分、跨日、时区、重复 answer、并发提交和事务回滚。当前测试已覆盖新卡、学习->复习->再学习序列、跨日到期边界、并发/幂等、版本冲突、时区规范化、跨用户同 ID 隔离、快照恢复幂等和固定 FSRS 向量；更长的参数矩阵仍属于后续扩展测试。

### Phase 2：本地 HTTP 调度 API

实现内部 API，第一版只包含：

- `GET /health`
- `GET /v1/decks`
- `POST /v1/cards/query-due`
- `POST /v1/cards/{card_id}/answer`
- `POST /v1/notes`
- `POST /v1/import`
- `POST /v1/export`

当前本地实现将导入拆成 `POST /v1/import/preview` 与 `POST /v1/import/commit`，导出使用 `GET /v1/export` 返回 `scheduler-json-v1` 快照；另有明确标注为 `native-anki-apkg-v1` 的 JSON-in-ZIP 迁移包边界。它不是官方 Anki `.apkg` 格式。

请求必须包含入口服务生成的用户上下文和请求幂等键。响应返回 `scheduler_version`、`data_version` 和排程结果，便于前端和迁移工具检测版本漂移。

验收：API 合约测试、未授权/跨用户访问测试、请求体上限、重放测试、并发压测和进程重启恢复测试通过。快照验证还要检查外键引用与 revlog event_id 唯一性；恢复冲突必须整笔回滚。

### Phase 3：入口服务适配

1. 新增 Node 调度客户端和配置项，保留现有 AnkiConnect 适配器作为显式兼容模式。
2. 将现有 Anki 任务队列改成后端可消费的卡片写入任务；失败任务可重试，不能标记为已同步。
3. 新增网页复习 API 适配：取到期卡、显示答案、四档提交、撤销/冲突提示。
4. 所有入口路由从鉴权上下文取得用户，不信任前端传来的 `user_id`。
5. 前端 `22-web-review.js` 使用适配器接口，UI 行为保持现有复习流程；设置页明确显示“网页调度服务”与“AnkiConnect”是两种模式。

当前已完成本地 Phase 3 的核心接入：`server/services/scheduler.js` 提供本地回环地址校验、超时、共享密钥和用户上下文封装；`server/routes/native-anki.js` 通过 Node 鉴权上下文代理牌组、建卡、到期卡、预览、答题和迁移操作。`server/services/scheduler-config.js` 仍要求显式本地 URL 与密钥，默认关闭，因此不会改变线上行为。

浏览器侧使用 `js/app/25-native-scheduler.js` 和设置页显式开关；`js/app/22-web-review.js` 在 native 模式下使用调度器的 due/preview/answer，默认仍是 AnkiConnect。

验收：现有 Anki 模式回归通过；调度模式可完成“生成卡片 -> 取到期卡 -> 答题 -> 再取到期卡”；两种模式不会混写同一状态。

### Phase 4：标准 Anki 交换

1. 已实现安全的 `native-anki-apkg-v1` 导出/导入边界，以及独立的 `anki-apkg-v1` 标准 collection 导出/导入（Basic note/card/deck/revlog 映射）。
2. 导入采用预览、冲突报告、显式提交三步；不得默默覆盖用户复习记录。
3. 研究官方 sync server 或 Anki collection 格式时单独做 ADR；在验证协议和授权前不写生产同步实现。
4. 导入导出增加媒体校验、大小限制、用户隔离和可恢复备份。

验收：当前阶段只要求自有 `scheduler-json-v1` 快照和明确标注的迁移包可恢复；官方 Anki 客户端互操作属于后续独立阶段，不能用当前 JSON-in-ZIP 包冒充完成。快照恢复验证唯一 review event，并在 revlog 唯一约束冲突时回滚 notes/cards/revlog/event 记录。

### Phase 5：本地双服务演练与迁移准备

1. 提供一个本地启动脚本，同时启动 `:8091` 和 `:8092`，并轮询两个 health 端点。
2. 用两个用户、多个浏览器会话做并发复习演练，验证隔离、锁、断线重试和重启恢复；进程级 HTTP 演练和本机 Chrome 真实浏览器流程均已完成。
3. 增加迁移检查清单：环境变量、数据库迁移、备份恢复、反向代理路径、内部密钥、限流、监控和回滚。详见 `docs/anki-local-migration-checklist.md`。
4. 只有本地演练和数据恢复演练通过后，才制定云端迁移变更；本阶段不触碰云端主机。

当前进展：调度器已提供 `scheduler.backup_database` / `verify_database` / `restore_database`、逐分片备份恢复和离线 `reshard` 工具，支持原子备份、完整性校验、恢复前回滚副本和无效源拒绝。调度器测试覆盖了状态与 revlog 恢复；Node 用户库仍需单独执行现有备份流程。双服务启动、健康检查、停止和端口释放已完成本地进程级演练；`scripts/verify-local-native-anki.ps1` 还会通过真实 Bearer 鉴权网关执行建卡、到期查询、四档预览、答题、幂等重放和第二用户隔离，并在清理后确认端口释放。2026-10-06 已用本机 Chrome 完成真实登录、启用本地 FSRS、建卡、网页复习、四档评分、刷新恢复；证据记录在 `docs/anki-browser-acceptance-blocker.md`。

已验证命令记录（临时端口和临时目录）：`powershell -NoProfile -ExecutionPolicy Bypass -File scripts/verify-local-native-anki.ps1 -AppPort 18931 -SchedulerPort 18932` 输出 `dual_e2e`，其中 `due_count=1`、四档评分齐全、`answer_replay_same=true`、`isolated_user_due_count=0`，并在停止后确认两个监听端口均为 `false`。该记录与浏览器验收记录互相独立，不能用 HTTP 结果替代浏览器证据。

另有调度器进程重启演练：服务重启后 `query-all` 返回原卡片，输出 `restart_recovery=ok cards=1 same=True`。

备份恢复 CLI 演练也已完成：备份和源校验均返回 `integrity=ok`、`tables=7`，恢复后回滚副本校验同样为 `ok`。快照恢复现为单事务操作，并以 `user_id + event_id` 幂等；恢复内容、卡片排程、revlog 和事件记录不会再出现半提交或重复 revlog。

## 关键技术决策

- 排程计算使用公开 Node `ts-fsrs` 6.0.1 的 FSRS-7 worker；Python `scheduler/` 继续负责用户隔离、事务和存储，避免把 Anki 桌面库或私有实现作为在线依赖。
- 调度服务拥有自己的规范化数据模型；不在请求处理中直接打开用户的 `.anki2`，避免 SQLite 锁、collection 版本和 Anki 私有 schema 绑死在线服务。
- 所有复习提交写 `revlog`，状态更新和事件去重在一个事务内完成。
- 水平扩展时使用共享 PostgreSQL/SQLite 替换层，或使用已实现的同主机用户分片路由；服务实例不在单一 SQLite 文件上共享唯一用户状态。未配置分片时仍通过 `storage_mode=sqlite-single-writer` 和 `scaling_status=migration-ready-not-horizontal` 明确标注为单写者；配置分片后 health 报告 `sqlite-user-sharded` 与 `horizontal-ready-user-sharding`。
- AnkiConnect 是兼容模式和迁移工具，不是多用户云端调度的基础设施。

## 暂不做的事情

- 不反向工程或直接依赖 AnkiWeb 私有接口。
- 不在云端安装 Anki Desktop。
- 不在第一阶段实现官方客户端的实时双向同步。
- 不把现有用户数据一次性迁移或覆盖；先做只读导入和可恢复备份。

## 完成门槛

以下证据全部具备后，才可把本地迁移阶段标记完成：

1. 两个本地服务可重复启动、健康检查和优雅停止。已完成进程级演练；health 还明确暴露当前单写者存储模式。
2. 多用户隔离、并发 answer、幂等重试、事务回滚均有自动化测试。当前
   Python 调度器套件为 73 项（默认环境 68 通过、5 个依赖条件跳过；
   临时 PostgreSQL 环境下 73 项全通过）；Node native/scheduler/API
   contract/app split 回归已通过。
3. FSRS 结果与选定参考版本的固定测试向量一致。固定向量测试当前覆盖新卡 Good、学习->复习->再学习序列和跨日到期边界。
4. 网页复习真实浏览器流程通过，且不依赖 Anki Desktop。
5. 官方 `.apkg` 导入导出通过官方 Anki 客户端互操作检查（后续阶段；当前 native 迁移包不满足此项）。本地 native 阶段不以此作为阻塞条件。
6. 迁移前备份、回滚和数据恢复演练有记录。

## 当前交付结论（历史记录：2026-10-06）

本地 native scheduler 的代码、接口、鉴权边界、用户隔离、FSRS 排程、
事务答题、幂等快照恢复、用户分片、跨服务冲突、逐分片备份恢复、离线重分片、双服务 HTTP 演练和本机 Chrome UI 演练均已完成。标准 `.apkg` 边界已实现但尚未用官方客户端做最终互操作确认。实现未部署到云端；跨主机存储、监控、容量和回滚仍属于迁移审查事项。

## 本地交接更新（2026-10-31）

本地交接手册已集中到 `docs/anki-local-operations.md`。一次新的临时
演练完成了两分片备份与校验、带回滚根的恢复，以及 2→3 离线重分片；
Alice 的一次复习和 revlog、Bob 的用户隔离均在恢复和重分片后保留，
临时目录已删除。该证据仍只适用于本地研发环境，不代表跨主机迁移批准。

## 项目执行规则（本地阶段）

本项目按“大项目”处理，后续每个阶段都必须先有可审阅的设计和验收项，
再实现代码；不得以一次性重构替代阶段门禁。当前规则如下：

1. **工作范围**：只修改 Anki 工作树中的代码、测试和文档；不上传、不重启、
   不修改任何云端服务器、生产数据库或公网反向代理。
2. **分支边界**：目标分支名为 `anki`，当前 Anki 工作树已在该分支上；不得改 ACL、强制写 ref 或覆盖主工作树。
3. **阶段顺序**：Phase 0 决策冻结 -> Phase 1 调度核心 -> Phase 2 内部 API
   -> Phase 3 网关/前端 -> Phase 4 交换格式 -> Phase 5 本地双服务演练；
   未通过当前阶段门禁，不进入云迁移设计或官方 Anki 互操作实现。
4. **证据要求**：每个阶段必须保留自动化测试、失败边界和可重复命令；
   HTTP/health 结果不能替代真实浏览器验收，项目自有 JSON-in-ZIP 不能冒充
   官方 `.apkg`。
5. **数据安全**：真实数据导入前必须完成备份、校验、恢复和回滚演练；任何
   用户身份只能来自已认证入口上下文，调度器不得信任浏览器自报的 `user_id`。

### 阶段状态矩阵

| 阶段 | 当前状态 | 证据/缺口 |
| --- | --- | --- |
| Phase 0 | 完成 | 计划、ADR、版本/时区/幂等规则已冻结；本地 `anki` ref 已创建 |
| Phase 1 | 完成待扩展 | FSRS、事务、隔离、并发、恢复测试通过；更长参数矩阵可后续增加 |
| Phase 2 | 完成 | 内部 API、鉴权、快照合约和官方包边界测试通过 |
| Phase 3 | 完成 | Node 网关和前端适配已接入；真实登录、建卡、复习、刷新已观察 |
| Phase 4 | 部分完成 | `scheduler-json-v1`、native 包和标准 collection 包可用；官方客户端最终互操作待验证 |
| Phase 5 | 完成 | 双服务、重启、备份恢复、HTTP 隔离和真实 Chrome 流程均已演练 |

### 下一次执行顺序

1. 在安装 Anki Desktop 的隔离 profile 中验证 `anki-apkg-v1` 的实际导入和导出。
2. 补齐本地迁移报告和可重复启动/恢复证据。
3. 另起官方 Anki 同步互操作阶段，不把它与
   native scheduler 阶段混合。
4. 最后才制定云端迁移方案：先替换单写者 SQLite 存储边界，再做数据库、
   分片、备份、监控和回滚设计。

## 本地阶段交付包（当前）

当前可交付内容限定为以下本地研发包：

- `scheduler/`：用户隔离的 FSRS 调度器、事务答题、revlog、快照和备份恢复。
- `server/services/scheduler.js` 与 `server/routes/native-anki.js`：Node 鉴权
  网关；调度器只接受本机可信调用，不直接暴露给浏览器。
- `scripts/run-local-native-anki.ps1`：交互式双服务启动脚本。
- `scripts/verify-local-native-anki.ps1`：临时端口/目录的可重复双服务与鉴权复习链路演练。
- `docs/anki-native-adr.md`、本计划、迁移清单和浏览器 blocker：记录边界、
  证据和未完成项。

该交付包不是云端部署包，也不是官方 Anki 同步实现。云迁移前必须重新审查
存储适配器、共享事务数据库或用户分片策略、内部认证、备份监控和回滚方案。
