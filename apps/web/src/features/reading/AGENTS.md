# 阅读

现有入口在 js/app/16-reading.js、js/app/26-game-reading.js、js/app/28-reading-exports.js。这里是迁移目标，新实现通过 index.ts 暴露入口，迁移完成前保留旧调用方兼容。

文章语言检测已迁入 services/language.mjs，api/language.ts 与 ReadingFeature 是同步兼容边界。保持原有英文字符与中日韩基本汉字计数规则；遇到边界改变先补纯函数测试。

保留原文、出处、题号和导出映射。切换文章时忽略旧请求，未评分的阅读行为不记为答对。

在仓库根目录执行 `node --test test/reading-sources.test.js apps/web/src/features/reading/tests/*.test.js`。修改界面后从首页进入本模块，再切换到其他模块并返回，检查上述状态。
