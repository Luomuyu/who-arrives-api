// 测试工具：构造模拟的 EdgeOne 请求上下文与 HMAC 签名。

export function makeRequest(path, { method = 'GET', body, headers = {}, eo } = {}) {
  const url = `https://time.luomuyu.xyz${path}`;
  const init = { method, headers };
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const request = new Request(url, init);
  if (eo) request.eo = eo;
  return request;
}

export function makeContext(request, env = {}) {
  return { request, env, params: {} };
}

// 悉尼 GEO 样例（需求 5.1 示例同源）
export function sydneyGeo(overrides = {}) {
  return {
    asn: 1221,
    continent: 'OC',
    countryName: 'Australia',
    countryCodeAlpha2: 'AU',
    countryCodeAlpha3: 'AUS',
    regionName: 'New South Wales',
    regionCode: 'NSW',
    cityName: 'Sydney',
    latitude: -33.8688,
    longitude: 151.2093,
    ...overrides,
  };
}

export function makeEo({ clientIp = '203.0.113.10', geo = sydneyGeo() } = {}) {
  return { clientIp, geo };
}

export async function hmacSha256Hex(secret, message) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function deviceAuthHeader(deviceId, secret, path, method = 'POST', timestampSeconds) {
  const ts = timestampSeconds ?? Math.floor(Date.now() / 1000);
  const message = `${method.toUpperCase()}:${path}:${deviceId}:${ts}`;
  return hmacSha256Hex(secret, message).then((sig) => `Device ${deviceId}:${ts}:${sig}`);
}

export async function jsonOf(response) {
  return response.json();
}
