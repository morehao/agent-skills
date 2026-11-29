#!/usr/bin/env node
// check-no-distortion.mjs —— 防「图变形」回归断言
//
// 用法：
//   node check-no-distortion.mjs <a.svg> [b.svg ...]
//   node check-no-distortion.mjs --tol 0.02 <a.svg> ...
//
// 原理：
//   footprint-map 生成的 SVG 在根节点带 data-theoretical-aspect="<h/w>"（Mercator 边界真实宽高比）。
//   本脚本解析所有 <path> 的坐标，求渲染后内容包围盒的 h/w，与理论值比较。
//   逐轴缩放（bug）会让渲染 h/w 与真实几何脱节 → 偏差超阈值即失败。
//
// 退出码：0 全部通过；1 有超阈；2 用法/解析错误。

import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
let tol = 0.02;
const files = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--tol') { tol = Number(args[++i]); continue; }
  files.push(args[i]);
}
if (files.length === 0) {
  console.error('用法: node check-no-distortion.mjs [--tol 0.02] <a.svg> [...]');
  process.exit(2);
}

let failed = 0;
for (const file of files) {
  let svg;
  try {
    svg = readFileSync(file, 'utf8');
  } catch (e) {
    console.error(`[读取失败] ${file}: ${e.message}`);
    failed++;
    continue;
  }
  const theoM = svg.match(/data-theoretical-aspect="([0-9.]+)"/);
  const theo = theoM ? Number(theoM[1]) : null;

  // 收集所有 <path d="..."> 顶点
  let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
  const pathRe = /<path[^>]*\sd="([^"]+)"/g;
  let m, count = 0;
  while ((m = pathRe.exec(svg)) !== null) {
    const d = m[1];
    // 取 "x,y" 与 "x y" 两类数值对（本引擎输出 "M x,y L x,y ..."）
    const ptRe = /(-?\d+(?:\.\d+)?)[ ,](-?\d+(?:\.\d+)?)/g;
    let pm;
    while ((pm = ptRe.exec(d)) !== null) {
      const x = parseFloat(pm[1]);
      const y = parseFloat(pm[2]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (x < minx) minx = x; if (x > maxx) maxx = x;
      if (y < miny) miny = y; if (y > maxy) maxy = y;
      count++;
    }
  }
  if (count === 0 || !Number.isFinite(minx)) {
    console.error(`[无路径顶点] ${file}`);
    failed++;
    continue;
  }
  const rendered = (maxy - miny) / (maxx - minx);
  if (theo === null) {
    console.warn(`[跳过·无理论比] ${file}  渲染 h/w=${rendered.toFixed(4)}（SVG 未带 data-theoretical-aspect）`);
    continue;
  }
  const diff = Math.abs(rendered - theo) / theo;
  const ok = diff <= tol;
  const tag = ok ? 'PASS' : 'FAIL';
  console.log(`[${tag}] ${file}  渲染 h/w=${rendered.toFixed(4)}  理论=${theo.toFixed(4)}  偏差=${(diff * 100).toFixed(2)}% (tol ${(tol * 100).toFixed(1)}%)`);
  if (!ok) failed++;
}

process.exit(failed === 0 ? 0 : 1);
