# 方案：`footprint-map` skill —— 行政区足迹地图 SVG 生成

> 状态：已实现（M1–M4 完成）· 作者：lead(workbuddy) · 日期 2026-11-29
> 落点：`/Users/morehao/Documents/practice/ai/agent-skills/skills/footprint-map/`

## 0. 一句话

把「一张中国行政区划地图，按『到访 / 未到访』着色并就地标注城市名与首次到达日期」这件事，
沉淀成一个可复用 skill：**输入一份「省份→地市→日期」的结构化足迹数据，输出一批风格统一、
不变形的自包含 SVG**。默认到地级市，用户显式要求时才下钻县级。

## 1. 背景与要解决的问题

本轮实际任务（`Life/旅游/城市足迹.md` → 9 张省级足迹图）暴露了三类可复用经验，也踩了两个坑：

**踩过的坑（必须在 skill 里堵死）：**
1. **变形**。第一版为了让每张图「填满同一个画布框」，对 x/y 分别独立缩放，导致每个省被
   强行拉伸到固定 611×1030 框里——山东（真实宽高比 h/w≈0.63，偏宽）被拉成瘦高、海南被压扁。
   正确做法是**单一投影 + 单一等比缩放系数**（详见 §4）。这正是 D3 文档反复警告的
   「未做坐标适配 / 各轴独立缩放」失败模式。
2. **直辖市没有整体面要素**。DataV 的北京/天津 GeoJSON 是区级（16 个区），没有「北京」这个
   整面要素；按地市名匹配会落空。需要「整省包围盒中心放一个整体标签 + 全部分区着色」的特判。

**沉淀下来的有效做法：**
- 数据源用阿里云 DataV 行政区划 GeoJSON（`datav.aliyun.com`，按 adcode 取，省市县三级齐全，
  含 `center`/`centroid`，另有官方 SVG 导出）。
- 标注用「面积质心锚点 + 贪心无碰撞放置（优先落在多边形内部）」，解决了密集都市圈（成都圈、
  河南北部）标注重叠。
- 到访地市红填充 `#f3e7e2`/红描边 `#cc2e1f`，未到访灰填充 `#efeee9`/灰描边；名字带 paper 描边
  遮罩（`paint-order:stroke`）压在地图上仍清晰。

## 2. 范围与边界

**做：** 中国（含港澳台可后续扩展）行政区划足迹地图的 SVG 生成；按到达状态着色 + 地市/县级标注
+ 日期；统一视觉风格；批量产出。

**不做：**
- 不做交互式地图（那是 echarts/pyecharts 的活）；本 skill 只要**静态、可嵌入 Obsidian/PPT/
  文档的自包含 SVG**。
- 不做地理分析（缓冲区、路径规划等）。
- 不绑定某个笔记库；输入是通用的足迹数据结构。

## 3. 数据契约（核心接口）

输入一份 **JSON**（引擎只读 JSON；YAML / Markdown 表格需先转 JSON），形如：

```json
{
  "meta": { "title": "城市足迹" },
  "provinces": [
    {
      "adcode": "370000",
      "slug": "shandong",
      "cn": "山东",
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

规则：
- **粒度默认地级市**：`cities[].name` 匹配到地级行政区整体；声明 `granularity: county` 并给市 adcode
  才按县级细分。`granularity` 是声明意图，引擎据此校验 adcode 层级（声明 county 却给省 adcode 会告警）；
  真正决定画到哪一层的是 adcode 指向的 GeoJSON 层级。
- **有 date ⇒ 到访（红）；无 date ⇒ 未到访（灰）**。这比第一版更简单：第一版用 visited/unvisited
  双字段，其实「有没有日期」即可判定。
- 日期只做显示，不排序不计算。
- 只有到访区县、但地市层面想整体着色的州/市（如甘孜、海西），用「地市名 + 首个到访日期」表达。

## 4. 技术方案：如何「不变形」

这节是 skill 的技术心脏，也是本次返工的根因修复。

### 4.1 投影

- 用 **Web Mercator**（或等距圆柱作退化备选）：`x = R·λ, y = R·ln(tan(π/4 + φ/2))`。
  经纬度转投影像素坐标。**绝不**用 `lon→x, lat→y` 直接线性映射（会因 cos(φ) 产生纬向拉伸）。
- 中国范围纬度 ~18°–54°，Mercator 形变在省级尺度可接受；如需更精确可用 Albers 等积圆锥
  （给 `projection: albers` 选项，中心经线 105°）。

### 4.2 缩放：单一等比系数（关键）

```
sx = fit_w / (merc_maxx - merc_minx)
sy = fit_h / (merc_maxy - merc_miny)
s = min(sx, sy)                     # ← 只取一个，两轴共用
px = (merc_x - merc_minx) * s + offset_x
py = (merc_maxy - merc_y) * s + offset_y   # 注意 y 翻转
```
- 只用 `min(sx, sy)`，让图形在画布内**居中、留白**，而不是被拉伸填满。
- 每个省**各自**用自己 GeoJSON 的包围盒算 `s`，于是每个省都按真实比例呈现，
  画布尺寸统一（如 1080×1440）、地图大小因省而异——这是正确且美观的取舍。
- 可用 `pad` 参数控制留白比例（默认给标题区留顶部空间）。

### 4.3 标注放置

1. 锚点：多边形**面积加权质心**（大岛优先），退化时用 GeoJSON `centroid`/`center`。
2. 放置：以锚点为中心候选，网格/环形搜索偏移，**优先级**：完全落在多边形内 > 靠近锚点；
   避开已放置标签的包围盒（碰撞检测 pad≈12–14px）与画布边缘/标题区。
3. 到访标签（名 + 日期，两行）先放，未到访标签后放。
4. 文字宽度估算（CJK≈1.0em，ASCII≈0.56em）用于碰撞盒。

### 4.4 视觉风格

沿用本轮已验证的编辑风（可作为 `skin` 的默认 profile，允许换肤）：
- 画布 `#fbfaf7`；到访填充 `#f3e7e2`/描边 `#cc2e1f`；未到访填充 `#efeee9`/描边(淡)`#cc2e1f`。
- 标题区：「来过 · <省>」（<省>红），英文省名 + 年份区间小字。
- 标签：到访=名字 21px 700 `#141414` + 日期 14.5px 等宽 `#cc2e1f`；未到访=19px `#8f8a80` + "未到访"。
- 全部文字带 `paint-order:stroke; stroke:#fbfaf7; stroke-width:4` 遮罩。
- 自包含：单 `<svg>`，`role="img"` + `aria-labelledby`，`<title>`/`<desc>` 齐全（对齐
  `diagram-design` / `tech-design` 的 accessible-svg 契约）。

## 5. 依赖与「用什么包」（调研结论）

问题 3：有没有现成包能快速出图？调研后结论是**分两条路**：

### 路线 A（推荐给本 skill）：轻量自绘 —— 无重依赖
- **数据**：阿里云 DataV GeoJSON，`https://geo.datav.aliyun.com/areas_v3/bound/{adcode}_full.json`
  （`_full` 含下级；不加为单面）。也可用社区镜像 `GeoMapData_CN`（省/市/县 + 中心点坐标）。
- **几何/投影**：**纯 Python 标准库即可**（math + json），无需 geopandas/pyproj/shapely；
  Mercator、质心、碰撞放置都只有几十行。好处：零安装、跨平台、可控、能精确控制视觉，
  正是本 skill 要的「风格统一 + 不变形」。这也正是本轮已验证可行的实现。
- **渲染预览**：`rsvg-convert`（librsvg，本机已有）或 Chrome headless；与 `agent-skills`
  现有 `render-svg-preview.mjs` 一致的思路。

### 路线 B（备选，重依赖，做复杂专题图时才用）：地理数据栈
- **GeoPandas + Matplotlib**：`gdf.plot(column=...).savefig("x.svg")`，能出 SVG，能力全
  （choropleth、分类分级），但**引重依赖**（GDAL/GEOS/Fiona/proj），安装成本高、样式受
  matplotlib 约束、难做到本项目这种「就地面向城市名的精细排版」。**不推荐作为本 skill 默认**。
- **pyecharts / echarts（SVG renderer）**：交互/网页强项，导出静态 SVG 需 node/phantomjs 或
  echarts 的 SVG renderer，且默认偏「图表」而非「出版级标注图」。适合交互地图，不适合本场景。
- **d3-geo（JS）**：`d3.geoMercator().fitSize()` 是「单一等比适配」的标准实现，非常契合 §4，
  但要把整个渲染链搬到 JS。可作为**未来可选实现**，不是必须。
- **svgis / cartograpy**：能把 geojson/shp 直接转 SVG，但样式自由度与中文字体/精细标注控制
  不如自绘；可作探索，不作主干。

**最终推荐**：skill 主干用**路线 A（DataV + 纯 Python 自绘 + rsvg 预览）**，把路线 B 作为
`references/packages.md` 里的备选与取舍记录。这与 `tech-design`「结构类图走 SVG、单文件、
可程序化校验」的既有约定一致。

## 6. 与既有 skill 的关系（问题 1）

`tech-design` 对 SVG 的约定是：**图是论证、单文件 SVG、accessible 契约、用
`render-svg-preview.mjs` 出 PNG 目检、`audit-svg-topology.mjs` 校验结构**；具体作图委托
`diagram-design`。本 skill 不重复 `diagram-design` 的通用图表语法，而是**专做「行政区足迹
地图」这一类**，并**复用同一套 SVG 纪律**：
- 引用 `diagram-design` 的 `style-guide.md` 语义色角色 + accessible-svg 契约；
- 复用 `render-svg-preview.mjs` 做 PNG 目检（含：CSS 变量展平，避免误判「图坏了」）；
- 产出**单文件自包含 SVG**，不内联进 Markdown（与 tech-design 「结构类图落 .svg 资产」一致）。

即：`footprint-map` = 一个**领域专用**的 SVG 生成 skill，共用 `diagram-design` 的工艺底座。

## 7. Skill 目录结构

```
skills/footprint-map/
├── SKILL.md                      # 触发语、工作流、数据契约、硬规则（不变形/默认地级市）
├── references/
│   ├── data-sources.md           # DataV / GeoMapData_CN adcode 规则、_full 含义、镜像
│   ├── projection.md             # Mercator/Albers 公式、单一等比缩放、为何不变形（配反例）
│   ├── labeling.md               # 质心锚点、贪心避碰、两行标签、宽度估算
│   ├── style.md                  # 默认 skin（色板/字号/描边遮罩）+ 如何换肤
│   ├── packages.md               # 路线 A vs B 的调研与取舍（问题 3 的答案）
│   └── output-spec.md            # 画布档位、accessible-svg 契约、批量命名与落盘
└── scripts/
    ├── build_footprint_svg.mjs   # 主引擎：投影+等比缩放+着色+标注 → SVG（含 GeoJSON 拉取与缓存）
    ├── render_preview.mjs        # 薄壳，复用 project-insight/render-svg-preview.mjs 出 PNG
    └── tests/
        ├── fixtures/shandong.json  # 已知答案：山东 16 市 + 济南/青岛到访
        └── check-no-distortion.mjs # 断言：每省 SVG 内容包围盒的 h/w 与 Mercator 理论比一致(±2%)
```

## 8. 工作流（写进 SKILL.md 的主干）

1. **判粒度假定**：默认地级市；用户显式说县级才 `granularity: county` 并给市 adcode。
2. **解析输入**：从用户给的 JSON（YAML / Markdown 表格先转 JSON）提取 `province→city→date`。
3. **取数**：`build_footprint_svg.mjs` 内置按 adcode 拉省级 `_full`（地级市）或县级，并缓存到 `.fp_cache/`。
4. **生成**：`build_footprint_svg.mjs` 每省出一张 SVG（单一投影 + 等比缩放 + 着红/灰 + 标注）。
5. **目检**：`render_preview.mjs` 出 PNG，肉眼看形状比例、标注重叠、裁切；跑
   `check-no-distortion.mjs` 防回归。
6. **交付**：落到用户指定目录（默认与输入文档同级的 `attachments/`），并回报清单。
7. **可选**：用户要嵌入笔记时，给出 `![[...]]` 嵌入片段（但 skill 自身不改用户正文，除非要求）。

## 9. 验收标准

- [ ] 同一份输入可确定性产出 SVG（投影/缩放/标注可复现）。
- [ ] **不变形**：`tests/` 断言各省 SVG 内容 h/w 与 Mercator 理论比误差 ≤2%；山东样例目检为
      「宽于高」而非瘦高。
- [ ] 直辖市（北京/天津）能出整体轮廓 + 居中一个整体标签。
- [ ] 密集区（河南北部、成都圈）标签无重叠（碰撞检测通过）。
- [ ] SVG 通过 accessible 契约自检（role/aria-labelledby/title-first/desc）。
- [ ] `packages.md` 落档路线对比与推荐。
- [ ] 默认地级市、县级按需，行为在 SKILL.md 明确。

## 10. 里程碑（分阶段）

- M1：迁入本轮已验证引擎 + 修「单一等比缩放」（核心 bug 修复），跑通 9 省基准。
- M2：SKILL.md + references 五件套 + data contract。
- M3：tests（fixtures + 不变形断言）+ render 薄壳，过验收。
- M4：把 skill 注册进 repo README 的 skills 表与 `skills` CLI 发布命令。

## 11. 待确认（给用户的决策点）

1. skill 命名：`footprint-map`（推荐，直白）/ `city-footprint-map` / 其他。
2. 默认 skin 是否沿用本轮「暖纸+朱红编辑风」，还是套 `diagram-design` 默认冷色？
3. 是否要同时修掉**当前笔记库里那 9 张已变形 SVG + 用户不让改的陕西**——陕西是「参考图」
   但本身也是同一 bug 的产物；要不要一并重出？
4. 是否把港澳台纳入首版数据。

---

## 附：第二轮调整（2026-11-29）

1. **直辖市字号放大**：直辖市整市单标签用 `municipality_name_size=34` / `date=22`（普通城市 21/14.5）。
2. **新增全国概览**：批量时自动输出 `china-overview-arrival-map.svg`（横版 1600×1200），按省级
   到访着色 + 「到访地市数/总地市数」。「有任一到访地市即整省红」。
3. **全国概览兼作变形标尺**：概览与各省图均带 `data-theoretical-aspect`，`check-no-distortion.mjs`
   一律纳入断言（中国 h/w≈0.98）。形状一旦变胖/变瘦即刻暴露。
4. **增量同步**：以数据源为单一真相、全量幂等重渲染——改数据重跑即刷新对应省图与概览，
   未变文件字节不变。详见 SKILL.md §「增量同步」。

## 附：第三轮调整（2026-11-29）

1. **引擎迁移到纯 Node**：`scripts/build_footprint_svg.py` → `scripts/build_footprint_svg.mjs`
   （唯一引擎，纯 `node:` 内置、零 npm、内建 `fetch` 取数）。10 张省图输出与 Python 版**逐字节一致**；
   概览仅因第 2 点差异。删除了 `.py`，SKILL.md/references/tests 全部改指 `.mjs`。
   理由：运行方只需 Node、与仓库其余纯 `node:` 技能一致、引擎与 render/tests 语言统一。
2. **直辖市计数修正**：全国概览里北京/天津（及沪/渝）按**整体计为 `1/1`**，不再显示下辖区数
   （此前误显示 `16/16`）。
3. 重新生成笔记库 11 张图（10 省 + 概览），不变形断言 11/11 通过。

## 附：第四轮微调（2026-11-29）

1. **直辖市计数改为隐藏副行**：全国概览里北京/天津（及沪/渝）**不再显示 `1/1`**，只留省份名
   （颜色已表达到访，`1/1` 语义含糊）；普通省份仍显示「到访地市/总地市」。
2. **日期文字加深**：新增 `date_color='#8f1d12'`，到访日期从 `#cc2e1f`（落在淡红底 `#f3e7e2` 上仅
   4.4:1，偏浅）改为加深朱红（7.4:1），既保留"红字日期"语义又清晰可辨。仅改日期，标题省名仍 `accent`。
3. 重新生成笔记库 11 张图；不变形断言 11/11 通过。

## 附：第五轮——整体改为高德风深色皮肤（2026-11-29）

参照用户提供的高德截图，**默认 skin 整体改为「高德风」深色发光地图**（不只是文字）：
深青黑底 `#13222a` + 到访区亮青 `#2fa7c4` + **发光青描边/外发光**（Gaussian blur）+ 白色粗体地名
（深色描边 `#0a161b`，任何底都清晰）+ 未到访暗青灰 + 亮灰青地名。
- 日期：深墨蓝 `#06222e` + **浅色描边** `#bfeff8`（深字压亮青，5.5:1）+ 700 粗体，解决之前偏浅问题。
- 新增 `--skin light` 保留原暖纸+朱红编辑风（`SKIN_LIGHT`）。
- token 新增 `visited_glow`/`glow_radius`/`label_halo_color`/`date_halo_color`/`date_halo_width`。
- 全部 11 张重新生成；不变形断言 11/11 通过。

## 附：第六轮——飞地/离岛补标（2026-11-29）

问题：青海海西州是 MultiPolygon，除北部主体外还有西南的**唐古拉山镇飞地**（lon 89.6–92.9,
lat 32.7–34.9，与主体隔开 5°以上）。海西到访 → 两块都着亮青，但只有主体有标签，飞地成了
「一块亮色却无字」的迷惑区域。

修复：新增 `detachedParts(feature, proj)`——按 polygon 聚合，面积占比 ≥5% 且质心离主体
≥60px 的分离部分，补一个「<地市名>（飞地）」小标签（`enclave_name_size=15`）。实测仅青海海西命中。
全部 11 张重新生成，不变形断言 11/11 通过。
