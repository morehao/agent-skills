# 用什么包：地图生成的方案调研与取舍

问题：有没有现成包能快速产出「按状态着色 + 城市名/日期就地标注」的静态 SVG？
调研结论：**分两条路，本 skill 主推轻量自绘**。

## 路线 A（本 skill 采用）：DataV GeoJSON + 纯 Node 自绘

- **数据**：阿里云 [DataV](https://datav.aliyun.com/portal/school/atlas/area_selector) GeoJSON
  （`geo.datav.aliyun.com/areas_v3/bound/{adcode}_full.json`），省/市/县三级、含中心点质心。
  镜像：[GeoMapData_CN](https://github.com/lyhmyd1211/GeoMapData_CN)。
- **几何/投影**：**纯 Node 内置模块**（`node:fs`/`node:path` + 内建 `Math`/`fetch`）即可——
  Mercator、面积质心、碰撞放置都只有几十行。**零 npm 依赖**，与仓库其余技能（全是纯 `node:`）一致。
- **预览**：`rsvg-convert`（librsvg）或 Chrome headless。
- **优点**：零重依赖、跨平台、完全可控 → 能精确做到「不变形 + 出版级中文标注」，正是本 skill 要的。
- **缺点**：得自己写投影/标注（但已封装进引擎）。

## 路线 B（重依赖，复杂专题图才考虑）

| 方案 | 能直接出 SVG？ | 优点 | 为什么不作默认 |
| --- | --- | --- | --- |
| **GeoPandas + Matplotlib** | 是（`savefig("x.svg")`） | 地理数据栈完整、choropleth/分类分级现成 | 依赖 GDAL/GEOS/Fiona/proj，装起来重；样式受 matplotlib 约束，难做本 skill 这种面向城市名的精细两行标注 |
| **pyecharts / ECharts** | 需 SVG renderer 或 node 快照 | 交互、网页强项；ECharts 有 `registerMap(svg)` | 默认是「图表」不是「出版标注图」；静态导出链路杂（node/phantomjs），交互本质不是本场景 |
| **d3-geo（JS）** | 是 | `d3.geoMercator().fitSize()` 是「单一等比适配」的标准实现，非常契合 projection.md | 要把渲染链搬到 JS；可作**未来可选实现**，非必须 |
| **svgis** | 是（geojson/shp→svg） | 命令行即转 | 样式/中文字体/精细标注控制弱，更像是「轮廓导出器」 |
| **cartograpy** | 是（下载边界→静态地图） | 一行出图，全球覆盖 | 面向通用静态图，中文行政区语义与本地化标注不够贴合；作为探索选项 |

## 结论

- **默认用路线 A**：`references/projection.md` 的投影 + `scripts/build_footprint_svg.mjs` 的自绘，
  产出可控、不变形、零依赖。
- 需要**分级填色/统计专题**（按数值分箱的 choropleth）且环境已装好地理栈时，可退到 **GeoPandas**。
- 需要**交互**时改用 **ECharts/pyecharts**（此时不再追求单文件静态 SVG）。
- 这条「自绘为主、重栈为辅」的判断，与 `tech-design` 对结构类图「走 SVG、单文件、可程序化校验」
  的既有约定一致。

## 为什么用 Node / JS 而不是 Python

本仓所有技能脚本都是纯 `node:` 内置模块（零 npm），工具链（`skills` CLI、`skills-fanout.sh`、
`check-*.mjs`）也全在 Node 上。本 skill 早期引擎曾用 Python（标准库自绘，功能等价），后统一迁到
**单文件 `build_footprint_svg.mjs`**：好处是**运行方只依赖 Node、不必再装 Python**、引擎与
render/tests 语言一致、与仓库纪律对齐。Python 版可机械对应，不作为默认。重地理栈（GeoPandas 等）
仍只在路线 B 少数专题场景下考虑。

## 许可与合规

DataV 数据源自高德；镜像 GeoMapData_CN 亦注明来源。用于**正式出版物/对外发布**的中国地图，
须自行叠加**合规国界与审图号**（本 skill 不内置九段线等敏感国界要素）。个人笔记/内部 PPT 一般无碍。
