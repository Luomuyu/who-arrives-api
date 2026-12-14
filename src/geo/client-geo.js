// EdgeOne GEO 信息读取与归一化。
// EdgeOne 提供的 GEO 不含 IANA 时区字段（需求 2.2），本模块只做字段归一化，
// 时区推断一律由 src/timezone 完成。

function toNumberOrNull(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toTrimmedStringOrNull(value) {
  if (typeof value !== 'string') return null;
  const t = value.trim();
  return t === '' ? null : t;
}

export function getClientGeo(request) {
  const geo = request.eo && request.eo.geo;
  if (!geo || typeof geo !== 'object') return null;
  return {
    asn: toNumberOrNull(geo.asn),
    continent: toTrimmedStringOrNull(geo.continent),
    countryCode: toTrimmedStringOrNull(geo.countryCodeAlpha2),
    countryName: toTrimmedStringOrNull(geo.countryName),
    region: toTrimmedStringOrNull(geo.regionName),
    regionCode: toTrimmedStringOrNull(geo.regionCode),
    city: toTrimmedStringOrNull(geo.cityName),
    latitude: toNumberOrNull(geo.latitude),
    longitude: toNumberOrNull(geo.longitude),
  };
}
