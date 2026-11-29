# 视觉 skin

**默认 skin 是「高德风」深色发光地图**：深青黑底 + 到访区亮青色（外发光描边）+ 白色粗体地名
（深色描边）+ 深色日期。对比强、地名清晰，接近高德地图配色。

另有备选 skin `SKIN_LIGHT`（暖纸 + 朱红编辑风）。切换：CLI `--skin light`，或
`build_svg(..., skin=SKIN_LIGHT)`。两套 skin 的 token 都在 `scripts/build_footprint_svg.mjs`
（`SKIN` / `SKIN_LIGHT`）。

## 默认（高德深色）色板

| 角色 | 值 | 用在哪 |
| --- | --- | --- |
| `paper` | `#13222a` | 画布底色（深青黑） |
| `visited_fill` | `#2fa7c4` | 到访行政区填充（亮青） |
| `visited_stroke` | `#7bf0ff` | 到访区发光青描边 |
| `visited_glow` | `#2fe0ff` | 到访区外发光（Gaussian blur，`glow_radius`=4） |
| `unvisited_fill` | `#233a42` | 未到访行政区填充（暗青灰） |
| `unvisited_stroke` | `#3c5a63` | 未到访描边（淡） |
| `ink` | `#ffffff` | 到访城市名（白） |
| `muted` | `#c2d4da` | 未到访城市名、眉题（亮灰青，深底上清晰） |
| `accent` | `#7bf0ff` | 标题省名、焦点青 |
| `date_color` | `#06222e` | 到访日期文字（深墨蓝；落在亮青填充上 5.5:1） |
| `date_halo_color` | `#bfeff8` | 日期浅色描边遮罩（深字压浅底），`date_halo_width`=2.5 |
| `label_halo_color` | `#0a161b` | 地名深色描边遮罩（白字压深底，任何底都清晰） |

**焦点规则**：亮青承担「到访」这一个语义。未到访一律暗青灰，不配彩色。

## 备选（暖纸+朱红）色板

`paper #fbfaf7`、`visited_fill #f3e7e2`、`visited_stroke #cc2e1f`、`unvisited_fill #efeee9`、
`unvisited_stroke #c9beb9`、`ink #141414`、`muted #8f8a80`、`accent #cc2e1f`、
`date_color #8f1d12`、`label_halo_color #fbfaf7`、`date_halo_color #fbfaf7`、`glow_radius 0`（不发光）。

## 字体

- 正文字体栈：`Helvetica Neue, PingFang SC, sans-serif`（中英文都清晰）。
- 日期用等宽：`Courier New, monospace`，让 `2022.08.18` 对齐好看。
- 标题「来过」用 `font-weight:300` 的细体大字号（66px）压场，省名同字号但焦点色（青/红）。

## 字号与描边

| 元素 | 字号 / 字重 | 颜色 |
| --- | --- | --- |
| 英文眉题（SHANDONG · 2016—2022） | 14 / 400，字距 7 | muted |
| 「来过」 | 66 / 300，字距 2 | ink |
| 「·」分隔 | 60 / 300 | muted |
| 省名 | 66 / 300，字距 2 | accent |
| 到访城市名 | 21 / 700 | ink（白） |
| 到访日期 | 14.5 / **700** 等宽 | date_color（深墨蓝）+ 浅描边 |
| 未到访城市名 | 19 / 600 | muted |
| 未到访「未到访」 | 12.5 / 400 | muted |
| **直辖市名**（整市一个标签） | **34 / 700** | ink |
| **直辖市日期** | **22 / 700 等宽** | date_color + 浅描边 |
| 全国概览·省名（大省） | 22 / 700·600 | ink / muted |
| 全国概览·省名（中/小省） | 17 / 15 / 13 | ink / muted |
| 全国概览·「n/m 市」 | 12 / 400 等宽 | accent |

> **直辖市字号更大**：北京/天津/上海/重庆是整块轮廓上放**一个**标签（不是一堆区标签），
> 用 34px（普通到访城市是 21px）。见 `labeling.md` 直辖市特判。

- 行政区描边：到访 1.5px `visited_stroke`（深色 skin 另有外发光）；未到访 1.2px。
- 城市名文字加**深色遮罩**（`label_halo_color`，#0a161b，`stroke-width=4`）——白字压深底清晰。
- 日期文字加**浅色遮罩**（`date_halo_color`，#bfeff8，`stroke-width=2.5`）——深字压亮青清晰；
  日期用 700 粗体，避免窄等宽数字被描边糊掉。

## 画布

- 默认竖版 `1080×1440`；顶部 ~210px 标题区，四周留白 ≥44px。
- 背景一整块 `paper` `<rect>`。

## 换肤

所有 token 集中在 `scripts/build_footprint_svg.mjs` 的 `SKIN`（默认深色）和 `SKIN_LIGHT`（暖纸）。
要换主题，改这两个对象之一即可，或传入自定义 skin。`glow_radius > 0` 时自动加发光滤镜。

## 无障碍（与 diagram-design 一致的 accessible-svg 契约）

- `<svg role="img" aria-labelledby="fp-title fp-desc">`
- `<title id="fp-title">` 必须是第一个子节点；`<desc id="fp-desc">` 一句话说明内容（不谈几何）。
- ID 用 `fp-` 前缀，避免同页多图冲突。
- 颜色不是唯一信息载体：到访/未到访还靠「有没有日期文字」「有没有『未到访』字样」区分。
