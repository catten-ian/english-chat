# 写作

现有入口在 js/app/17-practice.js、js/app/43-beta-revisions.js。这里是迁移目标，新实现通过 index.ts 暴露入口，迁移完成前保留旧调用方兼容。

切换题目和模式时保留草稿、批改记录和历史版本。异步评分回写按提交 ID 匹配，不能替换用户正在编辑的作文。

在仓库根目录执行 `node --test test/async-tasks.test.js`。修改界面后从首页进入本模块，再切换到其他模块并返回，检查上述状态。
