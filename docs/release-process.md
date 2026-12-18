# 版本发布与回滚

用户说“版本往前晋升一次”时，以同一轮发布开始前的线上版本为来源，同时完成以下三项。

| 发布前线上来源 | 目标渠道 | 目标 Git 分支 |
| --- | --- | --- |
| beta | dev | codex/dev |
| dev | stable | main |
| stable | old | codex/old |

beta 继续承担新改动集成。晋升完成后，需要单独发布新版 beta 时，另写一条发布记录。

## 发布准备

1. 检查所有工作树、分支与 stash，保存未提交代码。整理有用改动，冲突按功能核对。生成文件、凭证、用户数据、录音和部署暂存内容排除出 Git。
2. 读取线上实际服务目录、端口、Caddy 路由与依赖。保存渠道代码清单和哈希，确认 `.env` 与共享数据位置。
3. 以线上实际代码建立 Git 来源提交与发布前标签。如果线上代码与本地存在分歧，先审查差异并明确合并结果。
4. 运行 `pnpm install --frozen-lockfile`、`pnpm run verify`。游戏依赖单独安装后运行其检查和构建。检查涉及的桌面、手机操作。
5. 为每个目标生成 Git 发布提交。提交以目标现有提交为父提交，保留来源代码的追溯关系。通过快进更新渠道分支，禁止强推。推送对应分支和发布标签。

## 服务器发布

`scripts/channel-release.py` 在 Linux 服务器执行。默认输出计划，加 `--apply` 执行。通过文件锁避免并发发布。所有源版本在首个变更前冻结，按 old、stable、dev 的顺序安装。

元数据文件按目标渠道填写实际部署 Git 提交与面向用户的发布说明。示例中的提交需换成已推送的真实提交。

```json
{
  "dev": {"commit": "<40位Git提交>", "note": "晋升发布前线上 beta。列出用户可感知的变化。"},
  "stable": {"commit": "<40位Git提交>", "note": "晋升发布前线上 dev。列出用户可感知的变化。"},
  "old": {"commit": "<40位Git提交>", "note": "归档发布前线上 stable，可用于回滚。"}
}
```

```sh
python3 scripts/channel-release.py promote --id 2026.12.19-promotion --metadata /tmp/release-metadata.json
python3 scripts/channel-release.py promote --id 2026.12.19-promotion --metadata /tmp/release-metadata.json --apply
```

发布 ID 每次唯一。快照保存在 `/var/lib/ai-english/releases/<ID>/`。运行依赖与隐藏的 pnpm 目录一并保存。安装仅处理脚本明确列出的应用目录和入口文件。渠道 `.env`、账户数据库、共享学习记录由原部署配置继续提供。

old 的版本索引位于 `/var/lib/ai-english/old-releases/index.json`，按晋升顺序排列，最多保留最近三份。部署事务快照与用户指定的备份独立保存。

## beta 集成发布

在发布存储目录下建立候选包，以当前线上 beta 快照为底，应用已审查的 Git 差异与重建的前端产物。列出新增、修改、删除文件并核对哈希。禁止把某个旧工作树的全目录直接覆盖线上。

```sh
python3 scripts/channel-release.py deploy-beta --id 2026.12.19-beta-integration \
  --source /var/lib/ai-english/releases/2026.12.19-candidate/beta \
  --metadata /tmp/beta-metadata.json --apply
```

`beta-metadata.json` 使用 `beta` 键。发布前独立保存当前线上 beta，安装失败会恢复代码与发布记录。需要回滚时使用明确快照，并给出对应 Git 提交和回滚说明。

```sh
python3 scripts/channel-release.py rollback --id 2026.12.19-beta-rollback \
  --channel beta --source-channel beta \
  --source /var/lib/ai-english/releases/2026.12.19-beta-integration/beta \
  --metadata /tmp/rollback-metadata.json --apply
```

## 版本发布信息

每个渠道应用根目录分别写入 `release.json` 与 `release-history.json`。共享 `DATA_DIR` 下的历史文件只作为旧版兼容来源，避免三个渠道读到同一条发布信息。

记录包含版本号、渠道、发布时间、发布或回滚动作、当前状态、来源、Git 提交、发布说明、来源快照与回滚快照。后台“版本发布与回滚”展示当前版本、历史、说明和提交。历史中只有最新生效记录标为 active，旧记录标为 superseded。

发布说明写明实际内容、验证结果和已知限制。晋升说明写清楚使用发布前哪个渠道，beta 集成说明列出合入功能。禁止只写“更新代码”。

## 发布验收

- 检查四个 systemd 服务的持续运行状态、重启次数、端口与运行依赖。
- 检查公网入口、API、静态文件、媒体与游戏挂载路径，核对内容哈希与 HTML 缓存指纹。
- 通过实际页面验证登录后入口、相关交互和后台版本信息。检查桌面与手机尺寸。
- 核对目标 Git 分支、标签和线上记录。确认 old 索引最多三份且顺序正确。
- 自动健康检查失败会恢复本轮已修改的渠道。验收发现问题时，用明确快照回滚并记录原因。
