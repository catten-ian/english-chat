# AI 英语学习平台

## 工作方式

- 使用中文说明改动、验证结果及尚未完成的部分。先检查工作树，保留用户已有改动。
- 本地生成或编辑 AI 位图默认使用 aihub8-imagegen，用户另选工具时遵从其选择。
- 阅读最接近改动位置的模块说明。修改旧版 js/app 下的切片时，按功能参照 apps/web/src/features 对应目录的 AGENTS.md。

## 架构

新网页功能按领域放在 apps/web/src/features，采用 Vue 3、TypeScript、Pinia 和 Vite。保留 js/app 原有加载顺序和外部调用，分批替换。卡片浏览器是首个迁移模块。调度器在 services/scheduler，记忆计算在 packages/fsrs，学习证据在 packages/learning。主站现有接口保留在 server。

## 版本与数据

codex/dev → codex/beta → main 分别对应 Dev、Beta、Stable。通过同一提交逐级发布，配置控制差异。热修复需回流上游。禁止手工复制版本目录、强制覆盖分支或自动推送。

三版共用真实账户、学习记录、卡片库和排期。改动接口先兼容旧客户端。测试用临时库，迁移先演练备份和回滚。未经授权不改线上数据、不部署。不要提交密钥、数据库、音频输出或部署暂存目录。

## 验证

根目录执行 `pnpm install --frozen-lockfile` 和 `pnpm run verify`。页面交互需在桌面和手机尺寸下验证。涉及调度或同步时覆盖重试、冲突、切换账户和旧数据，说明未验证的路径。
