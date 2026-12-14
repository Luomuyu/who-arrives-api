// 请求体读取与 /resolve 载荷校验（需求 5 / 9.2 / 9.4 / 11.5）。

import { MAX_BODY_BYTES } from '../config.js';

/**
 * 读取并解析 JSON 请求体。
 * 空请求体按 `{}` 处理，方便硬件首次接入只验证网络与 IP 时区。
 */
export async function readJsonBody(request, { maxBytes = MAX_BODY_BYTES } = {}) {
  let text;
  try {
    text = await request.text();
  } catch {
    // EdgeOne 对超 1 MB 的 body 抛异常；统一按过大处理
    return { ok: false, error: { code: 'BODY_TOO_LARGE', status: 413, message: '请求体读取失败或超过平台限制。' } };
  }
  if (typeof text !== 'string' || text.trim() === '') {
    return { ok: true, data: {} };
  }
  const byteLength = new TextEncoder().encode(text).length;
  if (byteLength > maxBytes) {
    return { ok: false, error: { code: 'BODY_TOO_LARGE', status: 413, message: `请求体超过 ${maxBytes} 字节限制。` } };
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: { code: 'INVALID_JSON', status: 400, message: '请求体不是合法 JSON。' } };
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: { code: 'INVALID_BODY', status: 400, message: '请求体必须是 JSON 对象。' } };
  }
  return { ok: true, data };
}

function invalid(message) {
  return { ok: false, error: { code: 'INVALID_BODY', status: 400, message } };
}

/**
 * 校验 /resolve 的 device 载荷。
 * 通过后返回白名单字段副本；非法时区字符串不在本层拒绝，
 * 由 device-timezone 以 invalid_timezone 状态返回（需求 5.4）。
 *
 * @returns {{ ok: true, device: object|null } | { ok: false, error: {code,status,message} }}
 */
export function validateResolvePayload(data) {
  const raw = data ? data.device : undefined;
  if (raw === undefined) return { ok: true, device: null };
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return invalid('device 必须是对象。');
  }

  const device = {};

  if (raw.id !== undefined) {
    if (typeof raw.id !== 'string' || !/^[\x21-\x7E]{1,64}$/.test(raw.id)) {
      return invalid('device.id 必须是 1-64 个可见 ASCII 字符。');
    }
    device.id = raw.id;
  }

  if (raw.market !== undefined) {
    if (typeof raw.market !== 'string' || !/^[A-Z]{2}$/.test(raw.market)) {
      return invalid('device.market 必须是两位大写字母的 ISO 3166 alpha-2 代码，例如 CN、AU。');
    }
    device.market = raw.market;
  }

  if (raw.timezone !== undefined) {
    if (typeof raw.timezone !== 'string' || raw.timezone.length === 0 || raw.timezone.length > 128) {
      return invalid('device.timezone 必须是 1-128 字符的字符串，例如 "Australia/Sydney"。');
    }
    device.timezone = raw.timezone;
  }

  if (raw.location !== undefined) {
    const loc = raw.location;
    if (loc === null || typeof loc !== 'object' || Array.isArray(loc)) {
      return invalid('device.location 必须是对象。');
    }
    const { latitude, longitude } = loc;
    if (typeof latitude !== 'number' || !Number.isFinite(latitude) ||
        typeof longitude !== 'number' || !Number.isFinite(longitude)) {
      return invalid('device.location.latitude 与 longitude 必须是数字。');
    }
    if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      return {
        ok: false,
        error: {
          code: 'INVALID_COORDINATES',
          status: 400,
          message: '坐标超出范围：latitude 需在 [-90, 90]，longitude 需在 [-180, 180]。',
        },
      };
    }
    device.location = { latitude, longitude };
  }

  if (raw.allowIpFallback !== undefined) {
    if (typeof raw.allowIpFallback !== 'boolean') {
      return invalid('device.allowIpFallback 必须是布尔值。');
    }
    device.allowIpFallback = raw.allowIpFallback;
  }

  return { ok: true, device };
}
