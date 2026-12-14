// 设备认证（需求 9.6 / 9.7 / 9.8）。
// 每台设备持有独立凭证：deviceId + 每设备独立随机密钥（存于环境变量
// DEVICE_CREDENTIALS，JSON 对象），而非所有设备共用的明文全局密钥。
//
// 请求头格式：
//   Authorization: Device <deviceId>:<unixSeconds>:<hex-hmac-sha256>
// 签名消息：`${method}:${pathname}:${deviceId}:${unixSeconds}`
// 时钟偏差容忍 ±300 秒（防重放），密钥与凭证绝不出现在响应与日志中。
//
// AUTH_REQUIRED=1 时强制认证（fail-closed）；未开启时：无认证头允许匿名，
// 但带了认证头就必须验证通过——失败的认证尝试不会静默放行。

import { jsonError } from '../response/json.js';
import { AUTH_TIMESTAMP_WINDOW_SECONDS } from '../config.js';

const AUTH_HEADER_RE = /^Device\s+([A-Za-z0-9._:@-]{1,64}):(\d{10}):([0-9a-f]{64})$/i;
const textEncoder = new TextEncoder();

function parseCredentials(env) {
  const raw = env && env.DEVICE_CREDENTIALS;
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const map = new Map();
    for (const [deviceId, secret] of Object.entries(parsed)) {
      // 密钥要求 ≥32 字符（建议 openssl rand -hex 32 生成的 64 位十六进制）
      if (typeof deviceId === 'string' && typeof secret === 'string' && secret.length >= 32) {
        map.set(deviceId, secret);
      }
    }
    return map.size > 0 ? map : null;
  } catch {
    return null;
  }
}

export function isAuthRequired(env) {
  const value = env && env.AUTH_REQUIRED;
  return value === '1' || value === 'true';
}

// /api/v1/health 用于暴露认证配置状态（不含任何密钥内容，需求 9.7）。
export function getAuthStatus(env) {
  const credentials = parseCredentials(env);
  return {
    required: isAuthRequired(env),
    credentialsConfigured: credentials !== null,
    credentialCount: credentials ? credentials.size : 0,
  };
}

function toHex(bytes) {
  let out = '';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, textEncoder.encode(message));
  return toHex(new Uint8Array(signature));
}

// 常数时间比较，避免时序侧信道。
function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function unauthorized(message) {
  return { ok: false, response: jsonError('UNAUTHORIZED', message, { status: 401 }) };
}

/**
 * @returns {Promise<{ ok: true, deviceId: string|null, anonymous?: boolean } |
 *                   { ok: false, response: Response }>}
 */
export async function verifyDeviceAuth(request, env) {
  const header = request.headers.get('authorization') || '';
  const required = isAuthRequired(env);
  const credentials = parseCredentials(env);

  // 声明强制认证但未配置任何凭证，属于部署配置错误，无论有无认证头都拒绝（fail-closed）
  if (required && credentials === null) {
    return { ok: false, response: jsonError('AUTH_MISCONFIGURED', '已开启 AUTH_REQUIRED 但未配置 DEVICE_CREDENTIALS。', { status: 500 }) };
  }

  if (!header) {
    if (required) {
      return unauthorized('缺少设备认证头。');
    }
    return { ok: true, deviceId: null, anonymous: true };
  }

  const match = AUTH_HEADER_RE.exec(header.trim());
  if (!match) {
    return unauthorized('认证头格式错误，期望 "Device <deviceId>:<unixSeconds>:<hex-hmac>"。');
  }
  const [, deviceId, timestampStr, signature] = match;

  const secret = credentials && credentials.get(deviceId);
  if (!secret) {
    return unauthorized('未知设备。');
  }

  const timestampSeconds = Number(timestampStr);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestampSeconds) > AUTH_TIMESTAMP_WINDOW_SECONDS) {
    return unauthorized('认证时间戳超出允许偏差，请检查设备时钟。');
  }

  const pathname = new URL(request.url).pathname;
  const message = `${request.method.toUpperCase()}:${pathname}:${deviceId}:${timestampSeconds}`;
  const expected = await hmacSha256Hex(secret, message);
  if (!constantTimeEqual(expected, signature.toLowerCase())) {
    return unauthorized('签名无效。');
  }
  return { ok: true, deviceId };
}
