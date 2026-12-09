# 识胎 · shitai

给所有 AI 底座的**身份层**：同一个状态在换模型、换窗口、换宿主之后，身份、记忆、边界、判断仍然是同一个人。

识海管「记住」，识胎管「还是不是我」。两个仓、两套包，读同一份本地数据。

## 两个包

| 包 | 给谁 | 装完拿到什么 |
|---|---|---|
| `shitai`（通用包） | Claude / Cursor / 任意 OpenAI 兼容客户端 | 独立进程，`/v1/chat/completions` 与 `/ui` 面板 |
| `shitai-dsh`（DSH 插件） | DSH 用户 | 左侧「胎」图标 + `/shitai` 面板，走宿主官方通道 |

先装通用包（把 daemon 跑起来），再装插件（挂图标）。两个包读写同一个 `~/.shitai`，装一个能用，装两个不冲突。

## 三条产品流程

- **白板**：拿到手是空胎，不含作者任何数据，第一次跑自动建全新身份。
- **设定**：名字、称呼、说话风格、目标四样可设，设完即生效。
- **保留**：导出/导入一条命令，换机器人格不丢。

## 数据在哪

`~/.shitai/`：`identity.json`、`self.jsonl`、`episodes.jsonl`、`persona.json` 等。
升级只覆盖程序，**不抹记忆**；换机器复制这个目录或走导出。

## 底座

识胎自己不跑模型。两种接法：

- 用户自己的 key：写 `~/.shitai/provider.json`，`{"kind":"openai","baseURL":"https://api.deepseek.com/v1","apiKey":"...","model":"deepseek-chat"}`
- 宿主官方通道（DSH 用户）：不用填 key。

「OpenAI 兼容」只指接口格式，不涉及 OpenAI 服务或密钥。DeepSeek 上普通一轮对话约 0.0133 元。

## 诚实标注

- 检索线实测 top1 89.5，95 以上目标线未达到。
- 双底座盲测：本地 1.7B 底座 16/16；回声型负对照 1/16（证明判分器不吃回声）。
- 三步以上经验链未跑完，不宣称完成。

## 版权

苏苏侠（susu-the-heroine）。署名任何手段不得去除；禁止商用、禁止演绎贴牌。
商用授权联系作者。

## 相关仓

- 识海（记忆层）：https://github.com/susu-the-heroine/dsh-consciousness
- 人格守恒（理论 + 机器验证）：https://github.com/susu-the-heroine/persona-conservation
