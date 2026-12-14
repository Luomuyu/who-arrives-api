// 设备实际所在地时区（需求 3.3）。
// 优先级：设备上报 IANA 时区 > 设备 GPS 坐标 > （显式开启时）IP 回退。
// 设备未提供任何信息时返回 not_configured，绝不把 IP 时区当作设备时区。

import { canonicalizeTimezone } from './validate-timezone.js';
import { timezoneForCoordinates } from './coordinate-timezone.js';
import { buildZoneResult } from './zone-result.js';

function notConfigured() {
  return {
    iana: null,
    utcOffsetMinutes: null,
    isDaylightSaving: null,
    localTime: null,
    source: null,
    status: 'not_configured',
  };
}

/**
 * @param {object} params
 * @param {{ timezone?: string, location?: { latitude: number, longitude: number }, allowIpFallback?: boolean }|null} params.device 已通过校验的设备输入
 * @param {object} params.ipZone 公网 IP 时区结果（用于显式 ip_fallback）
 * @param {Date} [params.now]
 */
export function resolveDeviceTimezone({ device, ipZone, now = new Date() } = {}) {
  const cfg = device || {};
  const hasTimezone = typeof cfg.timezone === 'string' && cfg.timezone.trim() !== '';
  const hasLocation =
    cfg.location &&
    Number.isFinite(cfg.location.latitude) &&
    Number.isFinite(cfg.location.longitude);

  // 先计算 GPS 结果：既可作为兜底，也在两者同时提供时用于交叉校验（需求 3.3）
  let gpsLookup = null;
  if (hasLocation) {
    gpsLookup = timezoneForCoordinates(cfg.location.latitude, cfg.location.longitude);
  }

  // 方式 A：设备直接上报 IANA 时区（优先）
  if (hasTimezone) {
    const canonical = canonicalizeTimezone(cfg.timezone);
    if (!canonical) {
      return { ...notConfigured(), status: 'invalid_timezone' };
    }
    const result = buildZoneResult({
      lookup: { iana: canonical, status: 'success' },
      source: 'device',
      now,
    });
    if (gpsLookup && gpsLookup.status === 'success') {
      const gpsResult = buildZoneResult({ lookup: gpsLookup, source: 'gps', now });
      result.validation = { gpsIana: gpsResult.iana, matches: gpsResult.iana === result.iana };
    }
    return result;
  }

  // 方式 B：GPS 坐标
  if (gpsLookup) {
    if (gpsLookup.status === 'success') {
      return buildZoneResult({ lookup: gpsLookup, source: 'gps', now });
    }
    return { ...notConfigured(), source: 'gps', status: gpsLookup.status };
  }

  // 显式开启的 IP 回退（默认关闭；结果必须标注 ip_fallback，需求 3.3）
  if (cfg.allowIpFallback === true && ipZone && ipZone.status === 'success' && ipZone.iana) {
    return { ...ipZone, source: 'ip_fallback' };
  }

  return notConfigured();
}
