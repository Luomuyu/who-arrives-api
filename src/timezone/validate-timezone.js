// IANA 时区名校验与规范化。
// 严格拒绝 "UTC+10" 这类固定偏移写法（需求 3.1）；
// 主路径用运行时 Intl.supportedValuesOf('timeZone')（与实际计算引擎同源），
// 引擎缺失时回退到 vendored tz-lookup 时区名列表（TZLIST）。

import { TZLIST } from './tzdata.js';

// 匹配 "UTC+10"、"GMT-5"、"+08:00" 等固定偏移或纯数字写法。
const OFFSET_LIKE_RE = /^(?:[+-]\d|UTC\s*[+-]|GMT\s*[+-])/i;

let supportedZones = null;

function getSupportedZones() {
  if (supportedZones) return supportedZones;
  const map = new Map(); // 小写名 → 规范拼写
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.supportedValuesOf === 'function') {
      for (const zone of Intl.supportedValuesOf('timeZone')) {
        map.set(zone.toLowerCase(), zone);
      }
    }
  } catch {
    // 忽略，走 TZLIST 兜底
  }
  if (map.size === 0) {
    for (const zone of TZLIST) {
      map.set(zone.toLowerCase(), zone);
    }
  }
  supportedZones = map;
  return map;
}

// 中国大陆已废弃的历史别名（IANA link），先归一到现行区名再校验。
const LEGACY_ZONE_ALIASES = new Map([
  ['asia/chongqing', 'Asia/Shanghai'],
  ['asia/chungking', 'Asia/Shanghai'],
  ['asia/harbin', 'Asia/Shanghai'],
  ['asia/urumqi', 'Asia/Urumqi'], // 仍为现行区名，仅规范大小写；民用时间归一在 china.js
  ['asia/kashgar', 'Asia/Urumqi'],
  ['prc', 'Asia/Shanghai'],
]);

function applyLegacyAlias(name) {
  return LEGACY_ZONE_ALIASES.get(name.toLowerCase()) || null;
}

// 合法时返回规范 IANA 拼写，非法返回 null。
export function canonicalizeTimezone(input) {
  if (typeof input !== 'string') return null;
  const name = input.trim();
  if (name === '' || name.length > 128) return null;
  if (OFFSET_LIKE_RE.test(name)) return null;

  const alias = applyLegacyAlias(name);
  const target = alias || name;

  const map = getSupportedZones();
  if (map.size > 0) {
    return map.get(target.toLowerCase()) || null;
  }

  // 最后兜底：用 DateTimeFormat 试探（理论上到不了这里）
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: target });
    return target;
  } catch {
    return null;
  }
}

export function isValidIanaTimezone(input) {
  return canonicalizeTimezone(input) !== null;
}
