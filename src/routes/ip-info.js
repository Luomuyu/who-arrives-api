// /api/v1/info 与 /api/v1/timezone 的共同实现（需求 5.3）。
// info 返回 IP + GEO + IP 时区；timezone 只返回 IP + IP 时区。

import { getClientIp, getIpVersion } from '../geo/client-ip.js';
import { getClientGeo } from '../geo/client-geo.js';
import { resolveIpTimezone } from '../timezone/ip-timezone.js';
import { jsonOk, jsonError, methodNotAllowed } from '../response/json.js';
import { checkRateLimit, getRateLimitPerMinute } from '../security/rate-limit.js';

export function handleIpInfoRequest(context, { includeGeo }) {
  const { request, env } = context;
  if (request.method !== 'GET') return methodNotAllowed('GET');

  const ip = getClientIp(request);
  const limit = checkRateLimit(ip || 'unknown', getRateLimitPerMinute(env));
  if (!limit.allowed) {
    return jsonError('RATE_LIMITED', '请求频率超限，请稍后重试。', {
      status: 429,
      headers: { 'retry-after': String(limit.retryAfterSeconds) },
    });
  }

  const geo = getClientGeo(request);
  const timezone = resolveIpTimezone({ geo });

  return jsonOk({
    success: true,
    timestamp: new Date().toISOString(),
    ip: { address: ip, version: getIpVersion(ip) },
    ...(includeGeo ? { geo } : {}),
    timezone,
  });
}
