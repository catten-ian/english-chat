# 学习平台开发与版本发布

## 本地启动

使用 Node 24 和 pnpm 11.25。根目录执行 `pnpm install --frozen-lockfile`、`pnpm --filter @english/web build` 和 `pnpm start`。新版卡片浏览器由 Vite 输出到 js/cards，发布包要包含该目录。独立打开浏览器时才下载 Vue 和 Pinia。浏览器测试先运行 `pnpm --filter @english/web exec playwright install chromium` 或设置 CHROME_PATH 指向已安装的 Chrome，再运行 `pnpm --filter @english/web e2e`。

在独立终端设置 SCHEDULER_DATA_DIR 指向本地测试目录，并设置 AI_EN_SCHEDULER_SECRET。执行 `pnpm --filter @english/scheduler start`。默认只监听 127.0.0.1 的 8092 端口，SCHEDULER_PORT 可调整。主站使用同一密钥和 AI_EN_SCHEDULER_URL 连接。全新目录会建立四个 SQLite 分片。已有目录必须为 v2，且分片数和 SCHEDULER_SHARDS 一致。

## 发布

- Dev 对应 codex/dev，Beta 对应 codex/beta，Stable 对应 main。执行 `pnpm run release:status` 查看本地分支差异。先把下游独有提交合回开发分支，再逐级快进，保留各版本部署的提交号。现存的 anki 分支保留迁移历史。
- 三版使用相同账户、主库、分片和调度服务。入口路径、可用功能、静态目录随发布配置决定。先上线向后兼容的接口，再放开依赖新接口的界面。用 `pnpm run verify` 检查候选提交，CI 只运行检查。
- 构建网页后运行 `npm --prefix game run build -- --base ./`。干净的候选提交可用 `node scripts/package-learning-release.cjs <仓库外路径.tar.gz>` 创建同一份发布包，终端会输出提交号和 SHA-256。先解包到独立目录，运行 `npm ci --omit=dev --ignore-scripts` 并使用临时数据库检查依赖；复制前备份实际覆盖文件。部署包不包含账密、数据库或 npm 安装目录，也不会删除线上已有文件。
- 现有 SQLite v2 上会新增 learning_events 表和索引。先在备份副本上校验卡片数、revlog、最近到期时间和幂等重试，再切换唯一的调度写入服务。旧版可忽略新增表。回滚时停新进程并切回原服务，保留新增数据。
- Node 服务支持创建、查询、编辑、间隔预览、评分、估时和学习证据。调度器通过 `SCHEDULER_TRANSFER_URL` 向本机的 APKG 和 JSON 快照兼容服务转发请求，两个服务使用相同密钥和分片。兼容服务使用 FSRS-7 时代的旧代码副本，应用 `services/scheduler/legacy-transfer-compat.patch` 后可回存同一笔记的多张卡。精确保留排期和学习状态时使用 JSON 快照，Anki 通用 APKG 转换仍受模板和媒体兼容范围限制。
- 静态首页在服务进程中缓存，资源变化需要随发布重启。生产客户端按实际内容指纹长期缓存，未匹配资源通过 ETag 校验。生词与薄弱点采用 If-Match 检查，旧客户端仍能无条件写入，应同步更新三个入口。

## 卡片编辑

打开学习中心的“浏览卡片”，选择一张笔记。每个字段右上角的 HTML 按钮或 Ctrl+Shift+X 可以切换可视编辑和源码，Ctrl+S 保存。源码下方实时预览常见文本格式和简单表格。遇到脚本、事件、嵌入内容或不支持的标记时，可视区只读，仍可在源码中修改。保存保留原始 HTML。导出给外部客户端前应检查不受信任的源码。

“预览卡片”支持正面与背面翻转，可使用未保存的草稿，不会提交评分或改变排期。预览采用网页支持的字段与样式，不执行原 Anki 模板脚本。

同一笔记生成的多张卡片共用字段和标签，保留各自的复习排期。新版评分记录保留作答时的标签。缺少标签快照的旧记录使用笔记现有标签统计。编辑有冲突时，先复制草稿再重新加载。

## 模块边界

旧功能入口与测试写在 apps/web/src/features 各模块的 AGENTS.md。卡片浏览器已迁入 fsrs，复习会话由 js/review-shell.js 和原 js/app 适配。后续按功能替换，保留跨版本数据格式。PostgreSQL 和主站全量 TypeScript 改造仍属后续阶段。

学习证据按用户和概念聚合。复习记录继承笔记上的 concept、scenario 和 ability 标签。新生成的选择题对应识别，填空和纠错对应输出。旧卡缺标签时不推测能力。翻译题库以 translation:分类:题号 标识整题，满分记为完全答对。只有明确关联此概念的笔记才合并统计。复习时长从题目展示到提交答案或翻面，剔除后台和浏览卡片的时间。最近 200 条有效实测用于估时，缺少数据时每次 30 秒，新卡默认按三次作答。
