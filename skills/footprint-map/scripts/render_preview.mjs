#!/usr/bin/env node
// render_preview.mjs —— footprint-map 的 SVG 目视预览入口（薄壳）
//
// 用法：
//   node render_preview.mjs <a.svg> [b.svg ...]
//   node render_preview.mjs --out <dir> --width 1200 [--dark] <a.svg> [...]
//
// 职责：转调 project-insight/scripts/render-svg-preview.mjs（同一套渲染逻辑，单一真源）。
// 该脚本会先把 SVG 里的 :root CSS 变量 / prefers-color-scheme 展平成字面色值再出 PNG，
// 因为 librsvg 不解析 CSS 自定义属性——直接渲染会全黑或缺色，容易被误判为「图坏了」。
//
// 输出：<out>/<name>.preview.png（--dark 时额外 .preview.dark.png）。
// 未显式给 --out 时，默认落到第一个 SVG 所在目录（不会污染当前工作目录）。
// 依赖：node 内置模块 + 本机 rsvg-convert。

import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const skillRoot = resolve(here, '..');
const skillsRoot = resolve(skillRoot, '..');
const targetScript = join(skillsRoot, 'project-insight', 'scripts', 'render-svg-preview.mjs');

if (!existsSync(targetScript)) {
  console.error(`[依赖缺失] 找不到预览引擎: ${targetScript}`);
  console.error('  footprint-map 复用 project-insight 的 render-svg-preview.mjs，请确认 agent-skills 仓库结构完整。');
  console.error('  或直接用: rsvg-convert -w 1200 <svg> -o <png>');
  process.exit(2);
}

// 用户没显式给 --out 时，把 PNG 落到「第一个 SVG 所在目录」，而不是当前工作目录——
// 否则 PNG 会散落在仓库里（从任意 cwd 调用都会命中），成为垃圾。
function withDefaultOut(argv) {
  if (argv.includes('--out')) return argv;
  const svgArg = argv.find((a) => !a.startsWith('--') && /\.svg$/i.test(a));
  const outDir = svgArg ? dirname(resolve(svgArg)) : '.';
  return ['--out', outDir, ...argv];
}

const child = spawnSync(process.execPath, [targetScript, ...withDefaultOut(process.argv.slice(2))], {
  stdio: 'inherit',
});
process.exit(child.status ?? 1);
