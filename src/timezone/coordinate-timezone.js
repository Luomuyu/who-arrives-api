// 坐标 → IANA 时区查询（自维护边界数据库，方案 B，见 docs/timezone-design.md）。
// 数据来自 vendored tz-lookup（基于 timezone-boundary-builder 绘制的真实时区边界，
// 精确覆盖 Australia/Broken_Hill、Australia/Eucla、Australia/Lord_Howe 等州内特例），
// 无外部网络调用，中国大陆与澳大利亚网络环境均无额外依赖（需求 7.2 / 7.3）。

import tzLookup from './tzdata.js';
import { createMemoryCache } from '../cache/memory.js';

// 以约 1.1 km 网格（小数点后 2 位）做缓存键，远小于任何时区边界的最小宽度。
const coordCache = createMemoryCache({ maxEntries: 4096, ttlMs: 24 * 60 * 60 * 1000 });

function isFiniteInRange(value, min, max) {
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max;
}

/**
 * @returns {{ iana: string|null, status: 'success'|'invalid_coordinates'|'unsupported_location' }}
 */
export function timezoneForCoordinates(latitude, longitude) {
  if (!isFiniteInRange(latitude, -90, 90) || !isFiniteInRange(longitude, -180, 180)) {
    return { iana: null, status: 'invalid_coordinates' };
  }
  const lat = Number(latitude);
  const lon = Number(longitude);
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cached = coordCache.get(key);
  if (cached !== undefined) return cached;

  let iana = null;
  try {
    iana = tzLookup(lat, lon);
  } catch {
    // tz-lookup 仅对越界坐标抛错，前面已校验，理论上不可达
    return { iana: null, status: 'invalid_coordinates' };
  }
  const result = iana
    ? { iana, status: 'success' }
    : { iana: null, status: 'unsupported_location' };
  coordCache.set(key, result);
  return result;
}
