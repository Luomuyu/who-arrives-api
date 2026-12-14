// /api/v1/health —— 运行状态与运行时时区能力自检（需求 4.2 / 8）。
// 现场计算 8 个必需时区的 Offset 与夏令时状态，作为生产环境的实时验证证据。

import { SERVICE_NAME, SERVICE_VERSION, API_VERSION, HEALTH_SAMPLE_ZONES } from '../config.js';
import { getZoneOffsetMinutes, isDaylightSaving, getLocalTimeIso, getIntlCapabilities } from '../timezone/offset.js';
import { DATA_VERSION, GENERATED_AT } from '../timezone/tzdata.js';
import { getAuthStatus } from '../security/auth.js';
import { jsonOk, methodNotAllowed } from '../response/json.js';

export function handleHealthRequest(context) {
  const { request, env } = context;
  if (request.method !== 'GET') return methodNotAllowed('GET');

  const caps = getIntlCapabilities();
  const now = new Date();
  const zones = HEALTH_SAMPLE_ZONES.map((iana) => {
    try {
      return {
        iana,
        utcOffsetMinutes: getZoneOffsetMinutes(iana, now),
        isDaylightSaving: isDaylightSaving(iana, now),
        localTime: getLocalTimeIso(iana, now),
      };
    } catch {
      return { iana, utcOffsetMinutes: null, isDaylightSaving: null, localTime: null };
    }
  });

  return jsonOk({
    success: true,
    service: SERVICE_NAME,
    version: SERVICE_VERSION,
    apiVersion: API_VERSION,
    status: caps.sampleZoneCheck ? 'ok' : 'degraded',
    timestamp: now.toISOString(),
    runtime: {
      tzEngine: {
        ...caps,
        tzData: { vendor: 'tz-lookup', version: DATA_VERSION, generatedAt: GENERATED_AT },
      },
    },
    auth: getAuthStatus(env),
    zones,
  });
}
