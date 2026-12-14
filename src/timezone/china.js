// 中国大陆时区策略（需求 3.4）。
// 中国大陆全境（含新疆、西藏）统一使用 UTC+8 北京民用时间，不实施夏令时。
// IANA 数据库中存在 Asia/Urumqi、Asia/Chongqing 等历史区名/别名，
// 但其民用时间与 Asia/Shanghai 一致，这里统一归一化到 Asia/Shanghai，
// 并在响应中以 normalizedFrom 字段留痕，保证结果可审计。

export const CHINA_DEFAULT_ZONE = 'Asia/Shanghai';

// 归一化目标涵盖的 IANA 区名（现行历史别名均在 validate-timezone.js 中先规范化）。
const CHINA_ZONE_ALIASES = new Set(['Asia/Urumqi']);

export function normalizeChinaZone(iana) {
  return iana && CHINA_ZONE_ALIASES.has(iana) ? CHINA_DEFAULT_ZONE : null;
}

export function isChinaCountryCode(countryCode) {
  return countryCode === 'CN';
}
