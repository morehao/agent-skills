---
name: footprint-map
description: 生成「行政区足迹地图」自包含 SVG——把一份「省份→地市→日期」的足迹数据，画成按「到访/未到访」着色、就地标注城市名与首次到达日期的静态 SVG。支持中国省/市/县级行政区，单一投影等比缩放保证不变形。当用户说「生成足迹地图」「城市足迹 svg」「到访地图」「旅游足迹图」「把我去过的地方画成地图」，或要给一份地点+时间的清单出地图时使用。默认到地级市，用户显式要求才下钻县级；不做交互式地图（要交互走 echarts）。
---

# Footprint Map（行政区足迹地图）

把一份「地点 + 到达时间」的清单，变成一批**风格统一、几何不变形、可嵌入任何文档**的自包含 SVG。

## 核心纪律（违反即返工）

1. **绝不逐轴缩放**。经纬度必须投影（Web Mercator），并只用一个**等比缩放系数**
   `s = min(fit_w/ext_w, fit_h/ext_h)`，两轴共用。分别缩 x/y 是「图变形」的唯一根因——
   山东会被拉成瘦高、海南被压扁。判定与修复见 `references/projection.md`。
2. **默认地级市**。`cities` 里给的是地级市名就到地级；只有用户**显式**要求到县级
   （或给了区县名且声明 `granularity: county`）才下钻。别自作主张画到县。
3. **有日期＝到访（红），无日期＝未到访（灰）**。单一判据，不要额外的 visited 字段。
4. **单文件自包含 SVG**：`role="img"` + `aria-labelledby`，`<title>` 为首子节点，含 `<desc>`；
   不内联进 Markdown。
5. **落盘前必须目检**：出 PNG 肉眼看形状比例/标注重叠/裁切，并跑不变形断言。
6. **默认产一张全国概览**。批量生成时自动附带 `china-overview-arrival-map.svg`：一张图看全国
   省级到访分布。它既是**总览入口**，也是**变形自查的标尺**——全国形状比例对不对，一眼可辨。

## 工作流

1. **定粒度**：默认 `prefecture`。用户没明说县级就不要按县画。
2. **整理输入**：把清单写成 **JSON**（见下方 schema），或直接用 CLI 的
   `--cities "济南:2022.08.18,青岛:2016.06.09,淄博"`。引擎只读 JSON；若清单本来是 YAML/笔记表格，
   先转成 JSON 再喂给 `--data`。
3. **取数**：省级用 `{adcode}_full.json`（含地级下级）；县级需市/县 adcode。
   `scripts/build_footprint_svg.mjs --data` 会自动下载并缓存到 `.fp_cache/`。
4. **生成**：`build_footprint_svg.mjs` 每省输出一张 `<slug>-arrival-map.svg`，
   **并自动输出一张全国概览** `china-overview-arrival-map.svg`（可用 `--no-overview` 关闭）。
5. **目检 + 防回归**：
   - `node scripts/render_preview.mjs <svg>...` 出 PNG（复用 project-insight 渲染器，含 CSS 变量展平）。
   - `node scripts/tests/check-no-distortion.mjs <svg>...` 断言内容 h/w 与 Mercator 理论比一致（±2%）。
     全国概览也纳入此断言。
6. **交付**：落到用户指定目录（默认与输入文档同级的 `attachments/`）；需要嵌入笔记时给出
   `![[<path>]]` 片段，但**不主动改用户正文**除非被要求。

## 全国概览（省级）

- 一张 `china-overview-arrival-map.svg`（横版 1600×1200）：所有省级行政区按「到访/未到访」
  着色；到访省份标注「到访地市数/总地市数」。**标签去掉「省」后缀、自治区去掉「族」字**
  （`山东` / `内蒙古自治区` / `新疆维吾尔自治区` / `广西自治区` / `香港特别行政区`）。
  **直辖市（北京/天津/上海/重庆）不显示副行计数**（颜色已表达到访，`1/1` 反而困惑；
  也不暴露下辖区数）。
- 判据：某省在数据里**有任一到访地市**即整省着红（直辖市同理）。
- **增量同步**：见 §「增量同步」。改了某省的地市数据 → 重跑批量即同时刷新该省图与全国概览。
- **变形自查**：全国概览的 `data-theoretical-aspect` 与渲染 h/w 必须一致（≈0.98）；中国轮廓
  一旦看着「变胖/变瘦」，就是投影缩放坏了。同时每张省级图也各自带这个断言。

## 增量同步（改了足迹后怎么更新）

足迹是**增量**增长的：用户后续只会「新增到访/补日期」，很少删。更新流程：

1. 改数据源（`footprint.json`，或笔记表格转出的 JSON）里对应的 `cities[].date`。
2. **直接重跑整批** `node scripts/build_footprint_svg.mjs --data data.json --out-dir <dir>`。
   引擎是幂等的：受影响的省图与全国概览会一起刷新，未变的省图字节不变（可 `git diff` 只看差异）。
3. 重跑 `check-no-distortion.mjs` 全部 SVG（含概览）。
4. 若嵌入笔记：概览只需嵌一次；某省图路径不变，笔记无需改动即可看到新图。
   （建议给数据源单独建 `footprint.json`，正文只嵌 SVG，改数据即可全量重渲染。）

> 无需手写「增量 diff 逻辑」：以数据源为单一真相、全量幂等重渲染，就是最稳的增量同步。
> 如需只重渲染某几省，用 `--data` 指向只含那几省的子集 JSON 即可。

## 数据 schema（JSON 首选）

```json
{
  "meta": { "title": "城市足迹" },
  "provinces": [
    {
      "adcode": "370000",
      "slug": "shandong",
      "cn": "山东",
      "en": "SHANDONG",
      "year_range": "2016 — 2022",
      "cities": [
        { "name": "济南", "date": "2022.08.18" },
        { "name": "青岛", "date": "2016.06.09" },
        { "name": "淄博" }
      ]
    }
  ]
}
```

- `adcode`：6 位行政区划代码（或用 `geojson` 字段直接给本地文件路径）。
- `cn`/`en`/`year_range`：仅用于标题区展示。
- `cities[].date`：有则到访（红 + 显示日期），无则未到访（灰 + 「未到访」）。
- `exclude`：字符串数组，需剔除的离岛/飞地要素名（如海南 `["三沙"]`）。
- `granularity`：`prefecture`（默认）或 `county`。它是**声明意图**，引擎据此校验 `adcode` 是否选对层级——
  声明 `county` 却给了省 adcode（`XX0000`）会告警，因为那只会画出地级市。真正决定「画到哪一层」的是
  `adcode` 指向的 GeoJSON 层级：省 adcode → 地级市图，市 adcode → 区县图（见 `references/data-sources.md`）。
- `meta.overview_slug`：可选，全国概览文件名前缀（默认 `china-overview`）。
- 批量时**自动生成全国概览**；`--no-overview` 可关。

## 命令速查

```bash
# 批量（推荐）：每省一张 + 全国概览
node scripts/build_footprint_svg.mjs --data data.json --out-dir ./attachments

# 只出省图，不要全国概览
node scripts/build_footprint_svg.mjs --data data.json --out-dir ./attachments --no-overview

# 换浅色（暖纸+朱红）skin
node scripts/build_footprint_svg.mjs --data data.json --out-dir ./attachments --skin light

# 单张（快速验证）
node scripts/build_footprint_svg.mjs \
  --geojson p370000.json --slug shandong --cn 山东 --en SHANDONG \
  --year-range "2016 — 2022" \
  --cities "济南:2022.08.18,青岛:2016.06.09,淄博,烟台" \
  --out out/shandong-arrival-map.svg

# 预览与不变形断言
node scripts/render_preview.mjs out/shandong-arrival-map.svg
node scripts/tests/check-no-distortion.mjs out/shandong-arrival-map.svg
```

## references 索引

| 文件 | 何时看 |
| --- | --- |
| `references/data-sources.md` | 取 GeoJSON、adcode 规则、`_full` 含义、镜像与许可 |
| `references/projection.md` | 投影公式、单一等比缩放、**为什么不能逐轴缩放**、Albers 备选 |
| `references/labeling.md` | 质心锚点、贪心避碰、两行标签、直辖市与飞地特判 |
| `references/style.md` | 视觉 skin（默认高德深色发光风；备选暖纸+朱红）、色板/字号、换肤方式 |
| `references/packages.md` | 「用什么包」调研：自绘 vs GeoPandas/pyecharts/d3-geo 的取舍 |
| `references/output-spec.md` | 画布档位、accessible-svg 契约、批量命名与落盘 |

## 与其它 skill 的关系

本 skill 专做「行政区足迹地图」这一类，**复用 `diagram-design` 的 SVG 工艺底座**
（semantic 色角色、accessible-svg 契约、单文件自包含）与 `tech-design` 的图纪律
（单文件 .svg 资产、`render-svg-preview` 目检、可程序化校验）。通用图表类型仍走
`diagram-design`；交互式地图走 echarts/pyecharts，不是本 skill 的职责。
