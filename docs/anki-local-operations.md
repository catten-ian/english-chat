# Anki 本地调度器运维交接手册

本文只适用于 `anki` 分支的本地研发环境。它不是云端部署说明，也不
授权把调度器暴露到公网。公网迁移前必须重新审核存储、网络、密钥、
监控和回滚方案。

## 拓扑和模式

```text
浏览器 -> Node 网关 :8091 -> Python 调度器 :8092 -> 本地存储
                                      └-> Node ts-fsrs FSRS-7 worker
```

Node 是唯一的浏览器入口。调度器默认只监听 `127.0.0.1`，业务请求必须
同时带有 Node 注入的 `X-Scheduler-Secret` 和 `X-Scheduler-User`。浏览器
不能自行选择调度器用户上下文。

本地存储有三种明确模式：

- `sqlite-single-writer`：单个 SQLite 文件，只允许一个调度器写入。
- `sqlite-user-sharded`：同一台主机上的固定 SQLite 用户分片；健康状态
  为 `horizontal-ready-user-sharding`。改变分片数前必须停写并离线
  `reshard`，不能把活动 SQLite 文件复制到另一台主机并同时写入。
- `postgresql-shared`：临时或受控的共享 PostgreSQL；健康状态为
  `horizontal-ready-shared-postgresql`。连接池默认上限为 12，可由
  `AI_EN_SCHEDULER_PG_POOL_MAX` 调整，但这不是容量承诺。

## 启动和停止

交互式本地启动：

```powershell
.\scripts\run-local-native-anki.ps1 `
  -AppPort 8091 -SchedulerPort 8092 `
  -SchedulerSecret $env:AI_EN_SCHEDULER_SECRET
```

脚本启动前会保存并在退出后恢复它修改的进程环境变量；调度器主机被
强制设为 `127.0.0.1`。按 `Ctrl+C` 停止，脚本只回收自己记录的网关和
调度器 PID，并确认端口释放。

可重复的临时演练使用：

```powershell
.\scripts\verify-local-native-anki.ps1 -AppPort 19984 -SchedulerPort 19985 -ShardCount 2
```

该演练会创建临时数据目录，执行登录、建卡、到期查询、四档评分预览、
答题、幂等重放和第二用户隔离检查，然后停止精确 PID、确认端口释放并
删除临时目录。它会清除继承的 PostgreSQL/libpq、外部 API、代理、同步和
备份路径变量，结束后恢复调用方环境。

FSRS-7 由 Python 调度器托管的常驻 Node worker 负责计算；启动脚本只把
仓库根目录放入 `PYTHONPATH`，不能让被忽略的旧 `scheduler_runtime/fsrs`
副本遮蔽已跟踪的调度器源码。

启动后先检查：

```powershell
Invoke-WebRequest http://127.0.0.1:8092/health
Invoke-WebRequest http://127.0.0.1:8091/api/health
```

调度器健康结果必须与配置一致。单写 SQLite 必须报告
`sqlite-single-writer`；分片或 PostgreSQL 模式必须同时报告对应的
`horizontal-ready-*` 状态。健康检查通过不等于浏览器验收通过，浏览器
证据见 `docs/anki-browser-acceptance-blocker.md`。

## 备份、恢复和回滚

停掉所有调度器写入后再做文件级操作。单库使用：

```powershell
python -m scheduler.backup_cli backup data/scheduler.db data/backups/scheduler.db
python -m scheduler.backup_cli verify data/backups/scheduler.db
python -m scheduler.backup_cli restore data/backups/scheduler.db data/scheduler.db `
  --rollback data/backups/pre-restore.db
```

分片使用：

```powershell
python -m scheduler.backup_cli backup-shards data/scheduler-shards data/backups/shards --count 2
python -m scheduler.backup_cli verify-shards data/backups/shards --count 2
python -m scheduler.backup_cli restore-shards data/backups/shards data/scheduler-shards `
  --count 2 --rollback data/backups/pre-restore-shards
```

校验失败的源、缺失分片、摘要不匹配或恢复中途失败都必须阻止发布；恢复
代码会保留回滚副本并采用临时文件原子替换。恢复后重新启动调度器并检查
健康状态、用户卡片、复习状态、revlog 和同一 `event_id` 的重放结果。

改变分片数时：

```powershell
python -m scheduler.backup_cli reshard data/scheduler-shards `
  data/scheduler-shards-v3 --source-count 2 --destination-count 3
```

目标目录必须不存在；源目录只读，发布在所有目标分片完整性检查通过后
才发生。失败时只删除临时目标树，不修改源分片。

## 监控和故障处理

调度器 `/health` 是本地进程探针，至少记录 `data_version`、
`fsrs_parameters_version`、`storage_mode`、`scaling_status` 和分片元数据。
Node `/api/health` 只表示网关和外部密钥状态，不能代替调度器健康检查。

Node 请求调度器的默认超时为 5 秒，并将网络失败、超时和非预期协议转换
为明确错误。调度器不可用时不要自动切换到另一份 SQLite；先停止写入、
保留日志和备份，再按恢复步骤处理。日志默认写入临时或指定数据目录的
`logs/server.log`，测试环境可设 `AI_EN_LOG_TO_FILE=0` 只保留控制台。

## 迁移前边界

本地阶段只交付调度器代码、测试、快照/备份工具和标准 `.apkg` Basic
子集互操作。官方 Anki Desktop GUI 最终导入导出仍是单独门禁；当前已
有官方 Python 库往返证据，但不能把它写成 GUI 已通过。

云端迁移必须另行准备：共享 PostgreSQL 或经过验证的分片存储、内部密钥
分发、反向代理路径、容量压测、监控告警、备份保留和可回滚切换。未完成
这些审查前，不得把本地 `horizontal-ready-*` 状态当成跨主机生产批准。

## 本地证据索引

- 双服务和真实网页复习：`docs/anki-browser-acceptance-blocker.md`。
- 阶段门禁和测试记录：`docs/anki-project-plan.md`、`docs/anki-native-plan.md`。
- 官方包边界：`docs/anki-official-apkg.md`。
- 可执行分片备份和重分片命令：`scheduler/README.md`。
