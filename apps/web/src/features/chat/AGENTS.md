# 对话

现有入口在 js/app/04-chat-tree.js、js/app/05-chat-view.js、js/app/07-chat-actions.js。这里是迁移目标，新实现通过 index.ts 暴露入口，迁移完成前保留旧调用方兼容。

保留对话树、删除记录和流式取消逻辑。异步回复按账户、对话和消息 ID 定位。日志不得记录密钥和完整对话。

在仓库根目录执行 `node --test test/conversation-sync.test.js`。修改界面后从首页进入本模块，再切换到其他模块并返回，检查上述状态。
