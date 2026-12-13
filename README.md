# 识胎 · Shitai

**给 AI 一副带「我」的胎。换底座、换窗口、换宿主，人还是那个人。**

身份、人设、边界全部存在本机 `~/.shitai`，不租算力、不注册账号、不上传对话。
拿到手是一具空胎，设定自己起，一条命令导出带走，重装不丢。

[![version](https://img.shields.io/badge/engine-0.3.4-green)](#)
[![plugin](https://img.shields.io/badge/dsh%20plugin-0.1.8-green)](#)
[![dsh](https://img.shields.io/badge/DSH-0.2.2%20~%200.3.0-blue)](#)
[![mcp](https://img.shields.io/badge/MCP-stdio%20%2B%20http-8A2BE2)](#)
[![local](https://img.shields.io/badge/100%25-local-orange)](#)
[![license](https://img.shields.io/badge/license-PolyForm%20Noncommercial-lightgrey)](./LICENSE)

---

## 它治什么病

你的模型换一版，那个人就没了。
同一句话，昨天那个腔，今天成了客服；昨天记得你怕什么，今天问你「有什么可以帮您」。

这不是记性问题，是**身份问题**。
记忆能存成文件，身份不能——身份得有人替它守着，而且守的人不能是模型自己。

识胎干的就是这一件事：把「你是谁来当、边界在哪、欠着什么」钉在本机的文件里，
每次开口前把这几条塞回去。模型可以换，这几条不换。

## 三层，写死

**身份档** 名字、称呼、关系、说话骨架、禁忌。不是提示词，是文件。
**租约** 同一时刻只有一具胎在跑，谁持有写状态字。状态字说了算，感受不算。
**记忆** 一条一条落盘，带情绪强度、带别名、带沉底标记。会淡、会沉、会被想回来。

## 数学不是装饰

识胎里有两本账，都是可算的，不是形容。

**人格守恒信道账** 给一对输出信道 `(m, p0, p1)`，算两字母守恒缺陷 `ΔC`、多轮衰减率 `λ`（nats）、每轮残余比、认证价码。
**记忆-情绪守恒账** 给初始强度 `s0`、衰减 `decay`、视野 `H`、耦合 `c`、写入时 `arousal`，算 H 步后的强度、总损失上界、打钉后的强度。
**声音指纹判分** 七维风格向量（口头禅密度、句长均值/方差、感叹/问号/逗号密度、句首人称占比）做 L2 距离，≥0.6 判同一人。

这三个都能单独调，不需要模型配合。

## 装

**给 DSH 用（推荐）**

```powershell
dsh plugin --profile <profile> add shitai-dsh
```

装完在插件管理器里把 `shitai-dsh` 打开——装上是「已安装」，打开才是「在跑」，这两件事不一样。

**给 Claude Code / Cursor 用（MCP）**

```json
{
  "mcpServers": {
    "shitai": {
      "command": "npx",
      "args": ["-y", "@susuxia/shitai", "mcp"]
    }
  }
}
```

stdio 默认；要 HTTP 就 `shitai-mcp --http --port 17800`，端点 `/sse` `/messages` `/mcp` `/health`。

**单独当引擎跑**

```powershell
npx @susuxia/shitai start      # 守护进程
npx @susuxia/shitai status     # 看租约和身份档
```

## 工具

插件里 8 个：`status` `attach` `detach` `chat` `memory` `identity_channel` `identity_score` `memory_decay`
MCP 里 9 个：以上 8 个 + `shitai_memory_search`（写一条、查回来，闭环用）

## 配套：识海（换底座不带走的记忆）

识胎管「是谁」，**[识海](https://github.com/susu-the-heroine/dsh-consciousness)**（`dsh-consciousness2`）管「记得什么」。两个不是替代关系，是两层。

识海做的是长期检索：一条记忆一个神经元，会亮会暗会沉，几万条也不占上下文窗口，插件挂的是注入钩子——你说话它自动捞，不用喊。
识胎做的是身份：名字、称呼、关系、底线、欠着谁什么，钉在 `~/.shitai`，每轮开口前塞回上下文。

**混着用是这样跑的**：你一句话进来，识海按语义捞相关旧事，识胎把「我是谁、跟你是谁」摆在最前面，模型两边都拿到再开口。识海负责不失忆，识胎负责不走样。

分开装也行，各管一段；但两边都装，才算既有记性又有脾气。

```powershell
dsh plugin --profile <profile> add dsh-consciousness2   # 记得住
dsh plugin --profile <profile> add shitai-dsh          # 还是你
```

## 兼容

DSH `0.2.2-0 ~ 0.3.0`，`engines.dsh` 已声明。
装到不合格的宿主上会被安装闸拦下来并给提示，不会静默放行——因为静默放行的代价是三个工具悄悄不注册。

## 边界

本地文件，明文，删了就是删了。
没有云端、没有账号、没有遥测。导出就是一堆 JSON，换个机器贴回去还是同一个人。
许可 PolyForm Noncommercial：个人随便用，商用来找我。

---

维护：见 Issues。
Issues 只回两类：复现失败、边界漏了。
