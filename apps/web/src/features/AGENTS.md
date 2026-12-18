# 网页功能目录

本目录按功能组织。index.ts 是公开入口，components 放视图，api 定义请求和数据类型，services 存放不依赖 DOM 的规则，store 持有状态，styles 管理局部样式，tests 保存回归测试。只创建实际使用的目录。

跨功能只依赖公开入口。共用学习模型由 packages/learning 维护。旧页面通过适配器传入鉴权请求，不在组件中读取令牌。离开页面时释放事件监听器、媒体和异步任务。
