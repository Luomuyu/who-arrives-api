// 差分验证：确认 vendored ESM 版 tzdata.js 与原始 tz-lookup tz.js 在
// 随机全球点与高密度澳中网格上的输出完全一致。
//
// 用法：node tools/verify-tzdata.mjs <原始 tz.js 路径> [采样点数]

import { createRequire } from 'node:module';
import path from 'node:path';

const inputArg = process.argv[2];
const samples = Number(process.argv[3] || 5000);
if (!inputArg) {
  console.error('用法: node tools/verify-tzdata.mjs <原始 tz.js 路径> [采样点数]');
  process.exit(1);
}

const require = createRequire(import.meta.url);
const original = require(path.resolve(inputArg));
const vendored = (await import('../src/timezone/tzdata.js')).default;

let mismatches = 0;
function compare(lat, lon, tag) {
  let a;
  let b;
  try {
    a = original(lat, lon);
  } catch (e) {
    a = `ERR:${e.message}`;
  }
  try {
    b = vendored(lat, lon);
  } catch (e) {
    b = `ERR:${e.message}`;
  }
  if (a !== b) {
    mismatches += 1;
    if (mismatches <= 10) console.error(`不一致 [${tag}] (${lat}, ${lon}): 原=${a} 移植=${b}`);
  }
}

// 随机全球点
let seed = 20261214;
function rand() {
  // 固定种子的伪随机，保证可复现
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
}
for (let i = 0; i < samples; i++) {
  compare(rand() * 180 - 90, rand() * 360 - 180, 'random');
}

// 澳大利亚高密度网格（含州边界附近的 Broken Hill / Eucla / Lord Howe）
for (let lat = -44; lat <= -10; lat += 0.25) {
  for (let lon = 112; lon <= 160; lon += 0.25) {
    compare(lat, lon, 'au-grid');
  }
}

// 中国高密度网格
for (let lat = 18; lat <= 54; lat += 0.5) {
  for (let lon = 73; lon <= 135; lon += 0.5) {
    compare(lat, lon, 'cn-grid');
  }
}

if (mismatches > 0) {
  console.error(`验证失败：${mismatches} 个点不一致`);
  process.exit(2);
}
console.log(`验证通过：${samples} 随机点 + 澳洲/中国高密度网格，全部一致。`);
