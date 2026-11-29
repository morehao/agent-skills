# 输出规范

## 画布档位

| 档位 | viewBox | 用途 |
| --- | --- | --- |
| `portrait`（省图默认） | `1080×1440` | 手机阅读、Obsidian 笔记、竖版 PPT 单页 |
| `overview`（全国概览默认） | `1600×1200` | 全国省级概览，横版更贴合中国东西向 |
| `landscape` | `1600×1200` | 横版 PPT、宽屏嵌入 |
| `square` | `1080×1080` | 社交/封面 |

顶部约 210px 为标题保留区，四周留白 ≥44px。切档位只改 `--canvas`，等比缩放逻辑不变。

## 输出文件

| 文件 | 说明 |
| --- | --- |
| `<slug>-arrival-map.svg` | 每省一张（竖版 1080×1440） |
| `china-overview-arrival-map.svg` | 全国概览（横版 1600×1200，批量时自动生成） |

## accessible-svg 契约（与 diagram-design / tech-design 一致）

1. `<svg>` 带 `role="img"` 与 `aria-labelledby="fp-title fp-desc"`。
2. `<title id="fp-title">` 是 `<svg>` **第一个子节点**，短名（≈ 60 字内），如「来过 · 山东足迹地图」。
3. `<desc id="fp-desc">` 一句话说明内容（不是几何描述）。
4. ID 用 `fp-` 前缀，防同页多图冲突；每张图各自独立自包含。
5. 到访城市标「城市名 + 日期」两行；未到访城市只标城市名一行（不写「未到访」字样）。

## 自包含

- 单文件 SVG，内联所有样式/路径，无外部图片、无外链字体（用系统字体栈）。
- 不内联进 Markdown：作为独立 `.svg` 资产落盘，正文用 `![[...]]`（Obsidian）或 `<img>` 引用。

## 批量命名与落盘

- 文件名：`<slug>-arrival-map.svg`，slug 用拼音小写（`shandong`、`shanxi`、`xizang`、`qinghai` …）。
- **注意同音/近形**：山西 `shanxi` vs 陕西 `shaanxi`（双 a），务必区分，别互相覆盖。
- 默认输出目录：与输入文档同级的 `attachments/`；用户可 `--out-dir` 指定。
- 批量跑完打印每张的 `aspect(h/w)`，便于核对不变形。

## 交付前自检清单

- [ ] 目检每张 PNG：形状比例对不对、标签有没有重叠/出框/被裁切。
- [ ] `check-no-distortion.mjs` 全部通过（内容 h/w 与 Mercator 理论比 ±2%）。
- [ ] 直辖市是「整体轮廓 + 居中一个整体标签」，且标签字号够大（34px），不是一堆区标签。
- [ ] **全国概览**已生成，省级着色正确（有到访地市即整省红），省名不严重重叠。
- [ ] 全国概览 + 各省图都过了 `check-no-distortion.mjs`（作为变形自查标尺）。
- [ ] 离岛/异常包围盒的地市已 `exclude` 或确认保留合理。
- [ ] accessible 契约齐全（role/aria/title-first/desc）。
- [ ] 到访红（含日期）/未到访灰（仅城市名、无副行）区分正确。
- [ ] 与用户正文的嵌入片段（若需要）路径正确。
