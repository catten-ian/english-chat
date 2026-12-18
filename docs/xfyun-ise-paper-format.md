# 讯飞口语评测填题指南

本指南覆盖项目里的 A–F 口语题型及其他区卷的复述题。下面的纯文本示例是讯飞 WebSocket 首帧 `business.text` 的可见正文。服务端发送时会在正文开头加一个 UTF-8 BOM（`\uFEFF`），并使用 `ent: 'en_vip'`、`tte: 'utf-8'`、`category` 和 `cmd: 'ssb'`。音频随后单独发送。 [讯飞流式 ISE 文档](https://www.xfyun.cn/doc/Ise/IseAPI.html) · [发送代码](../server/services/speaking-assessment.js#L261)

本文保留了早期 Beta 试验的填法和分数，它们不代表当前本地请求。当前本地 A–F 都走讯飞和驰声双评；D 看图、F 自由题不发讯飞 `[keypoint]`，区卷复述的开关独立。任务仍使用各题预写好的参考，不把实际作答转写追加到参考里。

项目规则：任何试卷的 D1 看图说话、F2 自由回答均不填、不发送关键词或 `[keypoint]`，保留参考答案。复述需要填写时，先从同一份参考里按信息点切出有主语和动作的短分句或完整短句，保留否定、因果和必要细节。短语、分句、完整句子都实测过，均未让合理改写稳定取得 8.5/10。 [留出录音实测](#合理改写实测)

## 题型与字段

| 题型 | 项目 `kind` | 讯飞 `category` | 正文节点 |
| --- | --- | --- | --- |
| A 句子朗读 | `sentence` | `read_sentence` | `[content]` |
| B 短文朗读 | `paragraph` | `read_chapter` | `[content]` |
| C 情景提问 | `scenario` | `simple_expression` | `[choice]`、`[keywords]` |
| D 看图说话 | `picture` | `picture_talk` | `[topic]`，本项目不填 `[keypoint]` |
| E 快速应答 | `scenario` | `simple_expression` | `[choice]`、`[keywords]` |
| F 听后问答 | `topic` | `topic` | 项目发送 `[topic]` |
| 区卷复述 | `retell` | `retell` | 官方要求 `[topic]`、`[keypoint]` |

F 所用的 `topic` 在官方规则正文里只要求 `[topic]`，同页示例还带了 `[keypoint]`。项目的 F 固定只生成 `[topic]`。区卷复述省略 `[keypoint]` 有时仍能取得分数，按官方格式填复述题时应带上该段。 [官方题型规则](https://www.xfyun.cn/doc/Ise/IseAPI.html#英文自由题-topic) · [项目组装代码](../server/services/speaking-assessment.js#L228)

## A、B 朗读

把需要逐字朗读的原文放进题库的 `references[0]`。A 填原句，B 填整篇，保留断句标点。题号、作答说明、翻译和图片占位符都放在展示侧。`[content]` 下直接接正文。

```text
[content]
The library opens at nine every morning.
```

## C、E 情景表达

`[choice]` 每行填一种完整且可接受的作答，从 `1. ` 连续编号。C 一次作答要求两问时，每条候选都写齐两问，仍占一行。E 每条填一句或一组能独立回应提示的句子。讯飞文档规定每条候选最多 100 个单词。

`[keywords]` 另起一行填能代表可接受表达的词组，同一组内用空格，组与组用 ` | `。这一段无需编号。项目目前从 `references` 自动提取词组，下面是 C1 的手写格式示例。 [官方情景反应规则](https://www.xfyun.cn/doc/Ise/IseAPI.html#英文情景反应-simple-expression)

```text
[choice]
1. Do you have my address? On which day are you coming to my home?
2. When will you come to my home, Mr Feng? Would you like to have a meal with us?
[keywords]
address which day coming home | when come home meal
```

E4 快速应答的每条候选分别回答如何处理误拿的雨伞。

```text
[choice]
1. You should return it to the library as soon as possible.
2. It's best to bring it back to the library's lost and found.
[keywords]
return library | bring back lost and found
```

评分用文本采用英文半角标点。C1 带 `Mr. Feng` 的完整候选曾收到 `48195`，发送层将称谓规范成 `Mr Feng` 后拿到了分数。网页仍可展示题库原文。 [失败记录](../output/speaking-full-probe-20261216/results-c-two.json) · [规范化后的记录](../output/speaking-full-probe-20261216/results-c-titlefix.json)

## D、F 和复述的 `[topic]` 与 `[keypoint]`

1. `[topic]` 后第一行用 `1. ` 加英文题目、问题或故事开头。参考答案从 `1.1. ` 开始，每种完整答法独占一行。后续延续 `1.2. `、`1.3. `。点号后用普通空格，候选内部允许有多个句子。
2. 填 `[keypoint]` 时另起一段，编号重新从 `1. ` 开始，每个要点一行。先选一份与题意吻合的完整参考，再按事件或信息点切分。一个点可以是一句、一个完整分句，也可以包含两句连续叙述同一事件的话。
3. 优先保留参考原句中能交代人物、动作、原因或结果的部分，按原文顺序排列。数量随必要信息变化。D1 的四条分别覆盖海豚出现、两人想喂食、同伴劝阻、海豚游走。宝山题的三条对应记忆练习的三个作用。现有试测没有得出通用的条数或字数上限建议。
4. `[topic]` 的候选在评测前编写。D 可以为同样情节提供不同叙述方式，F 的信息提取须覆盖材料问到的要点，自由回答可以准备不同立场及其理由。当前考生的转写单独保留在识别结果里。

### D1 看图说话

下面用题库中的两种完整答法演示请求正文。旧 Beta 曾发送四条本地精简情节句，现有本地规则已取消。 [D1 题库](../js/shanghai-2027-exam.js#L157) · [留出录音试测](../output/speaking-full-probe-20261216/heldout-core.json)

```text
[topic]
1. There were some divers on a boat.
1.1. There were some divers on a boat. They were going to dive when a dolphin emerged from the sea water. It was so cute. The divers couldn't help taking out their lunch. The girl wanted to give the dolphin her sandwich, and the boy was eager to feed his apple to the dolphin. However, another diver said no. He said it was not right to feed wild animals. The dolphin happily danced around the boat and swam away. The divers cheered and waved goodbye to the lovely dolphin.
1.2. There were some divers on a boat. As they were preparing to dive, a dolphin emerged from the sea water. It was really cute. The divers felt very excited. The girl wanted to offer her sandwich to the dolphin, and the boy was eager to feed his apple to the dolphin. However, another diver said no. He argued that it was not appropriate to feed wild animals. The dolphin happily danced around the boat and swam away. The divers cheered and waved goodbye to the adorable dolphin.
```

### F1 听后提取信息

```text
[topic]
1. The speaker talks about ways to build a positive self-concept. List the two ways.
1.1. Regularly remind yourself of your good qualities. Start doing things that will help you feel good about yourself.
1.2. List things you like about yourself. Start doing things that will help you feel good about yourself.
```

### 宝山复述

Beta 采用试测得 9.0/10 的三条原句。旧题库的三条分别是 `Memory practice lets us focus on and achieve more important goals.`、`It helps us retain knowledge for a longer time.`、`It trains our brains to handle new challenges.`，同一录音发送旧三条得 6.7/10。 [题库](../js/speaking-paper-bank.js#L179) · [复述试测](../output/speaking-full-probe-20261216/keypoint-variants-retell.json)

```text
[topic]
1. Why does memory practice matter?
1.1. Practicing memory frees the mind to focus on higher goals. It helps knowledge stay longer. Recalling information builds mental strength and flexibility.
1.2. Training our memory makes it easier to reach important goals. We remember what we learn for longer. It also prepares our brains to handle new challenges.
1.3. Remembering information lets us focus on more important things. The knowledge stays with us. It helps us adapt to new problems.
[keypoint]
1. Practicing memory frees the mind to focus on higher goals.
2. It helps knowledge stay longer.
3. Recalling information builds mental strength and flexibility.
```

## 在项目中填写

| 题库或评分请求字段 | 应填内容 |
| --- | --- |
| `kind` | 上表列出的项目题型 |
| `scenario` / `prompt` | 题库的 `scenario` 放英文题目，评分请求用 `prompt` 传给服务端 |
| `references` | 字符串数组，每项一份完整参考。省略节点名和编号，由服务端生成 |
| `iseReference.topic` | `retell` 可单独提供给讯飞的英文主题 |
| `iseReference.references` | `retell` 或 `topic` 可提供的讯飞专用完整参考数组 |
| `iseReference.keypoints` | 仅 `retell` 的讯飞专用要点数组，每个元素一个要点 |

评分请求通过 `audio` 提交 Base64 编码 WAV。现在所有口语题均同时送讯飞与驰声；旧客户端传 `mode: 'xfyun'` 或 `mode: 'chivox'` 时，服务端兼容接收，但仍返回 `mode: 'dual'`。只有两个引擎都返回有效分数才计算双评总分；单侧拒评或报错时保留另一侧独立成绩。看图题忽略旧客户端传来的 `iseReference`。复述题提供 `iseReference` 时要求主题、参考和要点均有内容。所有题仍要求顶层 `references`。 [评分路由](../server/routes/speaking.js#L47)

服务默认省略 `[keypoint]`。本地新版本的 `XFYUN_ISE_SEND_KEYPOINTS=1` 只影响复述；未单独填写要点的复述题从第一份参考按句切分，不拼接多份范文。  [组装代码](../server/services/speaking-assessment.js#L228) · [路由校验](../server/routes/speaking.js#L65)

2026-12-17 Beta 发布验收捕获了真实发给讯飞的关键点。D1 范文、合理改写、答错样本分别得到 9.2、5.4、3.7，宝山范文得 9.0，合理改写和答错样本都被拒评。恢复关键点后，合理改写仍未通过 8.5/10 验收。 [发布复测记录](../output/speaking-full-probe-20261216/beta-keypoints-1f7fd7a6.json)

## ElevenLabs 对照结果

下表为项目换算后的讯飞分数，满分 10。同一行使用同一条录音，前四行的旧填法是把 D1 第一份参考逐句拆成 9 条，共 460 个字符。六份试测记录共 26 个评分请求，均返回可用分数。 [试测记录目录](../output/speaking-full-probe-20261216/)

| 录音 | 省略 `[keypoint]` | 旧填法 | 其他填法 |
| --- | ---: | ---: | --- |
| D1 第一份范文 | 9.2 | 9.1 | 1、3、5、12、22 条均为 9.1 |
| D1 另一份范文 | 9.3 | 9.2 | 4 条精简情节句 9.2 |
| D1 完整同义改写 | 4.4 | 4.5 | 其他整句或短语 4.2–4.5 |
| D1 漏掉想喂食和劝阻 | 4.3 | 4.4 | 4 条参考原句 4.2，4 条精简情节句 4.4 |
| 宝山复述 | 9.4 | 6.7 | 3 条参考原句 9.0，3 条短语 7.1 |

同一条 D1 完整改写录音在省略 `[keypoint]` 时得 4.4。诊断中把 `[topic]` 的一条候选替换成这份作答后得 9.2，放在首尾都得到相同结果。验收新题时，可固定音频、题型与参考，逐次只改要点填法，再用未加入参考的正确改写和漏点录音确认分数区分度。收到拒评时保留接口错误码或 XML 中的 `except_info`，单独记录拒评次数。 [D1 改写记录](../output/speaking-full-probe-20261216/keypoint-variants-paraphrase.json) · [参考对照记录](../output/speaking-full-probe-20261216/keypoint-variants-reference-control.json)

## 合理改写实测

用 15 条 ElevenLabs 录音测试 C1、D1、E4、F1、F2 和宝山复述。其中 8 条内容完整、措辞有别于参考，另外 7 条漏答或答错。D1 和宝山复述分别比较省略、名词短语、带主谓的分句、精简完整句、参考原句。每行固定音频和 `[topic]`，只变更关键点。试验的参考中没有加入任何一条考生作答。 [试验脚本](../output/speaking-full-probe-20261216/probe-heldout.cjs) · [讯飞与驰声结果](../output/speaking-full-probe-20261216/heldout-core.json)

| 合理改写录音 | 省略 | 短语 | 分句 | 完整句 | 参考原句 |
| --- | ---: | ---: | ---: | ---: | ---: |
| D1 改写 A | 4.5 | 4.5 | 5.4 | 5.4 | 4.4 |
| D1 改写 B | 拒评 | 拒评 | 拒评 | 3.3 | 拒评 |
| 宝山改写 A | 拒评 | 拒评 | 拒评 | 拒评 | 拒评 |
| 宝山改写 B | 6.0 | 3.9 | 4.5 | 4.4 | 拒评 |

进一步固定分句和完整句的全部词语，只改首字母大小写和句末句号。这四条录音的分数与拒评状态逐条一致。与这一组同义名词短语相比，D1 改写 A 为 4.5 对 4.6，宝山改写 B 为拒评对 4.5，其余两条都拒评。把句号补齐适合统一格式，现有数据不支持靠它改善评分。 [同词分句与完整句的对照](../output/speaking-full-probe-20261216/heldout-matched.json)

增加两份分别编写的同义 `[topic]` 参考后，D1 两条合理改写最高得 7.6、5.6，宝山两条最高得 4.9、5.6（原配置第二条得 6.0）。宝山把三个作用都说反的录音从拒评变为 6.5。增加参考涵盖面时，要同时用高词汇重合的反义答案验收。C1 两问合理改写得 2.4，E4 交还图书馆、F1 完整提取两点、F2 以耐心作答且给出例子，均被讯飞以 `28676` 拒评。 [增加参考试测](../output/speaking-full-probe-20261216/heldout-broader.json) · [C、E、F 试测](../output/speaking-full-probe-20261216/heldout-extra.json)

### 按作答含义给内容分的试验

同一批录音用 ElevenLabs Scribe v2 转写，再把转写和按题面整理的评分点交给 `gpt-6.1-terra`。每条要点按完整、部分、缺失或答反给 1、0.5、0 分。8 条完整作答全部得到 10/10 内容分，7 条漏点和答错录音得 0–5/10。宝山只说「记得更久」得 3.3/10，三个作用都说反得 0/10。D1 把想喂食说成实际喂食的录音得 5/10，评分仍给了出现海豚和拿出食物两点。 [转写、评分点及逐点评分记录](../output/speaking-full-probe-20261216/heldout-semantic.json)

这次试验只评内容覆盖，样本为合成录音。要验收到口语总分 8.5/10，仍需用新的真人样本验证转写和发音、流利度的评分，再确定合成总分的规则。当前项目未接入试验流程。

## Beta 第二轮：参考写法与高词汇重合反例

以线上 Beta 的文本为基线，给 D1 和宝山各补两条新的合理作答，以及一条用词接近范文、事实却说反的作答。比较缩短要点、把相近范文换成不同句式的参考、扩大候选范围、调整题目标题，以及把关键情节写为显式对照（例如 `Two people got out food, but the dolphin received none.`）。没有把录音原文加进候选。 [参考覆盖对照](../output/speaking-full-probe-20261216/heldout-coverage.json) · [题目标题对照](../output/speaking-full-probe-20261216/heldout-heading.json) · [显式语义对照](../output/speaking-full-probe-20261216/heldout-contrast.json) · [保留一份不同范文的对照](../output/speaking-full-probe-20261216/heldout-balanced.json)

| 录音 | 线上 Beta 填法 | 扩大参考范围，关键点不变 |
| --- | ---: | ---: |
| D1 范文 | 9.2 | 9.1 |
| D1 新改写 A | 2.9 | 7.3 |
| D1 新改写 B | 4.3 | 7.5 |
| D1 新反例：确实喂了海豚、同伴赞成 | 7.5 | 7.5 |
| 宝山范文 | 9.0 | 7.9 |
| 宝山新改写 A | 拒评 | 4.7 |
| 宝山新改写 B | 拒评 | 拒评 |

D1 参考中有四份开头和句式非常相近的范文。换成不同句式的同义参考比换短语或句号更能抬高合理改写，但仍未能把合理作答和高词汇重合的反例可靠区分。只用精简参考并明确「食物没有喂出去」时，D1 反例从 7.5 降至 5.6，范文也从 9.2 降至 7.2。保留一份句式不同的官方范文并沿用 Beta 关键点时，范文为 8.9，两条新改写分别为 6.8、7.2，反例为 6.9。复述改成更泛的三句关键点时，原范文从 9.0 降至 6.5，两条新改写仍拒评。上述候选均未达到替换 Beta 填法的验收条件。

把这六条新录音转写后按题面逐点评内容，四条完整改写均得 10/10，D1 的反例得 2.5/10，宝山的反例得 0/10。这验证了逐点区分的内容评分方向，发音、流利度仍需单独测量。 [新录音及逐点判分](../output/speaking-full-probe-20261216/heldout-semanticCoverage.json)

## 专用接口第三轮：对齐上海模拟题型并复测

本轮仅让讯飞、驰声打分，ElevenLabs 只合成录音。对照用户提供的 `2027-1/oralstu.shmeea.edu.cn.har`，正式口语阶段捕获到的驰声连接顺序是 A 两道 `en.sent.child`、B 一道 `en.pred.exam`、C 两道 `en.scne.exam`、D 一道 `en.prtl.exam`、E 四道 `en.scne.exam`、F 先 `en.scne.exam` 再 `en.prtl.exam`。这是该上海官方模拟的证据，不等同于正式高考的引擎版本或打分配置。

同目录的 `oralstu.shmeea.edu.cn/web/static/js/0.f730f652f35c453fc9d0.js` 中，半开放题会在 `refText` 加 `role: "b"`，答案条目有 `active: "1"`、`role: "b"` 和 `answer: 1`；开放题 `prtl_new` 分支将题库 `topicKeyword` 的竖线分隔为不同要点，井号分隔为同一个要点的候选用语。该组关键词在 SDK 请求中是独立的 `keywords` 字段。[驰声开放题文档](https://www.chivox.com/opendoc/#/ChineseDoc/coreEn/en.prtl.exam)也支持同组近义词和短语，原生接口参数表写为 `keyWords`。

现有驰声函数调用接口的引擎回显确认 `en_semi_open_eval` 是 `en.scne.exam`，`en_open_eval` 是 `en.prtl.exam`。目前项目将 F1、F2 都交给后者。把官方半开放题的角色字段复制到简化接口的 `ref_text` 中，9 条录音分数逐条相同。在函数参数和 `ref_text` 内分别试传 `keyWords`、`precision: 0.5`、`result.details.use_inherit_rank`，同一参考下分数未变，回显没有独立高级参数，精度仍为 1，也没有关键词命中输出。这不能视为已接通原生关键词功能。[参数和覆盖面试测](../output/speaking-full-probe-20261216/native-formats.json) · [官方角色字段对照](../output/speaking-full-probe-20261216/native-formats-role-check.json)

扩展参考后，驰声 C1 改写从 2.7 到 3.6，E4 从 2.3 到 4.4；E4 错答仍为 0。讯飞 E4 改写从拒评到 2.4。F1 旧留出改写同样使用扩展参考时，驰声开放题 9.8、半开放题 9.4、讯飞 9.1。因此该录音的进步主要来自参考覆盖，并非切到半开放题才有。

F1 另用五条新录音复验，再加上一条旧留出录音。扩展参考在新录音合成前固定；标准录音读第一份参考，非标准录音没有整条复制进题库。表中每格为原参考 → 扩展参考，满分 10：

| F1 录音 | 讯飞自由题 | 驰声开放题 | 驰声半开放题 |
| --- | --- | --- | --- |
| 新范文 | 9.3 → 9.3 | 9.6 → 9.6 | 9.3 → 9.3 |
| 新合理改写 A | 拒评 → 9.1 | 4.8 → 6.7 | 2.8 → 4.0 |
| 新合理改写 B | 拒评 → 拒评 | 3.8 → 6.0 | 2.2 → 3.3 |
| 新漏答 | 拒评 → 5.7 | 4.9 → 7.9 | 3.3 → 5.7 |
| 新答反 | 拒评 → 9.5 | 5.9 → 8.5 | 3.3 → 4.6 |

官方题型映射值得保留为接入依据，但不是扩大参考或直接切换线上配置的理由。本轮未发布：扩展参考把一条两点均答反的录音抬到了 9.5，而另一条完整改写仍拒评。下一步应确认驰声是否能给现有账户开通原生开放题评测所需的专用服务地址及授权，以便直接传同义要点并读取命中结果，再用相同的正反例验收。[驰声原生 HTTP 接入要求](https://www.chivox.com/opendoc/#/ChineseDoc/apiDoc/http) · [F1 完整复测](../output/speaking-full-probe-20261216/native-formats-f1-confirm.json) · [试验脚本](../output/speaking-full-probe-20261216/probe-native-formats.cjs)

### 实际请求里的官方参考与要点

从同一 HAR 的 WebSocket 发包读取 `param.request.refText.lm[].text` 并去除首尾空白、删除重复的 F2 答案后，C1/C2/D1/E1/E2/E3/E4/F1/F2 分别有 5/5/4/5/7/5/6/2/5 条官方答法，与题库的 `referenceAnswers` 逐条一致。F1 现在也把两条官方答法传入评分参考；保留原有参考，不加入第三轮未通过反例验收的扩展答案。

D1、F2 的真实 `keywords` 都是 `[""]`，其余七题没有独立关键词字段。因此这份采集能复用的是官方参考答案，不是官方要点。旧 D1 的四条本地要点已从当前题库删除。

用已有 ElevenLabs 录音重跑 2027 卷 12 道题，共发出 24 次专用接口请求。10 道获得双评总分；B1、F1 的这两条录音被讯飞拒评，仍分别保留驰声 7.8、9.2，双评总分留空。这一轮只验证本地改动，未部署。[整套实测](../output/speaking-full-probe-20261216/dual-paper-verification.json)

### B1、F1 拒评复现与修复

- **B1**：三条完整朗读都被讯飞 `read_chapter` 以 `28676 / reject_type 128` 拒评，返回仍能对齐约 99 词。只规范引号和连字符无效；同一条 A1 音频在 `read_sentence` 得 10，在 `read_chapter` 被拒。三条 B1 只压缩较长静音、保留同一题文后分别得 9.6、9.7、9.9；截断样本仍低分（3.3 → 3.7），无关作答仍拒评。这定位到该样本的停顿与篇章拒评规则交互，无法由公开文档推出其内部阈值。应用只在短文收到该精确拒评组合且静音处理符合限制时重评一次，不改变驰声音频或原录音，也不使用处理后音频的时间戳标注原录音。[篇章对照](../output/speaking-full-probe-20261216/xfyun-rejection-b1-compaction.json)
- **F1**：旧录音完整说出了两点。讯飞用两条官方参考（分开或合并）以及混合参考评测这条音频均拒评；同一录音使用现有的单条、带 First/Second 的等价参考得 9.7。新范文用该配置得 9.3，漏答和答反仍拒评，三条合理改写也仍拒评。因此只把这条参考用于 2027 F1 的讯飞请求，不改其他卷；官方参考继续用于驰声与报告。[F1 对照](../output/speaking-full-probe-20261216/xfyun-rejection-f1-single.json)

本地最终配置真实双评：B1 8.7、F1 9.5，D1、F2 省略要点后均为 9.5。修复了这两条标准录音的误拒，未证明开放题的合理改写都能通过，也没有把拒评 XML 附带的分数当有效分。 [最终复验](../output/speaking-full-probe-20261216/dual-rejection-fixes.json) · [讯飞误拒说明](https://www.xfyun.cn/doc/voiceservice/ise/ise_faq.html)

## 第四轮：官方回包与不限定答案的 F2

### 同引擎版本，不同请求配置

本轮从上海模拟 HAR 的 WebSocket **回包**读取引擎资源与版本，再用现有账号实调驰声 REST 核对。半开放题都是 `eng.scne.aux.V5.18`，开放题都是 `eng.prtl.aux.V6.22`，包内引擎版本均为 `1.1.2-2026.10.30.15:22:05`。在可见版本字段上，这两个内核已对齐该官方模拟。仍有下列可证实的区别：

| 项目 | 上海模拟 HAR | 当前项目驰声 REST |
| --- | --- | --- |
| D1 / F2 | `en.prtl.exam` | `en_open_eval`，实际调用 `en.prtl.exam` |
| C / E | `en.scne.exam` | `en_semi_open_eval`，实际调用 `en.scne.exam` |
| F1 | `en.scne.exam` | 现已改为 `en_semi_open_eval`，实际调用 `en.scne.exam` |
| C–F 评分精度 | API Key 请求传 `0.5` | 是否执行以回包字段为准 |
| C–F 分项 | API Key 请求传 `use_inherit_rank: 1`；有语音的回包采用统一分制 | 未返回确认字段时保留兼容状态提示 |

F1 现在无论全真模拟还是普通口语练习，都走半开放题。全真模拟请求已经按 HAR 组装 `precision: 0.5`、`result.details.use_inherit_rank: 1`、题目编号、角色字段和官方参考结构；A/B 使用对应的句子儿童内核和篇章内核，C/E/F1 使用半开放内核，D/F2 使用开放内核。项目统一通过现有 `CHIVOX_API_KEY` Bearer 接口发送请求，不启用原生 WebSocket 的 AppKey/SecretKey 签名链路。若服务端回包没有回显 0.5 精度，页面会保留兼容状态提示，不把未确认的结果冒充官方分制。HAR 中的模拟系统凭证不会被复制到项目。

### 按用户要求落地的改动

- 普通口语与全真模拟都固定讯飞＋驰声双评。
- F1（Section F 第 1 题）统一使用驰声 `en.scne.exam` 半开放题；F2 保持 `en.prtl.exam` 开放题。
- 全真模拟的 API Key 请求使用百分制 `rank: 100`、`precision: 0.5`，开放/半开放题加 `use_inherit_rank: 1`，并保留官方的 `qid`、`role`、`active`、`answer`、B1 的篇章扩展参数和录音回传设置。
- D1、F2 不生成内容关键词；F1、C、E 的参考答案按官方条目结构发送。
- API Key 回包只有在确认返回 0.5 精度和统一分项标志时，才按统一分项结果显示。服务端未回显这些确认字段时保留兼容结果并标注状态。

当前本地环境使用 `CHIVOX_API_KEY`。全真请求会通过 API Key 接口发送上述 0.5 精度和统一分项参数。实际是否由上游执行这些参数，仍以回包中的精度和分项字段为准。

### F2：覆盖更多品质不等于更接近评分规则

题目要求说明自己最自豪的品质和原因。以“坚持”范文、四条合理改写、只提品质、明确否定该品质、完全离题共八条 ElevenLabs 录音测试。对比现有参考、仅官方参考、只写日常短答、各品质配完整例子、短答与例子混合、保持现有参考并追加短答。非范文录音原文均不在参考里。

| F2 样本 | 本地配置 讯飞 / 驰声 | 保持本地参考并追加短答 讯飞 / 驰声 |
| --- | --- | --- |
| 坚持范文 | 9.4 / 9.6 | 9.5 / 9.7 |
| 耐心＋教人骑车 | 拒评 / 3.1 | 6.9 / 6.2 |
| 守信＋小组作业 | 拒评 / 1.2 | 4.2 / 4.8 |
| 好奇心＋主动求证 | 拒评 / 1.5 | 拒评 / 5.6 |
| 勇气＋参加辩论 | 拒评 / 1.5 | 4.1 / 4.8 |
| 只说耐心，没有原因 | 4.5 / 4.9 | 4.8 / 8.1 |
| 说自己不为耐心自豪，并说明自己会发火 | 4.2 / 5.3 | 8.5 / 8.3 |
| 完全离题 | 拒评 / 0.8 | 拒评 / 5.0 |

扩大参考确实让更多自然答案返回分数，但同样把漏答、反例和离题抬高。只写日常短答、或用短答混完整例子，甚至让答反的样本分别得 8.8 / 8.3 和 8.8 / 8.5。范围更大的版本不能替换现有配置。驰声在基线已正确识别到守信和好奇心两条作答的大部分内容，因此这不是单靠修正转写能解决的。 [试验脚本](../output/speaking-full-probe-20261216/probe-open-reference-design.cjs) · [原始对照](../output/speaking-full-probe-20261216/open-reference-design.json) · [保留原参考的对照](../output/speaking-full-probe-20261216/open-reference-design-anchored.json)

### D1：保留完整参考，排序不改变这批录音的分数

固定五条录音，比较现有五份参考、四份官方参考、现有参考按字数由少到多排序、仅保留最短参考。讯飞沿用看图说话且不发要点；驰声走开放题。相同参考换顺序后，两家结果逐条相同。仅用官方参考时，第二条合理改写由讯飞 4.2、驰声 7.2 变为拒评、5.6；仅保留最短参考时，讯飞五条均拒评，驰声范文从 9.7 降至 6.5。保留参考虽能让范文拿高分，答反样本仍得讯飞 7.4、驰声 7.1，未解决对情节极性的区分。

两条请求首次返回讯飞 `10222`，分别固定配置和音频重试一次：D1 第一条改写的原顺序得到 2.6，与最短优先同分；F2 的勇气答法配日常短答参考仍拒评。通信/接口错误不当作拒评计分。[D1 重试](../output/speaking-full-probe-20261216/open-reference-design-current-d-coverage-a-xfyun.json) · [F2 重试](../output/speaking-full-probe-20261216/open-reference-design-everyday-f2-independent-c-xfyun.json)

本轮 136 项对照、另 2 次同配置重试；没有用通用模型补分，也没有更改线上配置。现有测试能支持的下一步是用项目自己的驰声原生授权，验证精度、分项分制以及同义要点；先过范文、陌生的合理答案和高词汇重合反例三类，再决定是否变更生产参数。
