# 游戏

现有入口在 js/app/15-modes.js、js/world-game.js、game/。这里是迁移目标，新实现通过 index.ts 暴露入口，迁移完成前保留旧调用方兼容。

主站负责路由和返回路径，游戏负责章节、存档和渲染。预取仅限入口，离开时停止无用的动画帧和媒体播放。

在仓库根目录执行 `node --test test/world-game-navigation.test.js`。修改界面后从首页进入本模块，再切换到其他模块并返回，检查上述状态。
