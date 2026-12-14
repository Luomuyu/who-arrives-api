// 将 tz-lookup（https://github.com/darkskyapp/tz-lookup）的 tz.js 转换为
// 本项目自包含的 ESM 模块 src/timezone/tzdata.js。
//
// 用法：
//   node tools/vendor-tzdata.mjs <tz.js 路径> [--version x.y.z]
//
// tz-lookup 数据本身是 73 KB 左右的字符串 + IANA 时区名列表，远小于
// Edge Functions 5 MB 的代码包限制。刷新数据时下载新版 tz-lookup 后重跑本脚本。

import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const inputArg = args.find((a) => !a.startsWith('--'));
const versionFlagIdx = args.indexOf('--version');
const tzVersion = versionFlagIdx >= 0 ? args[versionFlagIdx + 1] : 'unknown';

if (!inputArg) {
  console.error('用法: node tools/vendor-tzdata.mjs <tz.js 路径> [--version x.y.z]');
  console.error('获取 tz.js: npm pack tz-lookup 后解包，或 npm i tz-lookup 到临时目录。');
  process.exit(1);
}

const inputPath = path.resolve(inputArg);
const src = fs.readFileSync(inputPath, 'utf8');

// 1) 剥掉 CommonJS 导出尾巴（兼容模板版与压缩版两种形态）。
let body = src.trim();
let fnName = null;

const minified = /"undefined"!=typeof module&&\(module\.exports=(\w+)\);?\s*$/.exec(body);
const template = /if\(typeof module\s*!==\s*"undefined"\)\s*\{\s*module\.exports\s*=\s*(\w+)\s*;?\s*\}\s*$/.exec(body);
const m = minified || template;
if (m) {
  fnName = m[1];
  body = body.slice(0, m.index).trimEnd();
}
if (!fnName) {
  console.error('未能定位 module.exports 尾巴，tz.js 版本形态可能已变化，请人工检查。');
  process.exit(2);
}

// 2) 提取时区名列表（TZLIST），作为 Intl 能力缺失时的兜底校验列表。
//    形态为 =["Africa/Abidjan","Africa/Accra",...]。
const candidates = [...body.matchAll(/=\[(?:"[^"]+"(?:,"[^"]+")*)\]/g)];
let zones = null;
for (const c of candidates) {
  const list = c[0].slice(2, -1).split(',').map((s) => s.replace(/^"|"$/g, ''));
  const zoneLike = list.filter((s) => s.includes('/') || s.startsWith('Etc/'));
  if (list.length >= 30 && zoneLike.length / list.length > 0.8) {
    zones = [...new Set(list)].sort();
    break;
  }
}
if (!zones) {
  console.error('未能从 tz.js 中提取时区名列表（TZLIST）。');
  process.exit(3);
}

// 3) 写出 ESM 模块。
const generatedAt = new Date().toISOString();
const out = `// ============================================================
// 坐标 → IANA 时区查询（算法 + 数据），由 tools/vendor-tzdata.mjs 自动生成。
// 请勿手工编辑；刷新方式见 README「时区数据更新」。
//
// 来源: tz-lookup v${tzVersion} — https://github.com/darkskyapp/tz-lookup
// 许可: CC0 1.0 Universal（原始 LICENSE 见同目录 tz-lookup.LICENSE）
// 说明: 该数据集以 IANA 时区边界绘制（基于 timezone-boundary-builder），
//       内含完整的省/州边界细节（如 Australia/Broken_Hill、Australia/Eucla）。
// 生成时间: ${generatedAt}
// ============================================================

${body}

export default ${fnName};

// 数据集覆盖的全部 IANA 时区名（Intl.supportedValuesOf 不可用时的兜底校验列表）。
export const TZLIST = ${JSON.stringify(zones)};

export const DATA_VERSION = '${tzVersion}';
export const GENERATED_AT = '${generatedAt}';
`;

const outPath = path.resolve('src/timezone/tzdata.js');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, out);

// 4) 复制原始许可文件。
const licenseCandidates = ['LICENSE', 'LICENSE.md', 'LICENCE'];
const licenseSrc = licenseCandidates
  .map((f) => path.join(path.dirname(inputPath), f))
  .find((p) => fs.existsSync(p));
if (licenseSrc) {
  fs.copyFileSync(licenseSrc, path.resolve('src/timezone/tz-lookup.LICENSE'));
}

console.log(`已生成 ${outPath}`);
console.log(`函数名: ${fnName}, 时区名数量: ${zones.length}, 许可文件: ${licenseSrc ? '已复制' : '未找到'}`);
