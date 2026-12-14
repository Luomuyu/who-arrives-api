// API 层测试：路由处理器的请求→响应行为（需求 5 / 11.5）。
// 通过为 Request 对象注入模拟的 request.eo，在 Node 中完整驱动业务逻辑；
// 真实 request.eo 字段的注入与路由匹配由 EdgeOne 平台完成（见 docs/deployment.md 部署自检）。

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { handleHealthRequest } from '../src/routes/health.js';
import { handleIpInfoRequest } from '../src/routes/ip-info.js';
import { handleResolveRequest } from '../src/routes/resolve.js';
import { handleRootRequest } from '../src/routes/root.js';
import { handleNotFoundRequest } from '../src/routes/not-found.js';
import { makeRequest, makeContext, makeEo, sydneyGeo, deviceAuthHeader, jsonOf } from './helpers.js';

const TEST_SECRET = 'a'.repeat(64); // 32 字节 hex
const AUTH_ENV = {
  AUTH_REQUIRED: '1',
  DEVICE_CREDENTIALS: JSON.stringify({ 'device-test': TEST_SECRET }),
};

test('GET /api/v1/health：运行状态、时区能力与样例计算', async () => {
  const res = handleHealthRequest(makeContext(makeRequest('/api/v1/health')));
  assert.equal(res.status, 200);
  const body = await jsonOf(res);
  assert.equal(body.success, true);
  assert.equal(body.status, 'ok');
  assert.equal(body.runtime.tzEngine.sampleZoneCheck, true);
  assert.equal(body.runtime.tzEngine.tzData.vendor, 'tz-lookup');
  assert.equal(body.zones.length, 8);
  const byName = Object.fromEntries(body.zones.map((z) => [z.iana, z]));
  assert.equal(byName['Asia/Shanghai'].utcOffsetMinutes, 480);
  assert.equal(byName['Asia/Shanghai'].isDaylightSaving, false);
  assert.ok([600, 660].includes(byName['Australia/Sydney'].utcOffsetMinutes));
  assert.ok([600, 630, 660].includes(byName['Australia/Adelaide'].utcOffsetMinutes));
});

test('GET /api/v1/health：暴露认证配置状态但不暴露密钥', async () => {
  const body = await jsonOf(handleHealthRequest(makeContext(makeRequest('/api/v1/health'), AUTH_ENV)));
  assert.equal(body.auth.required, true);
  assert.equal(body.auth.credentialsConfigured, true);
  assert.equal(JSON.stringify(body).includes(TEST_SECRET), false);
});

test('GET /api/v1/info：返回 IP、GEO 与 IP 时区', async () => {
  const res = handleIpInfoRequest(makeContext(makeRequest('/api/v1/info', { eo: makeEo() })), { includeGeo: true });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await jsonOf(res);
  assert.deepEqual(Object.keys(body).sort(), ['geo', 'ip', 'success', 'timestamp', 'timezone']);
  assert.equal(body.success, true);
  assert.equal(body.ip.address, '203.0.113.10');
  assert.equal(body.ip.version, 4);
  assert.equal(body.geo.countryCode, 'AU');
  assert.equal(body.geo.city, 'Sydney');
  assert.equal(body.timezone.status, 'success');
  assert.equal(body.timezone.iana, 'Australia/Sydney');
  assert.equal(body.timezone.source, 'ip_geo');
  assert.equal(typeof body.timezone.utcOffsetMinutes, 'number');
  assert.equal(typeof body.timezone.isDaylightSaving, 'boolean');
  assert.match(body.timezone.localTime, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
});

test('GET /api/v1/timezone：轻量响应，不含 GEO', async () => {
  const body = await jsonOf(
    handleIpInfoRequest(makeContext(makeRequest('/api/v1/timezone', { eo: makeEo() })), { includeGeo: false }),
  );
  assert.deepEqual(Object.keys(body).sort(), ['ip', 'success', 'timestamp', 'timezone']);
  assert.equal(body.timezone.iana, 'Australia/Sydney');
});

test('GET /api/v1/info：GEO 缺失时返回明确失败状态，不伪造时区', async () => {
  const body = await jsonOf(
    handleIpInfoRequest(makeContext(makeRequest('/api/v1/info', { eo: { clientIp: '203.0.113.10', geo: null } })), { includeGeo: true }),
  );
  assert.equal(body.success, true);
  assert.equal(body.timezone.status, 'lookup_failed');
  assert.equal(body.timezone.iana, null);
  assert.equal(body.timezone.utcOffsetMinutes, null);
});

test('GET /api/v1/info：完全无 eo（本地直连调试）时不抛错', async () => {
  const res = handleIpInfoRequest(makeContext(makeRequest('/api/v1/info')), { includeGeo: true });
  assert.equal(res.status, 200);
  const body = await jsonOf(res);
  assert.equal(body.ip.address, null);
  assert.equal(body.timezone.status, 'lookup_failed');
});

test('POST /api/v1/resolve：设备上报 IANA 时区（标准响应结构）', async () => {
  const res = await handleResolveRequest(
    makeContext(
      makeRequest('/api/v1/resolve', {
        method: 'POST',
        eo: makeEo(),
        body: { device: { id: 'device-001', market: 'AU', timezone: 'Australia/Sydney' } },
      }),
    ),
  );
  assert.equal(res.status, 200);
  const body = await jsonOf(res);
  assert.deepEqual(Object.keys(body).sort(), ['geo', 'ip', 'success', 'timestamp', 'timezones']);
  assert.equal(body.success, true);
  assert.equal(body.timezones.ip.iana, 'Australia/Sydney');
  assert.equal(body.timezones.ip.source, 'ip_geo');
  assert.equal(body.timezones.device.status, 'success');
  assert.equal(body.timezones.device.iana, 'Australia/Sydney');
  assert.equal(body.timezones.device.source, 'device');
  for (const key of ['iana', 'utcOffsetMinutes', 'isDaylightSaving', 'source', 'status']) {
    assert.ok(key in body.timezones.ip, `timezones.ip 缺少字段 ${key}`);
    assert.ok(key in body.timezones.device, `timezones.device 缺少字段 ${key}`);
  }
});

test('POST /api/v1/resolve：GPS 模式', async () => {
  const body = await jsonOf(
    await handleResolveRequest(
      makeContext(
        makeRequest('/api/v1/resolve', {
          method: 'POST',
          eo: makeEo({ geo: sydneyGeo({ regionCode: 'QLD', cityName: 'Brisbane', latitude: -27.4698, longitude: 153.0251 }) }),
          body: { device: { id: 'device-002', market: 'AU', location: { latitude: -27.4698, longitude: 153.0251 } } },
        }),
      ),
    ),
  );
  assert.equal(body.timezones.device.source, 'gps');
  assert.equal(body.timezones.device.iana, 'Australia/Brisbane');
});

test('POST /api/v1/resolve：设备时区与 GPS 同时存在时以设备配置为准并保留 GPS 校验', async () => {
  const body = await jsonOf(
    await handleResolveRequest(
      makeContext(
        makeRequest('/api/v1/resolve', {
          method: 'POST',
          eo: makeEo(),
          body: {
            device: {
              timezone: 'Australia/Brisbane',
              location: { latitude: -33.8688, longitude: 151.2093 },
            },
          },
        }),
      ),
    ),
  );
  assert.equal(body.timezones.device.iana, 'Australia/Brisbane');
  assert.equal(body.timezones.device.validation.gpsIana, 'Australia/Sydney');
  assert.equal(body.timezones.device.validation.matches, false);
});

test('POST /api/v1/resolve：非法 IANA 时区返回 invalid_timezone 状态而非 500', async () => {
  const body = await jsonOf(
    await handleResolveRequest(
      makeContext(
        makeRequest('/api/v1/resolve', {
          method: 'POST',
          eo: makeEo(),
          body: { device: { timezone: 'UTC+10' } },
        }),
      ),
    ),
  );
  assert.equal(body.success, true);
  assert.equal(body.timezones.device.status, 'invalid_timezone');
  assert.equal(body.timezones.device.iana, null);
});

test('POST /api/v1/resolve：未配置设备时区返回 not_configured，不偷用 IP 时区', async () => {
  const body = await jsonOf(
    await handleResolveRequest(
      makeContext(
        makeRequest('/api/v1/resolve', { method: 'POST', eo: makeEo(), body: { device: { id: 'device-003', market: 'AU' } } }),
      ),
    ),
  );
  assert.equal(body.success, true);
  assert.equal(body.timezones.device.status, 'not_configured');
  assert.equal(body.timezones.device.iana, null);
  assert.equal(body.timezones.ip.status, 'success'); // IP 时区独立可用
});

test('POST /api/v1/resolve：显式 allowIpFallback 时以 ip_fallback 标注返回', async () => {
  const body = await jsonOf(
    await handleResolveRequest(
      makeContext(
        makeRequest('/api/v1/resolve', {
          method: 'POST',
          eo: makeEo(),
          body: { device: { allowIpFallback: true } },
        }),
      ),
    ),
  );
  assert.equal(body.timezones.device.status, 'success');
  assert.equal(body.timezones.device.source, 'ip_fallback');
  assert.equal(body.timezones.device.iana, body.timezones.ip.iana);
});

test('POST /api/v1/resolve：GPS 坐标超范围返回 400 INVALID_COORDINATES', async () => {
  const res = await handleResolveRequest(
    makeContext(
      makeRequest('/api/v1/resolve', {
        method: 'POST',
        eo: makeEo(),
        body: { device: { location: { latitude: 91, longitude: 0 } } },
      }),
    ),
  );
  assert.equal(res.status, 400);
  const body = await jsonOf(res);
  assert.equal(body.success, false);
  assert.equal(body.error.code, 'INVALID_COORDINATES');
});

test('POST /api/v1/resolve：非法 JSON 返回 400 INVALID_JSON', async () => {
  const res = await handleResolveRequest(
    makeContext(makeRequest('/api/v1/resolve', { method: 'POST', eo: makeEo(), body: '{not-json' })),
  );
  assert.equal(res.status, 400);
  const body = await jsonOf(res);
  assert.equal(body.error.code, 'INVALID_JSON');
});

test('POST /api/v1/resolve：空请求体按空设备处理', async () => {
  const res = await handleResolveRequest(
    makeContext(makeRequest('/api/v1/resolve', { method: 'POST', eo: makeEo(), body: '' })),
  );
  assert.equal(res.status, 200);
  const body = await jsonOf(res);
  assert.equal(body.timezones.device.status, 'not_configured');
});

test('POST /api/v1/resolve：超过 16KB 的请求体返回 413', async () => {
  const res = await handleResolveRequest(
    makeContext(
      makeRequest('/api/v1/resolve', {
        method: 'POST',
        eo: makeEo(),
        body: JSON.stringify({ device: { id: 'x'.repeat(17 * 1024) } }),
      }),
    ),
  );
  assert.equal(res.status, 413);
  const body = await jsonOf(res);
  assert.equal(body.error.code, 'BODY_TOO_LARGE');
});

test('HTTP 方法约束：resolve 仅支持 POST，info/timezone/health 仅支持 GET', async () => {
  const wrong1 = await handleResolveRequest(makeContext(makeRequest('/api/v1/resolve', { eo: makeEo() })));
  assert.equal(wrong1.status, 405);
  const wrong2 = handleIpInfoRequest(makeContext(makeRequest('/api/v1/info', { method: 'POST', eo: makeEo() })), { includeGeo: true });
  assert.equal(wrong2.status, 405);
  const wrong3 = handleHealthRequest(makeContext(makeRequest('/api/v1/health', { method: 'POST' })));
  assert.equal(wrong3.status, 405);
});

test('未匹配路由返回 JSON 404', async () => {
  const res = handleNotFoundRequest(makeContext(makeRequest('/api/v1/unknown')));
  assert.equal(res.status, 404);
  const body = await jsonOf(res);
  assert.equal(body.success, false);
  assert.equal(body.error.code, 'NOT_FOUND');
});

test('GET / 返回服务目录', async () => {
  const body = await jsonOf(handleRootRequest(makeContext(makeRequest('/'))));
  assert.equal(body.success, true);
  assert.ok(body.endpoints.some((e) => e.path === '/api/v1/resolve'));
});

test('设备认证：AUTH_REQUIRED=1 时有效签名放行', async () => {
  const header = await deviceAuthHeader('device-test', TEST_SECRET, '/api/v1/resolve');
  const res = await handleResolveRequest(
    makeContext(
      makeRequest('/api/v1/resolve', {
        method: 'POST',
        headers: { authorization: header },
        eo: makeEo(),
        body: { device: { id: 'device-test', timezone: 'Australia/Sydney' } },
      }),
      AUTH_ENV,
    ),
  );
  assert.equal(res.status, 200);
  const body = await jsonOf(res);
  assert.equal(body.success, true);
});

test('设备认证：AUTH_REQUIRED=1 时缺失或错误凭证返回 401', async () => {
  const noHeader = await handleResolveRequest(
    makeContext(makeRequest('/api/v1/resolve', { method: 'POST', eo: makeEo(), body: {} }), AUTH_ENV),
  );
  assert.equal(noHeader.status, 401);

  const wrongSig = await handleResolveRequest(
    makeContext(
      makeRequest('/api/v1/resolve', {
        method: 'POST',
        headers: { authorization: `Device device-test:${Math.floor(Date.now() / 1000)}:${'0'.repeat(64)}` },
        eo: makeEo(),
        body: {},
      }),
      AUTH_ENV,
    ),
  );
  assert.equal(wrongSig.status, 401);

  const unknownDevice = await handleResolveRequest(
    makeContext(
      makeRequest('/api/v1/resolve', {
        method: 'POST',
        headers: { authorization: await deviceAuthHeader('device-x', TEST_SECRET, '/api/v1/resolve') },
        eo: makeEo(),
        body: {},
      }),
      AUTH_ENV,
    ),
  );
  assert.equal(unknownDevice.status, 401);
});

test('设备认证：过期时间戳（超过 ±300 秒）返回 401', async () => {
  const stale = Math.floor(Date.now() / 1000) - 400;
  const res = await handleResolveRequest(
    makeContext(
      makeRequest('/api/v1/resolve', {
        method: 'POST',
        headers: { authorization: await deviceAuthHeader('device-test', TEST_SECRET, '/api/v1/resolve', 'POST', stale) },
        eo: makeEo(),
        body: {},
      }),
      AUTH_ENV,
    ),
  );
  assert.equal(res.status, 401);
});

test('设备认证：AUTH_REQUIRED=1 但未配置凭证时 fail-closed 返回 500', async () => {
  const res = await handleResolveRequest(
    makeContext(makeRequest('/api/v1/resolve', { method: 'POST', eo: makeEo(), body: {} }), { AUTH_REQUIRED: '1' }),
  );
  assert.equal(res.status, 500);
  const body = await jsonOf(res);
  assert.equal(body.error.code, 'AUTH_MISCONFIGURED');
});

test('设备认证：未开启强制认证时匿名放行，但带了坏认证头必须拒绝', async () => {
  const anonymous = await handleResolveRequest(
    makeContext(makeRequest('/api/v1/resolve', { method: 'POST', eo: makeEo(), body: {} })),
  );
  assert.equal(anonymous.status, 200);

  const bad = await handleResolveRequest(
    makeContext(
      makeRequest('/api/v1/resolve', {
        method: 'POST',
        headers: { authorization: 'Device bogus:signature' },
        eo: makeEo(),
        body: {},
      }),
    ),
  );
  assert.equal(bad.status, 401);
});

test('限流：超过 RATE_LIMIT_PER_MINUTE 返回 429 与 Retry-After', async () => {
  const ip = '198.51.100.77'; // 独立 IP，避免污染其他用例的窗口
  const env = { RATE_LIMIT_PER_MINUTE: '2' };
  const call = () =>
    handleIpInfoRequest(makeContext(makeRequest('/api/v1/info', { eo: makeEo({ clientIp: ip }) }), env), { includeGeo: true });
  assert.equal((await call()).status, 200);
  assert.equal((await call()).status, 200);
  const limited = await call();
  assert.equal(limited.status, 429);
  assert.ok(limited.headers.get('retry-after'));
  const body = await jsonOf(limited);
  assert.equal(body.error.code, 'RATE_LIMITED');
});
