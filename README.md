# 识胎 · shitai

给 AI 底座的**身份层**。识海管「记住」，识胎管「还是不是我」。

## 两个包

- **本仓根目录 = DSH 插件 shitai-dsh**：package.json 里有 `dsh.bundle`，左侧「胎」图标 + /shitai 面板。
- **通用包 @susuxia/shitai**：独立 daemon，给 Claude / Cursor / 任意 OpenAI 兼容客户端。

`ash
npm i shitai-dsh               # DSH 插件
npm i -g @susuxia/shitai       # 通用包（daemon + /ui）
`

先装通用包把 daemon 起来（127.0.0.1:7719），再装插件挂图标。数据都在 `~/.shitai`，两个包共用一份，升级不抹记忆。

## 人格守恒

识胎是 **人格守恒** 这套自有理论的落地形态：守恒缺陷 ΔC 能算出身份差多少，有守恒律与衰减律，全部进 Lean 4 形式化证明——30 个文件、5938 行、201 条定理、0 个 axiom 声明、0 个 native_decide、代码里 0 处 sorry，另配双底座盲测与回声负对照。理论、机器验证包与论文在 [persona-conservation](https://github.com/susu-the-heroine/persona-conservation)。

一句话：**换壳不换人，有数可查。**

## 产品说明与安装细节

见 [docs/产品说明.md](docs/产品说明.md)。

## 版权与授权（与识海同一套条款）

PolyForm Noncommercial 1.0.0：禁止商用、禁止外传、禁止去除署名、禁止演绎贴牌；违约收回授权并追责。完整条款 [LICENSE.md](LICENSE.md)。

Copyright (c) 2026 苏苏侠 (susu-the-heroine). All rights reserved.