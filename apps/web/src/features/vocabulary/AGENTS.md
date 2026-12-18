# 生词本

现有入口在 js/storage.js、js/app/10-dictionary.js。这里是迁移目标，新实现通过 index.ts 暴露入口，迁移完成前保留旧调用方兼容。

保留多义项、词性、例句、默写方向和词义 ID。遇到版本冲突保留本地草稿，禁止无条件重发。

在仓库根目录执行 `node --test test/vocab-editor.test.js`。修改界面后从首页进入本模块，再切换到其他模块并返回，检查上述状态。
