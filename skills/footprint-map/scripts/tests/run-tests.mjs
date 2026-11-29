#!/usr/bin/env node
// run-tests.mjs —— footprint-map 冒烟测试
// 跑法：node scripts/tests/run-tests.mjs
// 1) 用 all-provinces fixture 端到端生成（会联网拉 DataV GeoJSON，缓存在 scripts/.fp_cache）；
//    产出每省图 + 一张全国概览；
// 2) 断言每张 SVG（含全国概览）渲染内容 h/w 与 Mercator 理论比一致（防变形回归）。
// 全部用 Node 内置模块，无 Python / npm 依赖。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url));
const scriptsDir = resolve(here, '..');
const outDir = mkdtempSync(join(tmpdir(), 'fp-test-'));

console.log('== 1) 生成 all-provinces fixture（含全国概览）==');
let r = spawnSync(process.execPath, [
  join(scriptsDir, 'build_footprint_svg.mjs'),
  '--data', join(here, 'fixtures', 'all-provinces.json'),
  '--out-dir', outDir,
], { stdio: 'inherit' });
if (r.status !== 0) { console.error('生成失败'); process.exit(1); }

const svgs = readdirSync(outDir).filter(f => f.endsWith('.svg')).map(f => join(outDir, f));
if (!svgs.some(f => f.includes('china-overview'))) {
  console.error('缺少全国概览 china-overview-arrival-map.svg');
  process.exit(1);
}

console.log(`== 2) 不变形断言（${svgs.length} 张，含全国概览）==`);
r = spawnSync(process.execPath, [join(here, 'check-no-distortion.mjs'), ...svgs],
  { stdio: 'inherit' });
process.exit(r.status ?? 1);
