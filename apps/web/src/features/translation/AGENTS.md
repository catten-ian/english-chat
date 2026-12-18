# 翻译

现有入口在 js/app/17-practice.js、js/app/33-translation-stats.js。这里是迁移目标，新实现通过 index.ts 暴露入口，迁移完成前保留旧调用方兼容。

翻译历史的归一化、题目去重、分类标题和统计键已迁入 services/history.mjs；api/history.ts 与 TranslationFeature 是旧入口的同步兼容边界。添加新规则时先扩展纯函数并覆盖本目录 tests，再接入统计恢复流程。

按题目及来源恢复草稿、历史和最高分。批量渲染复用同一份统计快照，保留同题去重和未答题筛选。

在仓库根目录执行 `node --test test/translation-history-stats.test.js apps/web/src/features/translation/tests/*.test.js`。修改界面后从首页进入本模块，再切换到其他模块并返回，检查上述状态。
