# 全真模拟本地独立验收

Chrome / Playwright 在 `http://127.0.0.1:18150/speaking-exam.html?version=beta` 运行 2027 卷。登录和评分接口使用隔离测试响应，页面加载实际 HTML、CSS、视频、图片及音频。为降低逐态截图耗时，自动化加速了试音／个别播放环节。

## 七个视口

每行的四张截图来自实际浏览器操作。听力为 Section A 放音，口语为 II-Section A 第 1 题录音。七个视口均确认无文档横向溢出、试音正文无内部滚动、右下双滑块上下排列且默认 75%、正式口语时试音滑块隐藏。

| 视口 | 选卷 | 录放音测试 | 听力放音 | 正式口语录音 |
| --- | --- | --- | --- | --- |
| 1440×900 | [选卷](D:/temp/exam-independent-faults/formal-setup-1440x900.png) | [试音](D:/temp/exam-independent-faults/formal-full-trial-1440x900.png) | [听力](D:/temp/exam-independent-faults/formal-listening-1440x900.png) | [口语](D:/temp/exam-independent-faults/formal-oral-record-1440x900.png) |
| 1366×768 | [选卷](D:/temp/exam-independent-faults/formal-setup-1366x768.png) | [试音](D:/temp/exam-independent-faults/formal-full-trial-1366x768.png) | [听力](D:/temp/exam-independent-faults/formal-listening-1366x768.png) | [口语](D:/temp/exam-independent-faults/formal-oral-record-1366x768.png) |
| 1024×768 | [选卷](D:/temp/exam-independent-faults/formal-setup-1024x768.png) | [试音](D:/temp/exam-independent-faults/formal-full-trial-1024x768.png) | [听力](D:/temp/exam-independent-faults/formal-listening-1024x768.png) | [口语](D:/temp/exam-independent-faults/formal-oral-record-1024x768.png) |
| 768×1024 | [选卷](D:/temp/exam-independent-faults/formal-setup-768x1024.png) | [试音](D:/temp/exam-independent-faults/formal-full-trial-768x1024.png) | [听力](D:/temp/exam-independent-faults/formal-listening-768x1024.png) | [口语](D:/temp/exam-independent-faults/formal-oral-record-768x1024.png) |
| 405×720 | [选卷](D:/temp/exam-independent-faults/formal-setup-405x720.png) | [试音](D:/temp/exam-independent-faults/formal-full-trial-405x720.png) | [听力](D:/temp/exam-independent-faults/formal-listening-405x720.png) | [口语](D:/temp/exam-independent-faults/formal-oral-record-405x720.png) |
| 390×844 | [选卷](D:/temp/exam-independent-faults/formal-setup-390x844.png) | [试音](D:/temp/exam-independent-faults/formal-full-trial-390x844.png) | [听力](D:/temp/exam-independent-faults/formal-listening-390x844.png) | [口语](D:/temp/exam-independent-faults/formal-oral-record-390x844.png) |
| 320×720 | [选卷](D:/temp/exam-independent-faults/formal-setup-320x720.png) | [试音](D:/temp/exam-independent-faults/formal-full-trial-320x720.png) | [听力](D:/temp/exam-independent-faults/formal-listening-320x720.png) | [口语](D:/temp/exam-independent-faults/formal-oral-record-320x720.png) |

桌面正式口语使用 202px 考生栏、96×130px 居中头像、16px 标签及 18px 左边距。姓名、报名号和值在头像下依次纵向排布，与官方实际组件 `37b62d40` 常规样式及 2027 录屏 24:30 布局一致。正式听力改用同组件的紧凑头像和 12px 标签，右栏显示题号。405、390、320px 的听力正文实测将选项改为靠左，选项文本可用宽度为 221、207、137px，分页按钮不遮挡列表，右栏题号仍可见。试音按钮之前按矩形点击框误判为裁切，截图复核显示实际蓝色圆环完整。 [2027 录屏参考帧](D:/temp/exam-official-side-footer-1470.jpg) · [官方组件 JS](F:/my_doc/code/study/english/2027-1/oralstu.shmeea.edu.cn/web/static/js/0.f730f652f35c453fc9d0.js)

## 逐态及故障流程

| 范围 | 浏览器观察 | 截图 |
| --- | --- | --- |
| 试音及预加载 | 此前 1081×893 走完可见 5 秒等待和试听，手动试听保留双滑块并隐藏电平。七视口本轮验到试音控件、正式答题和侧栏。 | [1081 试音](D:/temp/examformal-1081-trial-current.png) |
| 资源故障 | 拦截开场语音返回 HTTP 503，模拟超过 60 秒提示，观察初次请求及三次自动重试。恢复后手动重试只重新请求失败音频，另请求准备页图标，随后渲染准备就绪。 | [失败](D:/temp/exam-independent-faults/load-failure.png) · [恢复](D:/temp/exam-independent-faults/load-recovered.png) |
| 听力导航 | 既有 1081×893 正常运行确认预览翻页、题号锁定、正式题号标记。405×720 加速运行确认 B 总说明后具体题组不保留翻页按钮，检查时点题号可跳到对应题页。 | [405 检查](D:/temp/exam-independent-mobile-review-405x720.png) |
| 口语阶段 | 既有 1081×893 实机截图覆盖 A–F 的主要口语态、D 的五张 720px 配图、E 正式录音时保留视频尾帧、F 材料同时显示两题。 | [A 准备](D:/temp/exam-independent-oral-A-timer-prepare.png) · [B 录音](D:/temp/exam-independent-oral-B-timer-record.png) · [C 录音](D:/temp/exam-independent-oral-C-timer-record.png) · [D 图](D:/temp/exam-independent-oral-D-timer-prepare-1726717608194620.jpg.png) · [E 视频](D:/temp/exam-independent-oral-E-播放视频-playing-video-clock.png) · [F 引导计时](D:/temp/exam-independent-F-intro-clock-fixed.png) · [F 两题同显](D:/temp/exam-independent-F-both-fixed.png) |
| 录音设备断开 | 405×720 在第 2 题停止源音轨并触发 ended，恢复界面出现，已完成第 1 题和第 2 题断点保留。第一次重连模拟失败，第二次重连重新进入原题录音。第二次断开后跳题，断点进入 B 且只保留第 1 题录音。 | [设备异常](D:/temp/exam-independent-faults/mic-recovery-405x720.png) |
| 退出、续考及报告 | 原则是完成的保留，正在进行的重做。跳题后退出显示已保存一题录音和跳过一题。回选同卷只有继续、重新开始两个按钮。历史有完整报告入口。 | [退出确认](D:/temp/exam-independent-exit-1081.png) · [跳过与保存](D:/temp/exam-independent-faults/mic-skip-saved-405x720.png) |

普通口语另用本地 WAV 注入 Chrome 麦克风。1440×900 和 390×844 均通过 5 秒自动结束试音、自定义播放器暂停和定位、回放完解锁开始、录音波形、暂停冻结时间、继续、手动结束及前两题保存。1440×900 完成 2026 一模宝山整套 12/12，从历史重新打开 12 条录音，用 F1 的回放请求验证了评分错误展示。评分接口返回隔离的 HTTP 503，本页证据覆盖前端请求和反馈状态。 [桌面录音](D:/temp/exam-independent-faults/ordinary-record-1440.png) · [手机录音](D:/temp/exam-independent-faults/ordinary-record-390.png) · [整套结束](D:/temp/exam-independent-faults/ordinary-complete-1440.png) · [历史回放](D:/temp/exam-independent-faults/ordinary-history-1440.png)

全真模拟定向测试 `node --test test/speaking-exam.test.js` 通过 18/18。以上七视口矩阵覆盖选卷、试音、听力放音和正式录音这四类画面。完整逐态七视口矩阵、视频四级故障恢复的浏览器注入和真实供应商双评仍须分别验收。
