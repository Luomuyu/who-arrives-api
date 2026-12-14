// /api/v1/resolve —— 硬件主接口（需求 5.1 / 5.2）。
// 处理顺序：限流 → 设备认证 → 请求体解析校验 → 双时区解析。
// IP 时区与设备时区全程独立解析，绝不混用。

import { MAX_BODY_BYTES } from '../config.js';
import { getClientIp, getIpVersion } from '../geo/client-ip.js';
import { getClientGeo } from '../geo/client-geo.js';
import { resolveIpTimezone } from '../timezone/ip-timezone.js';
import { resolveDeviceTimezone } from '../timezone/device-timezone.js';
import { jsonOk, jsonError, methodNotAllowed } from '../response/json.js';
import { verifyDeviceAuth } from '../security/auth.js';
import { readJsonBody, validateResolvePayload } from '../security/validation.js';
import { checkRateLimit, getRateLimitPerMinute } from '../security/rate-limit.js';

export async function handleResolveRequest(context) {
  const { request, env } = context;
  if (request.method !== 'POST') return methodNotAllowed('POST');

  const ip = getClientIp(request);
  const limit = checkRateLimit(ip || 'unknown', getRateLimitPerMinute(env));
  if (!limit.allowed) {
    return jsonError('RATE_LIMITED', '请求频率超限，请稍后重试。', {
      status: 429,
      headers: { 'retry-after': String(limit.retryAfterSeconds) },
    });
  }

  // 设备认证：AUTH_REQUIRED=1 时强制；未开启时匿名放行、无效凭证仍拒绝
  const auth = await verifyDeviceAuth(request, env);
  if (!auth.ok) return auth.response;

  const body = await readJsonBody(request, { maxBytes: MAX_BODY_BYTES });
  if (!body.ok) {
    return jsonError(body.error.code, body.error.message, { status: body.error.status });
  }
  const payload = validateResolvePayload(body.data);
  if (!payload.ok) {
    return jsonError(payload.error.code, payload.error.message, { status: payload.error.status });
  }

  const now = new Date();
  const geo = getClientGeo(request);
  const ipZone = resolveIpTimezone({ geo, now });
  const deviceZone = resolveDeviceTimezone({ device: payload.device, ipZone, now });

  return jsonOk({
    success: true,
    timestamp: now.toISOString(),
    ip: { address: ip, version: getIpVersion(ip) },
    geo,
    timezones: { ip: ipZone, device: deviceZone },
  });
}
