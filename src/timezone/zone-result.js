// 把「查找结果」加工成 API 响应中的时区对象：
// 归一化中国民用时间、计算 UTC Offset / 夏令时 / 当地时间。
// 任何一步失败都返回明确的失败状态，绝不伪造结果（需求 3.2 / 5.4）。

import { getZoneOffsetMinutes, isDaylightSaving, getLocalTimeIso } from './offset.js';
import { normalizeChinaZone } from './china.js';

function emptyZoneResult(status) {
  return {
    iana: null,
    utcOffsetMinutes: null,
    isDaylightSaving: null,
    localTime: null,
    source: null,
    status,
  };
}

/**
 * @param {object} params
 * @param {{ iana: string|null, status: string, detail?: string }} params.lookup 坐标或名称查找结果
 * @param {string} params.source 'ip_geo' | 'device' | 'gps'
 * @param {Date} [params.now]
 */
export function buildZoneResult({ lookup, source, now = new Date() }) {
  if (!lookup || lookup.status !== 'success' || !lookup.iana) {
    return emptyZoneResult(lookup ? lookup.status : 'lookup_failed');
  }

  let iana = lookup.iana;
  let normalizedFrom = null;
  const replacement = normalizeChinaZone(iana);
  if (replacement && replacement !== iana) {
    normalizedFrom = iana; // 记录归一化前的原始区名
    iana = replacement;
  }

  let utcOffsetMinutes;
  let isDst;
  let localTime;
  try {
    utcOffsetMinutes = getZoneOffsetMinutes(iana, now);
    isDst = isDaylightSaving(iana, now);
    localTime = getLocalTimeIso(iana, now);
  } catch {
    // Intl 能力异常：给出名字但明确标注计算失败，不编造偏移量
    return { ...emptyZoneResult('lookup_failed'), iana, source };
  }

  return {
    iana,
    utcOffsetMinutes,
    isDaylightSaving: isDst,
    localTime,
    source,
    status: 'success',
    ...(normalizedFrom ? { normalizedFrom } : {}),
    ...(lookup.detail ? { detail: lookup.detail } : {}),
  };
}
