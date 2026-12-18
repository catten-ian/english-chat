# 听说与全真模拟

现有入口在 speaking-exam.html、js/app/46-speaking.js、js/speaking-full-exam.js。这里是迁移目标，新实现通过 index.ts 暴露入口，迁移完成前保留旧调用方兼容。

保护考试倒计时、录音权限、回放和成绩留存。切换模块要释放麦克风，预加载不能开始计时或录音。

在仓库根目录执行 `node --test test/speaking-exam.test.js`。修改界面后从首页进入本模块，再切换到其他模块并返回，检查上述状态。
