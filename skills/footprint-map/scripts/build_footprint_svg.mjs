#!/usr/bin/env node
// build_footprint_svg.mjs —— 行政区足迹地图 SVG 生成引擎（单文件、自包含、零依赖）。
//
// 核心纪律（见 references/projection.md）：
//   * Web Mercator 投影（绝不 lon->x / lat->y 直接线性映射）
//   * 单一等比缩放系数 s = min(fit_w/ext_w, fit_h/ext_h)，两轴共用 —— 保证不变形
//   * 每个行政区各自按自身包围盒等比缩放并居中，画面尺寸统一、图形大小随实际大小
//
// 只用 node: 内置模块（fs / path / url），无任何 npm 依赖。
//
// 用法（CLI）：
//   node build_footprint_svg.mjs --data data.json --out-dir ./out [--canvas 1080x1440]
//   node build_footprint_svg.mjs --geojson p370000.json --slug shandong --cn 山东 \
//       --cities "济南:2022.08.18,青岛:2016.06.09,淄博" --out out/shandong.svg
//
// 数据格式（JSON）见 references/output-spec.md。

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

// --------------------------------------------------------------------------
// 视觉 skin：默认「高德风」深色发光地图（参照高德地图配色）。
// 深色底 + 到访区亮青色 + 发光描边 + 白色粗体带深色描边的地名，对比强、地名清晰。
// 另一套 light（暖纸+朱红编辑风）见 references/style.md，可按需切换。
// --------------------------------------------------------------------------
export const SKIN = {
  paper: '#13222a',            // 深色底（深青黑）
  terrain: '#0d1a20',          // 底色更暗的一层（标题区/画布渐变底）
  visited_fill: '#2fa7c4',     // 到访：亮青
  visited_stroke: '#7bf0ff',   // 到访：发光青描边
  visited_glow: '#2fe0ff',     // 到访区外发光色
  unvisited_fill: '#233a42',   // 未到访：暗青灰
  unvisited_stroke: '#3c5a63', // 未到访：淡边
  ink: '#ffffff',              // 地名主文字：白
  muted: '#c2d4da',            // 次要文字（未到访地名）：亮灰青，深底上清晰
  accent: '#7bf0ff',           // 焦点青（标题/强调）
  // 地名深色描边（白字压深描边 → 任何底上都清晰，高德式）
  label_halo_color: '#0a161b',
  // 日期文字：落在亮青填充 #2fa7c4 上，用深墨蓝（5.5:1）；浅色描边衬底
  date_color: '#06222e',
  date_halo_color: '#bfeff8',  // 日期浅色遮罩（深字压浅底）
  date_halo_width: 2.5,        // 日期描边宽度（细，避免糊掉窄等宽数字）
  font_family: 'Helvetica Neue, PingFang SC, sans-serif',
  mono_family: 'Courier New, monospace',
  province_stroke_width: 1.5,
  unvisited_stroke_width: 1.2,
  visited_name_size: 21,
  visited_date_size: 14.5,
  unvisited_name_size: 19,
  unvisited_sub_size: 12.5,
  // 直辖市（整市一个标签）字号更大，否则在整块轮廓上显得太小
  municipality_name_size: 34,
  municipality_date_size: 22,
  // 飞地/离岛标注（显著分离的部分补标，避免无字亮块）
  enclave_name_size: 15,
  enclave_sub_size: 11,
  // 全国概览：省名与到访比例标签字号
  overview_name_size: 17,
  overview_name_size_big: 22,
  overview_sub_size: 12,
  overview_stroke_width: 1.0,
  label_halo: 4,
  glow_radius: 4,              // 到访区外发光半径
};

// 暖纸+朱红编辑风（浅色）备选
export const SKIN_LIGHT = {
  paper: '#fbfaf7', terrain: '#fbfaf7',
  visited_fill: '#f3e7e2', visited_stroke: '#cc2e1f', visited_glow: null,
  unvisited_fill: '#efeee9', unvisited_stroke: '#c9beb9',
  ink: '#141414', muted: '#8f8a80', accent: '#cc2e1f',
  label_halo_color: '#fbfaf7', date_color: '#8f1d12', date_halo_color: '#fbfaf7', date_halo_width: 3,
  font_family: 'Helvetica Neue, PingFang SC, sans-serif',
  mono_family: 'Courier New, monospace',
  province_stroke_width: 1.5, unvisited_stroke_width: 1.2,
  visited_name_size: 21, visited_date_size: 14.5,
  unvisited_name_size: 19, unvisited_sub_size: 12.5,
  municipality_name_size: 34, municipality_date_size: 22,
  enclave_name_size: 15, enclave_sub_size: 11,
  overview_name_size: 17, overview_name_size_big: 22, overview_sub_size: 12,
  overview_stroke_width: 1.0, label_halo: 4, glow_radius: 0,
};

// --------------------------------------------------------------------------
// 小工具
// --------------------------------------------------------------------------
const round1 = (v) => (Math.round((v + Number.EPSILON) * 10) / 10).toFixed(1);
// 与 Python round(...,2)/statistics 无关；aspect 统一 5 位
const fixed = (v, n) => v.toFixed(n);

function median(arr) {
  if (!arr.length) return 0;
  const a = [...arr].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

// --------------------------------------------------------------------------
// 几何工具
// --------------------------------------------------------------------------

function* iterRings(geom) {
  const t = geom.type;
  if (t === 'Polygon') {
    for (const ring of geom.coordinates) yield ring;
  } else if (t === 'MultiPolygon') {
    for (const poly of geom.coordinates) for (const ring of poly) yield ring;
  } else {
    throw new Error(`unsupported geometry: ${t}`);
  }
}

function mercator(lon, lat) {
  const x = (lon * Math.PI) / 180;
  const y = Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 180 / 2));
  return [x, y];
}

// 投影环（像素坐标）的面积加权质心；退化返回 [null, 0]
function ringAreaCentroid(ring) {
  let a = 0, cx = 0, cy = 0;
  const n = ring.length;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[i + 1];
    const cross = x0 * y1 - x1 * y0;
    a += cross; cx += (x0 + x1) * cross; cy += (y0 + y1) * cross;
  }
  a *= 0.5;
  if (Math.abs(a) < 1e-9) return [null, 0];
  return [[cx / (6 * a), cy / (6 * a)], Math.abs(a)];
}

// --------------------------------------------------------------------------
// 投影器：单一等比缩放（关键，防变形）
// --------------------------------------------------------------------------
export class Projector {
  constructor(features, canvasW, canvasH, padTop = 210, padSide = 48, padBottom = 48) {
    let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
    for (const f of features) {
      for (const ring of iterRings(f.geometry)) {
        for (const [lon, lat] of ring) {
          const [x, y] = mercator(lon, lat);
          if (x < minx) minx = x; if (x > maxx) maxx = x;
          if (y < miny) miny = y; if (y > maxy) maxy = y;
        }
      }
    }
    const extW = (maxx - minx) || 1e-9;
    const extH = (maxy - miny) || 1e-9;
    const fitW = canvasW - 2 * padSide;
    const fitH = canvasH - padTop - padBottom;
    // ==== 单一等比系数：两轴共用同一个 s ====
    const s = Math.min(fitW / extW, fitH / extH);
    const drawW = extW * s, drawH = extH * s;
    this.offX = padSide + (fitW - drawW) / 2.0;
    this.offY = padTop + (fitH - drawH) / 2.0;
    this.minx = minx; this.maxx = maxx; this.miny = miny; this.maxy = maxy; this.s = s;
  }

  project(lon, lat) {
    const [mx, my] = mercator(lon, lat);
    const px = (mx - this.minx) * this.s + this.offX;
    const py = (this.maxy - my) * this.s + this.offY; // y 翻转
    return [px, py];
  }

  get aspectRatio() {
    return (this.maxy - this.miny) / (this.maxx - this.minx);
  }
}

function featurePath(feature, proj) {
  const parts = [];
  for (const ring of iterRings(feature.geometry)) {
    const cmds = [];
    ring.forEach(([lon, lat], i) => {
      const [x, y] = proj.project(lon, lat);
      cmds.push((i === 0 ? 'M ' : 'L ') + round1(x) + ',' + round1(y));
    });
    parts.push(cmds.join(' ') + ' Z');
  }
  return parts.join(' ');
}

// --------------------------------------------------------------------------
// 名称归一 & 匹配
// --------------------------------------------------------------------------
const SUFFIXES = ['特别行政区', '自治区', '自治州', '地区', '盟', '市', '县', '区', '省'];

export function normName(name) {
  for (const suf of SUFFIXES) {
    if (name.length > suf.length && name.endsWith(suf)) {
      return name.slice(0, -suf.length);
    }
  }
  return name;
}

// 全国概览区名清洗：去掉「省」后缀和自治区里的民族名（保留「自治区」）
//   山东省 → 山东 ； 内蒙古自治区 → 内蒙古自治区 ； 广西壮族自治区 → 广西自治区 ；
//   宁夏回族自治区 → 宁夏自治区 ； 香港特别行政区 → 香港特别行政区 ； 北京市 → 北京市（直辖市保留）。
export function fullAdminName(norm, rawName) {
  let base = rawName || norm || '';
  if (!base) return base;
  base = base.replace(/(壮族|回族|维吾尔族|蒙古族|藏族)?自治区$/, '自治区');
  if (base.endsWith('省')) base = base.slice(0, -1);
  return base;
}

function matchFeature(features, cityName) {
  const tn = normName(cityName);
  const exact = features.filter((f) => normName(f.properties.name) === tn);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) {
    return [...exact].sort((a, b) => a.properties.name.length - b.properties.name.length)[0];
  }
  const pref = features.filter((f) => normName(f.properties.name).startsWith(tn));
  if (pref.length === 1) return pref[0];
  if (pref.length > 1) {
    return [...pref].sort((a, b) => a.properties.name.length - b.properties.name.length)[0];
  }
  return null;
}

// --------------------------------------------------------------------------
// 标注放置
// --------------------------------------------------------------------------
function textWidth(s, size) {
  let w = 0;
  for (const ch of s) {
    const code = ch.codePointAt(0);
    if (code > 0x2e80) w += size * 1.0;
    else if ('.,:·-'.includes(ch)) w += size * 0.34;
    else w += size * 0.56;
  }
  return w;
}

function overlap(a, b, pad) {
  return !(a[2] + pad <= b[0] || b[2] + pad <= a[0] ||
           a[3] + pad <= b[1] || b[3] + pad <= a[1]);
}

function pointInRings(px, py, rings) {
  for (const ring of rings) {
    let inside = false;
    const n = ring.length;
    let j = n - 1;
    for (let i = 0; i < n; i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (((yi > py) !== (yj > py)) &&
          (px < (xj - xi) * (py - yi) / (yj - yi + 1e-12) + xi)) {
        inside = !inside;
      }
      j = i;
    }
    if (inside) return true;
  }
  return false;
}

class LabelPlacer {
  constructor(canvasW, canvasH, reserved, pad = 13) {
    this.W = canvasW; this.H = canvasH;
    this.reserved = [...reserved];
    this.placed = [];
    this.pad = pad;
    this.margin = 44;
  }

  place(name, sub, anchor, rings, nameSize, subSize) {
    const [ax, ay] = anchor;
    const nw = textWidth(name, nameSize);
    const sw = sub ? textWidth(sub, subSize) : 0;
    const boxW = Math.max(nw, sw);
    const candidates = [
      [0, -nameSize * 0.55],
      [0, subSize + 2],
      [0, -nameSize * 1.3],
      [0, nameSize * 0.9 + subSize],
    ];
    const step = 24;
    for (let r = 1; r < 10; r++) {
      for (let ang = 0; ang < 360; ang += 30) {
        const rad = (ang * Math.PI) / 180;
        candidates.push([Math.cos(rad) * step * r, Math.sin(rad) * step * r - nameSize * 0.4]);
      }
    }
    let best = null;
    for (const [dx, dy] of candidates) {
      const cx = ax + dx, cy = ay + dy;
      const x0 = cx - boxW / 2, x1 = cx + boxW / 2;
      const y0 = cy - nameSize * 0.82;
      const y1 = cy + (sub ? subSize + 4 : 4);
      const rect = [x0, y0, x1, y1];
      if (x0 < this.margin || x1 > this.W - this.margin) continue;
      if (y0 < 210 || y1 > this.H - 36) continue;
      if ([...this.reserved, ...this.placed].some((o) => overlap(rect, o, this.pad))) continue;
      const inside = pointInRings(cx, cy, rings);
      const score = (inside ? 0 : 1000) + Math.abs(dx) + Math.abs(dy) * 0.6;
      if (best === null || score < best.score) best = { score, cx, cy, rect };
    }
    if (best === null) {
      const cx = ax, cy = ay;
      const rect = [cx - boxW / 2, cy - nameSize * 0.82, cx + boxW / 2, cy + subSize + 4];
      best = { score: 99999, cx, cy, rect };
    }
    this.placed.push(best.rect);
    return [best.cx, best.cy];
  }
}

function featureAnchor(feature, proj) {
  let best = null, bestArea = -1;
  for (const ring of iterRings(feature.geometry)) {
    const pr = ring.map(([lon, lat]) => proj.project(lon, lat));
    const [c, area] = ringAreaCentroid(pr);
    if (!c) continue;
    if (area > bestArea) { bestArea = area; best = c; }
  }
  if (best) return best;
  const props = feature.properties;
  const c = props.centroid || props.center;
  if (c) return proj.project(c[0], c[1]);
  const pr = [...iterRings(feature.geometry)][0].map(([lon, lat]) => proj.project(lon, lat));
  const n = pr.length;
  return [pr.reduce((s, p) => s + p[0], 0) / n, pr.reduce((s, p) => s + p[1], 0) / n];
}

// 返回 feature 中「显著分离的飞地/离岛」部分（面积占比够大且质心离主体够远），
// 每项给出该部分的锚点与多边形环（投影坐标），用于给飞地补一个说明标签。
function detachedParts(feature, proj, opts = {}) {
  const minAreaRatio = opts.minAreaRatio ?? 0.05; // 相对最大部分的面积比
  const minDistPx = opts.minDistPx ?? 60;          // 质心离主体质心的像素距离
  // 按「外壳环」聚合每个 polygon（取最大环为外壳）
  const geom = feature.geometry;
  const polys = geom.type === 'MultiPolygon' ? geom.coordinates
    : geom.type === 'Polygon' ? [geom.coordinates] : [];
  if (polys.length <= 1) return [];
  // 每个 polygon 投影后的外壳环 + 面积 + 质心
  const info = polys.map((poly) => {
    const pr = poly.map((ring) => ring.map(([lon, lat]) => proj.project(lon, lat)));
    const outer = pr[0];
    const [c, area] = ringAreaCentroid(outer);
    return { rings: pr, centroid: c, area };
  }).filter((x) => x.centroid && x.area > 0);
  if (info.length <= 1) return [];
  info.sort((a, b) => b.area - a.area);
  const main = info[0];
  const out = [];
  for (let i = 1; i < info.length; i++) {
    const p = info[i];
    if (p.area < main.area * minAreaRatio) continue; // 太小的岛忽略
    const dist = Math.hypot(p.centroid[0] - main.centroid[0], p.centroid[1] - main.centroid[1]);
    if (dist < minDistPx) continue; // 紧贴主体的不算飞地
    out.push({ anchor: p.centroid, rings: p.rings });
  }
  //  archipelago 保护：本函数只为「单一的飞地/离岛」补一个说明标签。
  //  当显著分离的部分有多个（如舟山群岛、多岛组成的县级市）时，逐个补标会把同一地名
  //  重复铺满整片海面（一个「舟山」变十来个）。多块结构不是飞地，主体已有主标签、
  //  各岛已着色，无需再补——故仅当分离部分恰好 1 个时才返回。
  if (out.length > 1) return [];
  return out;
}

// --------------------------------------------------------------------------
// 单省 SVG 构建
// --------------------------------------------------------------------------
export function buildSvg(featuresIn, citiesIn, opts = {}) {
  const {
    cn, en = null, slug = 'map', yearRange = '',
    canvas = [1080, 1440], skin = SKIN, exclude = [],
  } = opts;
  const [cvW, cvH] = canvas;
  const excl = new Set(exclude.map(normName));
  let features = featuresIn;
  let cities = citiesIn;
  if (excl.size) {
    features = features.filter((f) => !excl.has(normName(f.properties.name)));
    cities = cities.filter((c) => !excl.has(normName(c.name)));
  }

  const proj = new Projector(features, cvW, cvH);
  const featsAll = [...features];

  // 城市名 -> feature；匹配不到（直辖市整体）走整省特判
  const cityFeat = new Map();
  for (const c of cities) cityFeat.set(c.name, matchFeature(features, c.name));
  const visitedNames = new Set(cities.filter((c) => c.date).map((c) => c.name));
  const wholeProvince = cities.some((c) => c.date && cityFeat.get(c.name) === null);

  let visitedSet;
  if (wholeProvince) {
    visitedSet = new Set(featsAll);
  } else {
    visitedSet = new Set();
    for (const n of visitedNames) {
      const f = cityFeat.get(n);
      if (f) visitedSet.add(f);
    }
  }

  // 整省包围盒中心（直辖市标签锚点）
  let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
  for (const f of featsAll) {
    for (const ring of iterRings(f.geometry)) {
      for (const [lon, lat] of ring) {
        const [x, y] = proj.project(lon, lat);
        if (x < minx) minx = x; if (x > maxx) maxx = x;
        if (y < miny) miny = y; if (y > maxy) maxy = y;
      }
    }
  }
  const provAnchor = [(minx + maxx) / 2.0, (miny + maxy) / 2.0];

  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cvW} ${cvH}" ` +
    `font-family="${skin.font_family}" role="img" ` +
    `aria-labelledby="fp-title fp-desc" ` +
    `data-theoretical-aspect="${fixed(proj.aspectRatio, 5)}">`);
  out.push(`<title id="fp-title">来过 · ${cn}足迹地图</title>`);
  out.push(`<desc id="fp-desc">${cn}行政区足迹地图，` +
    `到访城市就地标注城市名与首次到达日期，未到访城市灰显。</desc>`);
  // 发光滤镜（高德风）：给到访区做一圈外发光
  if (skin.glow_radius > 0 && skin.visited_glow) {
    out.push('<defs>');
    out.push(`<filter id="fp-glow" x="-20%" y="-20%" width="140%" height="140%">` +
      `<feGaussianBlur stdDeviation="${skin.glow_radius}" result="b"/>` +
      `<feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>` +
      `</filter>`);
    out.push('</defs>');
  }
  out.push(`<rect width="${cvW}" height="${cvH}" fill="${skin.paper}"/>`);

  // 标题区
  if (en) {
    out.push(`<text x="56" y="92" font-size="14" letter-spacing="7" ` +
      `fill="${skin.muted}">${en}${yearRange ? ' · ' + yearRange : ''}</text>`);
  }
  out.push(`<text x="52" y="170" font-size="66" font-weight="300" ` +
    `fill="${skin.ink}" letter-spacing="2">来过</text>`);
  out.push(`<text x="216" y="164" font-size="60" font-weight="300" ` +
    `fill="${skin.muted}">·</text>`);
  out.push(`<text x="252" y="170" font-size="66" font-weight="300" ` +
    `fill="${skin.accent}" letter-spacing="2">${cn}</text>`);

  // 行政区面
  out.push('<g stroke-linejoin="round">');
  for (const f of featsAll) {
    const d = featurePath(f, proj);
    if (visitedSet.has(f)) {
      const glowAttr = (skin.glow_radius > 0) ? ' filter="url(#fp-glow)"' : '';
      out.push(`<path d="${d}" fill="${skin.visited_fill}" ` +
        `stroke="${skin.visited_stroke}" ` +
        `stroke-width="${skin.province_stroke_width}"${glowAttr}/>`);
    } else {
      out.push(`<path d="${d}" fill="${skin.unvisited_fill}" ` +
        `stroke="${skin.unvisited_stroke}" ` +
        `stroke-width="${skin.unvisited_stroke_width}"/>`);
    }
  }
  out.push('</g>');

  // 标注（到访优先）
  const placer = new LabelPlacer(cvW, cvH, [[44, 40, cvW - 44, 196]]);
  const labels = [];
  const sorted = [...cities].sort((a, b) => (a.date ? 0 : 1) - (b.date ? 0 : 1));
  for (const c of sorted) {
    const f = cityFeat.get(c.name);
    const date = c.date || null;
    if (f === null || f === undefined) {
      if (date) { // 直辖市整体：更大的「直辖市级」字号
        const [cx, cy] = placer.place(c.name, date, provAnchor, [],
          skin.municipality_name_size, skin.municipality_date_size);
        labels.push(['m', c.name, date, cx, cy]);
      }
      continue;
    }
    const anchor = featureAnchor(f, proj);
    const rings = [...iterRings(f.geometry)].map((ring) =>
      ring.map(([lon, lat]) => proj.project(lon, lat)));
    if (date) {
      const [cx, cy] = placer.place(c.name, date, anchor, rings,
        skin.visited_name_size, skin.visited_date_size);
      labels.push(['v', c.name, date, cx, cy]);
    } else {
      const [cx, cy] = placer.place(c.name, '未到访', anchor, rings,
        skin.unvisited_name_size, skin.unvisited_sub_size);
      labels.push(['u', c.name, '未到访', cx, cy]);
    }
    // 飞地/离岛：给显著分离的部分补一个同名小标签（只标地名，不加「飞地」副行），避免无字亮块
    for (const dp of detachedParts(f, proj)) {
      const [cx, cy] = placer.place(c.name, null, dp.anchor, dp.rings,
        skin.enclave_name_size, skin.enclave_sub_size);
      labels.push(['e', c.name, null, cx, cy]);
    }
  }

  const halo = skin.label_halo;
  for (const [kind, name, sub, cx, cy] of labels) {
    if (kind === 'm') {
      const ns = skin.municipality_name_size, ds = skin.municipality_date_size;
      out.push(`<text x="${round1(cx)}" y="${round1(cy)}" text-anchor="middle" ` +
        `font-size="${ns}" font-weight="700" fill="${skin.ink}" ` +
        `paint-order="stroke" stroke="${skin.label_halo_color}" stroke-width="${halo + 1}" ` +
        `stroke-linejoin="round">${name}</text>`);
      out.push(`<text x="${round1(cx)}" y="${round1(cy + ds + 6)}" text-anchor="middle" ` +
        `font-size="${ds}" font-weight="700" fill="${skin.date_color}" ` +
        `font-family="${skin.mono_family}" paint-order="stroke" ` +
        `stroke="${skin.date_halo_color}" stroke-width="${skin.date_halo_width}" ` +
        `stroke-linejoin="round">${sub}</text>`);
    } else if (kind === 'v') {
      const ns = skin.visited_name_size, ds = skin.visited_date_size;
      out.push(`<text x="${round1(cx)}" y="${round1(cy)}" text-anchor="middle" ` +
        `font-size="${ns}" font-weight="700" fill="${skin.ink}" ` +
        `paint-order="stroke" stroke="${skin.label_halo_color}" stroke-width="${halo}" ` +
        `stroke-linejoin="round">${name}</text>`);
      out.push(`<text x="${round1(cx)}" y="${round1(cy + ds + 5)}" text-anchor="middle" ` +
        `font-size="${ds}" font-weight="700" fill="${skin.date_color}" ` +
        `font-family="${skin.mono_family}" paint-order="stroke" ` +
        `stroke="${skin.date_halo_color}" stroke-width="${skin.date_halo_width}" ` +
        `stroke-linejoin="round">${sub}</text>`);
    } else if (kind === 'e') {
      // 飞地/离岛：只标地名（与主体同名），不加「飞地」副行——飞地本就是同一行政区的一部分
      const ns = skin.enclave_name_size;
      out.push(`<text x="${round1(cx)}" y="${round1(cy)}" text-anchor="middle" ` +
        `font-size="${ns}" font-weight="700" fill="${skin.ink}" ` +
        `paint-order="stroke" stroke="${skin.label_halo_color}" stroke-width="${halo}" ` +
        `stroke-linejoin="round">${name}</text>`);
    } else {
      const ns = skin.unvisited_name_size, ss = skin.unvisited_sub_size;
      out.push(`<text x="${round1(cx)}" y="${round1(cy)}" text-anchor="middle" ` +
        `font-size="${ns}" font-weight="600" fill="${skin.muted}" ` +
        `paint-order="stroke" stroke="${skin.label_halo_color}" stroke-width="${halo}" ` +
        `stroke-linejoin="round">${name}</text>`);
      out.push(`<text x="${round1(cx)}" y="${round1(cy + ss + 4)}" text-anchor="middle" ` +
        `font-size="${ss}" fill="${skin.muted}" paint-order="stroke" ` +
        `stroke="${skin.label_halo_color}" stroke-width="${halo}" ` +
        `stroke-linejoin="round">${sub}</text>`);
    }
  }
  out.push('</svg>');
  return { svg: out.join('\n') + '\n', proj };
}

// --------------------------------------------------------------------------
// 全国概览
// --------------------------------------------------------------------------
export function buildOverviewSvg(provFeatures, provinceStats, opts = {}) {
  const { canvas = [1600, 1200], skin = SKIN, exclude = [] } = opts;
  const [cvW, cvH] = canvas;
  const excl = new Set(exclude.map(normName));
  const feats = provFeatures.filter((f) => !excl.has(normName(f.properties.name)));

  const statsOf = (f) => {
    const ad = String(f.properties.adcode || '');
    const nm = normName(f.properties.name);
    return provinceStats[ad] || provinceStats[nm] || null;
  };

  const proj = new Projector(feats, cvW, cvH, 210, 48, 64);

  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cvW} ${cvH}" ` +
    `font-family="${skin.font_family}" role="img" ` +
    `aria-labelledby="fp-title fp-desc" ` +
    `data-theoretical-aspect="${fixed(proj.aspectRatio, 5)}">`);
  out.push('<title id="fp-title">来过 · 全国足迹概览</title>');
  out.push('<desc id="fp-desc">全国省级行政区足迹概览，按到访/未到访着色，' +
    '到访省份标注到访地市数。</desc>');
  if (skin.glow_radius > 0 && skin.visited_glow) {
    out.push('<defs>');
    out.push(`<filter id="fp-glow" x="-20%" y="-20%" width="140%" height="140%">` +
      `<feGaussianBlur stdDeviation="${skin.glow_radius}" result="b"/>` +
      `<feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>` +
      `</filter>`);
    out.push('</defs>');
  }
  out.push(`<rect width="${cvW}" height="${cvH}" fill="${skin.paper}"/>`);

  const nVisited = feats.filter((f) => { const s = statsOf(f); return s && s.visited > 0; }).length;
  const nTotal = feats.length;
  out.push(`<text x="56" y="92" font-size="14" letter-spacing="7" ` +
    `fill="${skin.muted}">CHINA · 全国足迹概览</text>`);
  out.push(`<text x="52" y="170" font-size="66" font-weight="300" ` +
    `fill="${skin.ink}" letter-spacing="2">来过</text>`);
  out.push(`<text x="216" y="164" font-size="60" font-weight="300" ` +
    `fill="${skin.muted}">·</text>`);
  out.push(`<text x="252" y="170" font-size="36" font-weight="300" ` +
    `fill="${skin.accent}" letter-spacing="1">全国概览</text>`);
  out.push(`<text x="52" y="200" font-size="15" fill="${skin.muted}">` +
    `已涉足 ${nVisited} / ${nTotal} 个省级行政区</text>`);

  out.push('<g stroke-linejoin="round">');
  for (const f of feats) {
    const d = featurePath(f, proj);
    const st = statsOf(f);
    const visited = !!(st && st.visited > 0);
    if (visited) {
      const glowAttr = (skin.glow_radius > 0) ? ' filter="url(#fp-glow)"' : '';
      out.push(`<path d="${d}" fill="${skin.visited_fill}" ` +
        `stroke="${skin.visited_stroke}" stroke-width="${skin.overview_stroke_width}"${glowAttr}/>`);
    } else {
      out.push(`<path d="${d}" fill="${skin.unvisited_fill}" ` +
        `stroke="${skin.unvisited_stroke}" stroke-width="${skin.overview_stroke_width}"/>`);
    }
  }
  out.push('</g>');

  const placer = new LabelPlacer(cvW, cvH, [[44, 40, cvW - 44, 214]], 4);
  const labels = [];
  const provAreas = new Map();
  for (const f of feats) {
    let tot = 0;
    for (const ring of iterRings(f.geometry)) {
      const pr = ring.map(([lon, lat]) => proj.project(lon, lat));
      const [, a] = ringAreaCentroid(pr);
      tot += a;
    }
    provAreas.set(f, tot);
  }
  const medArea = feats.length ? median([...provAreas.values()]) : 1.0;
  const isVisited = (f) => { const s = statsOf(f); return !!(s && s.visited > 0); };

  const ordered = [...feats].sort((a, b) => {
    const va = isVisited(a) ? 0 : 1, vb = isVisited(b) ? 0 : 1;
    if (va !== vb) return va - vb;
    return provAreas.get(b) - provAreas.get(a);
  });

  for (const f of ordered) {
    const nm = normName(f.properties.name);
    const st = statsOf(f);
    const anchor = featureAnchor(f, proj);
    const rings = [...iterRings(f.geometry)].map((ring) =>
      ring.map(([lon, lat]) => proj.project(lon, lat)));
    const a = provAreas.get(f);
    let nsize;
    if (a >= medArea * 1.4) nsize = skin.overview_name_size_big;
    else if (a < medArea * 0.4) nsize = skin.overview_name_size - 4;
    else if (a < medArea * 0.7) nsize = skin.overview_name_size - 2;
    else nsize = skin.overview_name_size;
    // 直辖市（北京/天津/沪/渝）不显示副行计数（颜色已表达到访，1/1 反而困惑）；
    // 普通省份显示「到访地市数/总地市数」。
    let sub = null;
    if (isVisited(f) && !st.municipality) {
      sub = `${st.visited}/${st.total !== undefined ? st.total : st.visited} 市`;
    }
    const label = fullAdminName(nm, f.properties.name);
    const [cx, cy] = placer.place(label, sub, anchor, rings, nsize, skin.overview_sub_size);
    labels.push([label, sub, cx, cy, nsize, isVisited(f)]);
  }

  const halo = skin.label_halo;
  const ss = skin.overview_sub_size;
  for (const [nm, sub, cx, cy, nsize, visited] of labels) {
    const color = visited ? skin.ink : skin.muted;
    out.push(`<text x="${round1(cx)}" y="${round1(cy)}" text-anchor="middle" ` +
      `font-size="${nsize}" font-weight="${visited ? '700' : '600'}" ` +
      `fill="${color}" paint-order="stroke" stroke="${skin.label_halo_color}" ` +
      `stroke-width="${halo}" stroke-linejoin="round">${nm}</text>`);
    if (sub) {
      out.push(`<text x="${round1(cx)}" y="${round1(cy + ss + 4)}" text-anchor="middle" ` +
        `font-size="${ss}" fill="${skin.accent}" ` +
        `font-family="${skin.mono_family}" paint-order="stroke" ` +
        `stroke="${skin.label_halo_color}" stroke-width="${halo}" ` +
        `stroke-linejoin="round">${sub}</text>`);
    }
  }
  out.push('</svg>');
  return { svg: out.join('\n') + '\n', proj };
}

// --------------------------------------------------------------------------
// 数据加载 & 批量
// --------------------------------------------------------------------------
function parseCitySpec(spec) {
  const cities = [];
  for (const item0 of spec.split(',')) {
    const item = item0.trim();
    if (!item) continue;
    if (item.includes(':')) {
      const idx = item.indexOf(':');
      const name = item.slice(0, idx).trim();
      const date = item.slice(idx + 1).trim() || null;
      cities.push({ name, date });
    } else {
      cities.push({ name: item, date: null });
    }
  }
  return cities;
}

function loadData(path) {
  const text = readFileSync(path, 'utf-8');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`仅支持 JSON 输入（YAML 请先转 JSON）：${path}`);
  }
}

const BASE_URL = 'https://geo.datav.aliyun.com/areas_v3/bound';

async function fetchGeojson(adcode, cacheDir = '.fp_cache') {
  mkdirSync(cacheDir, { recursive: true });
  const fn = join(cacheDir, `p${adcode}.json`);
  if (existsSync(fn)) return fn;
  const url = `${BASE_URL}/${adcode}_full.json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`下载失败 ${url}: ${res.status}`);
  writeFileSync(fn, Buffer.from(await res.arrayBuffer()));
  return fn;
}

async function fetchProvincesGeojson(cacheDir = '.fp_cache') {
  mkdirSync(cacheDir, { recursive: true });
  const fn = join(cacheDir, 'china_provinces.json');
  if (existsSync(fn)) return fn;
  const url = `${BASE_URL}/100000_full.json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`下载失败 ${url}: ${res.status}`);
  writeFileSync(fn, Buffer.from(await res.arrayBuffer()));
  return fn;
}

const loadFeatures = (p) => JSON.parse(readFileSync(p, 'utf-8')).features;

// 由 adcode 推断行政区层级：省 XX0000、市 XXYY00、县 XXYYZZ。
// 返回 'province' | 'prefecture' | 'county' | null（无法判定时）。
function adcodeLevel(adcode) {
  const a = String(adcode || '');
  if (!/^\d{6}$/.test(a)) return null;
  if (/^\d{2}0000$/.test(a)) return 'province';
  if (/^\d{4}00$/.test(a)) return 'prefecture';
  return 'county';
}

// granularity 是「声明意图」，引擎据此校验 adcode 选对层级——选错层级（如声明 county
// 却给了省 adcode）是县级图最常见的翻车点，这里提前报警而不是默默画出省图。
// 返回 null 表示校验通过/无需校验；否则返回告警文案。
function granularityWarning(pv, adcode) {
  const declared = pv.granularity;
  // 无 adcode（走本地 geojson）无法从代码判层级，跳过校验。
  if (!declared || declared === 'prefecture') {
    // 默认地级市：省 adcode 也合法（画「省→地级市」图）；county 声明需细查。
    if (declared === 'prefecture') {
      const lvl = adcodeLevel(adcode);
      if (lvl === 'county') {
        return `${pv.cn || adcode}: 声明 granularity=prefecture，但 adcode ${adcode} 是县级；` +
          `省级地级市图应给省 adcode（XX0000）。`;
      }
    }
    return null;
  }
  if (declared === 'county') {
    const lvl = adcodeLevel(adcode);
    if (lvl === 'province') {
      return `${pv.cn || adcode}: 声明 granularity=county，但 adcode ${adcode} 是省级；` +
        `县级图应给市级 adcode（XXYY00），否则只会画出地级市而非区县。`;
    }
    if (lvl === 'county' || lvl === null) {
      // county adcode 本身已是最细层，无需预警；无法判定时也不阻断。
      return null;
    }
  }
  return null;
}

export async function buildFromData(data, outDir, opts = {}) {
  const { canvas = [1080, 1440], cacheDir = '.fp_cache', overview = true, skin = SKIN } = opts;
  mkdirSync(outDir, { recursive: true });
  const results = [];
  const provStats = {};

  for (const pv of data.provinces) {
    const adcode = String(pv.adcode || '');
    const gWarn = granularityWarning(pv, adcode);
    if (gWarn) console.error(`[warn] ${gWarn}`);
    const gjPath = adcode ? await fetchGeojson(adcode, cacheDir)
      : (isAbsolute(pv.geojson) ? pv.geojson : join(process.cwd(), pv.geojson));
    const features = loadFeatures(gjPath);
    const { svg, proj } = buildSvg(features, pv.cities, {
      cn: pv.cn, en: pv.en, slug: pv.slug, yearRange: pv.year_range || '',
      canvas, exclude: pv.exclude || [], skin,
    });
    const fn = join(outDir, `${pv.slug}-arrival-map.svg`);
    writeFileSync(fn, svg);
    results.push([fn, proj.aspectRatio]);

    // 统计「到访地市数 / 总地市数」供全国概览
    const excl = new Set((pv.exclude || []).map(normName));
    const featNames = features
      .map((f) => normName(f.properties.name))
      .filter((n) => !excl.has(n));
    const total = featNames.length;
    // 直辖市整市：所有 cities 都匹配不到 feature，用「有日期即到访整省」
    const whole = pv.cities.some((c) => c.date && matchFeature(features, c.name) === null);
    let visited;
    let municipality = false;
    if (whole) {
      visited = total;
      municipality = true;
    } else {
      const seen = new Set();
      for (const c of pv.cities) {
        if (!c.date) continue;
        const f = matchFeature(features, c.name);
        if (f) seen.add(f);
      }
      visited = seen.size;
    }
    const key = adcode || pv.cn;
    provStats[key] = { visited, total, municipality };
  }

  if (overview) {
    try {
      const provFeats = loadFeatures(await fetchProvincesGeojson(cacheDir));
      const { svg: ov, proj: ovProj } = buildOverviewSvg(provFeats, provStats, {
        canvas: [1600, 1200], skin,
      });
      const ovname = (data.meta && data.meta.overview_slug) || 'china-overview';
      const ovfn = join(outDir, `${ovname}-arrival-map.svg`);
      writeFileSync(ovfn, ov);
      results.push([ovfn, ovProj.aspectRatio]);
    } catch (e) {
      console.error(`[warn] 全国概览生成失败（跳过）：${e.message}`);
    }
  }
  return results;
}

// --------------------------------------------------------------------------
// CLI
// --------------------------------------------------------------------------
function parseArgs(argv) {
  const a = { outDir: 'out', canvas: '1080x1440' };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => argv[++i];
    switch (k) {
      case '--data': a.data = next(); break;
      case '--out-dir': a.outDir = next(); break;
      case '--geojson': a.geojson = next(); break;
      case '--slug': a.slug = next(); break;
      case '--cn': a.cn = next(); break;
      case '--en': a.en = next(); break;
      case '--year-range': a.yearRange = next(); break;
      case '--cities': a.cities = next(); break;
      case '--exclude': a.exclude = next(); break;
      case '--canvas': a.canvas = next(); break;
      case '--out': a.out = next(); break;
      case '--no-overview': a.noOverview = true; break;
      case '--skin': a.skin = next(); break;
      default:
        if (k.startsWith('--')) { console.error(`未知参数 ${k}`); process.exit(2); }
    }
  }
  return a;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cv = args.canvas.toLowerCase().split('x').map((v) => parseInt(v, 10));

  if (args.data) {
    const data = loadData(args.data);
    const skin = args.skin === 'light' ? SKIN_LIGHT : SKIN;
    const res = await buildFromData(data, args.outDir, { canvas: cv, overview: !args.noOverview, skin });
    for (const [fn, ar] of res) console.log(`${fn}\taspect(h/w)=${ar.toFixed(3)}`);
  } else if (args.geojson) {
    const features = loadFeatures(args.geojson);
    const cities = parseCitySpec(args.cities || '');
    const exclude = (args.exclude || '').split(',').filter(Boolean);
    const skin = args.skin === 'light' ? SKIN_LIGHT : SKIN;
    const { svg, proj } = buildSvg(features, cities, {
      cn: args.cn, en: args.en, slug: args.slug || 'map',
      yearRange: args.yearRange || '', canvas: cv, exclude, skin,
    });
    const out = args.out || join(args.outDir, `${args.slug || 'map'}-arrival-map.svg`);
    mkdirSync(dirname(out) || '.', { recursive: true });
    writeFileSync(out, svg);
    console.log(`${out}\taspect(h/w)=${proj.aspectRatio.toFixed(3)}`);
  } else {
    console.error('需要 --data 或 --geojson');
    process.exit(2);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
