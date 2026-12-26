# Anki 本地用户分片与水平扩展计划

## 目的

把当前 `sqlite-single-writer` 调度器演进为可运行多个调度器进程的本地
用户分片模式，同时保持网页入口、可信用户上下文、FSRS 参数和快照格式不变。
本计划只适用于本地 `anki` 分支；不授权云端部署或迁移。

## 选定方案

第一阶段采用固定数量的用户分片：

- 配置 `AI_EN_SCHEDULER_SHARD_ROOT` 和 `AI_EN_SCHEDULER_SHARD_COUNT`。
- 对经过校验的 `user_id` 做 SHA-256，使用前 64 位对分片数量取模。
- 每个分片是独立的 SQLite 文件，使用 WAL、事务和 SQLite 的跨进程锁。
- 任意调度器进程只在请求到达后打开目标分片；进程之间不共享 Python
  锁或连接。
- 同一个 `user_id` 在固定分片数量下始终命中同一个文件。改变数量会改变映射，
  必须通过离线迁移工具重新分片，不能热切换。

这不是跨主机共享文件系统方案。分片目录必须由同一台主机上的调度器进程共享，
或由具备 SQLite 锁语义的受支持存储提供；不得把活动中的 `.db` 文件复制到另一台
主机后同时写入。

## API 与兼容性

- `scheduler-json-v1`、FSRS 参数版本、`user_id + event_id` 幂等语义不变。
- HTTP 层继续从可信 `X-Scheduler-User` 读取用户，不接受请求体中的身份。
- `health` 新增 `shard_count`、`shard_hash`、`shard_root_configured`；只有所有
  分片验证通过后才报告 `storage_mode=sqlite-user-sharded` 和
  `scaling_status=horizontal-ready-user-sharding`。
- 未配置分片时继续报告 `sqlite-single-writer`，防止把旧模式误当作可扩展部署。

## 实施阶段与门禁

1. **路由器**：纯函数分片映射、路径安全校验、配置校验；测试同一用户稳定映射、
   不接受非法用户/数量、不同用户可落入不同分片。
2. **请求绑定**：HTTP handler 按用户取得分片服务；服务关闭时关闭所有已打开连接；
   单分片行为与现有 API 完全兼容。
3. **跨进程证据**：启动两个独立 HTTP 进程，指向同一 shard root；验证两个用户
   隔离、同一用户并发 answer、重复 `event_id` 只产生一条 revlog、过期 version
   返回冲突、进程重启后数据仍在。
4. **备份恢复**：逐分片备份、完整性检查、恢复前回滚副本和失败回滚；验证不会把
   一个用户的数据恢复到另一个分片。
5. **状态切换**：只有 1-4 全部通过，才修改 health 状态；任何未知模式都拒绝启动。

## 明确不做

- 不直接让 Anki Desktop/AnkiConnect 读取分片 SQLite。
- 不实现 AnkiWeb 私有 CRUD 或实时 Sync 协议。
- 不在本阶段迁移云端、不改公网反向代理、不复制真实用户 profile。
- 不在测试中递归终止 Node/Python；临时服务必须记录并清理精确 PID。

## 当前验收证据

在实现完成前，旧模式的测试只能证明单写者 SQLite 正确，不能证明水平扩展。
分片模式必须有独立的跨进程测试输出和端口/PID 清理记录，才能推进下一阶段。

## 当前实现进度

- 路由器已实现：`scheduler/sharding.py` 使用 SHA-256 前 64 位取模，拒绝非法
  用户、空根目录和越界分片数量。
- 请求绑定已实现：`ShardedSchedulerService` 按用户懒加载目标分片，health 报告
  分片数量、哈希算法和 `sqlite-user-sharded` 状态。
- 独立进程自动化证据已实现：`scheduler/test_sharded_process.py` 通过
  `subprocess.Popen` 启动两个独立 Python HTTP 服务进程，共享同一 shard root；验证
  用户隔离、跨进程并发重复 `event_id` 返回同一结果且只写一条 revlog、跨进程旧
  version 返回 409，以及停止后重启仍可读到卡片和复习记录。每个子进程按其
  `Popen` PID 终止，并断言对应监听端口已释放。当前完整调度器测试套件
  为 73 项；默认环境 68 项通过、5 项因可选依赖或临时 PostgreSQL 条件
  跳过，临时 PostgreSQL 环境下 73 项全通过。
- 并发验收曾发现答案幂等性存在进程竞态：事件查重原先发生在 SQLite 写事务之前，
  两个进程可能同时查无记录并导致后到请求收到 409。现将 `BEGIN IMMEDIATE` 前移，
  使事件查重、版本校验和状态写入处于同一 SQLite 事务中；真实双进程回归现已通过。
- 逐分片备份、校验和恢复门禁已通过临时目录演练；脚本的完整双进程生产演练以及
  云端迁移审查仍未完成，因此当前提交仍不能作为云端迁移批准。
- 已实现离线重分片命令：它只读旧分片，要求目标目录不存在，在临时目标树中复制
  全部业务表并完成完整性检查后原子发布；改变 shard count 不再需要手工复制数据库。
- Node 网关客户端已接受经过验证的 `horizontal-ready-user-sharding` health 状态，
  不会把本地分片服务误判为不兼容调度器。

备份工具：

```text
python -m scheduler.backup_cli backup-shards <shard-root> <backup-root> --count 2
python -m scheduler.backup_cli verify-shards <backup-root> --count 2
python -m scheduler.backup_cli restore-shards <backup-root> <target-root> --count 2 --rollback <rollback-root>
python -m scheduler.backup_cli reshard <old-root> <new-root> --source-count 2 --destination-count 3
```

本地测试已验证两个分片各生成一份 SQLite 备份，完整性检查通过，恢复后
`alice` 与 `bob` 仍只能看到各自的卡片。
重分片测试还验证了复习状态、`event_id` 幂等记录和旧版本答题重放保持不变，
并拒绝覆盖已有目标或发布不完整目标树。
