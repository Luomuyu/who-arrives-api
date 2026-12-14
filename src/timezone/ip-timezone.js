// 公网 IP 时区（需求 3.2）。
// 描述的是网络出口位置的时区，绝不与设备实际安装地时区混用。
// 路径一（首选）：EdgeOne GEO 坐标 → 精确边界查询；
// 路径二（回退）：坐标缺失但国家/一级行政区与时区严格一一对应时保守推断，
//   仅覆盖中国大陆（全境 UTC+8 民用时间）与澳大利亚各州/领地，
//   并在结果中以 detail 标注回退方式。

import { timezoneForCoordinates } from './coordinate-timezone.js';
import { buildZoneResult } from './zone-result.js';
import { isChinaCountryCode, CHINA_DEFAULT_ZONE } from './china.js';

// 澳大利亚时区与州/领地边界完全一致（Broken Hill、Eucla、Lord Howe 除外——
// 这三处必须走坐标路径才能命中精确边界）。
const AU_REGION_ZONES = {
  NSW: 'Australia/Sydney',
  ACT: 'Australia/Sydney',
  JBT: 'Australia/Sydney', // Jervis Bay
  VIC: 'Australia/Melbourne',
  QLD: 'Australia/Brisbane',
  SA: 'Australia/Adelaide',
  WA: 'Australia/Perth',
  TAS: 'Australia/Hobart',
  NT: 'Australia/Darwin',
};

export function resolveIpTimezone({ geo, now = new Date() } = {}) {
  if (geo && geo.latitude != null && geo.longitude != null) {
    const lookup = timezoneForCoordinates(geo.latitude, geo.longitude);
    return buildZoneResult({ lookup, source: 'ip_geo', now });
  }

  // 坐标缺失时的保守回退
  if (geo && isChinaCountryCode(geo.countryCode)) {
    return buildZoneResult({
      lookup: { iana: CHINA_DEFAULT_ZONE, status: 'success', detail: 'country_fallback' },
      source: 'ip_geo',
      now,
    });
  }
  if (geo && geo.countryCode === 'AU') {
    const zone = AU_REGION_ZONES[geo.regionCode];
    if (zone) {
      return buildZoneResult({
        lookup: { iana: zone, status: 'success', detail: 'region_fallback' },
        source: 'ip_geo',
        now,
      });
    }
  }

  return {
    iana: null,
    utcOffsetMinutes: null,
    isDaylightSaving: null,
    localTime: null,
    source: null,
    status: 'lookup_failed',
  };
}
