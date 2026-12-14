// 澳大利亚时区测试（需求 3.5 / 11.2）。
// 验收：各州/领地返回正确 IANA 时区；州内特例（Broken Hill、Eucla、Lord Howe）
// 靠精确边界命中；不实施夏令时的地区保持标准时间；地区间不共用错误偏移。

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  timezoneForCoordinates,
  resolveIpTimezone,
  resolveDeviceTimezone,
  getZoneOffsetMinutes,
} from '../src/timezone/index.js';

const AU_CAPITALS = [
  ['Sydney', -33.8688, 151.2093, 'Australia/Sydney'],
  ['Melbourne', -37.8136, 144.9631, 'Australia/Melbourne'],
  ['Brisbane', -27.4698, 153.0251, 'Australia/Brisbane'],
  ['Perth', -31.9505, 115.8605, 'Australia/Perth'],
  ['Adelaide', -34.9285, 138.6007, 'Australia/Adelaide'],
  ['Darwin', -12.4634, 130.8456, 'Australia/Darwin'],
  ['Hobart', -42.8821, 147.3272, 'Australia/Hobart'],
];

const JAN = new Date('2026-01-15T03:00:00Z'); // 澳洲夏令时季
const JUL = new Date('2026-07-15T03:00:00Z'); // 澳洲标准时间季

test('坐标查询：七个首府城市全部命中正确 IANA 时区', () => {
  for (const [, lat, lon, zone] of AU_CAPITALS) {
    const r = timezoneForCoordinates(lat, lon);
    assert.equal(r.status, 'success');
    assert.equal(r.iana, zone);
  }
});

test('坐标查询：州内特例精确命中（Broken Hill / Eucla / Lord Howe）', () => {
  assert.equal(timezoneForCoordinates(-31.9555, 141.4652).iana, 'Australia/Broken_Hill'); // NSW 西部用中部时间
  assert.equal(timezoneForCoordinates(-31.7166, 128.8732).iana, 'Australia/Eucla'); // WA 东南角 +8:45
  assert.equal(timezoneForCoordinates(-31.55, 159.08).iana, 'Australia/Lord_Howe'); // NSW 属岛
});

test('IP 时区回退：各州/领地 regionCode 映射正确', () => {
  const cases = [
    ['NSW', 'Australia/Sydney'],
    ['ACT', 'Australia/Sydney'],
    ['VIC', 'Australia/Melbourne'],
    ['QLD', 'Australia/Brisbane'],
    ['SA', 'Australia/Adelaide'],
    ['WA', 'Australia/Perth'],
    ['TAS', 'Australia/Hobart'],
    ['NT', 'Australia/Darwin'],
  ];
  for (const [regionCode, zone] of cases) {
    const r = resolveIpTimezone({ geo: { countryCode: 'AU', regionCode } });
    assert.equal(r.status, 'success', regionCode);
    assert.equal(r.iana, zone, regionCode);
    assert.equal(r.detail, 'region_fallback', regionCode);
  }
});

test('偏移差异：夏令时州与非夏令时州不允许共用同一个 UTC Offset', () => {
  // 夏令时季：Sydney +660 vs Brisbane +600 vs Perth +480 vs Darwin +570
  assert.equal(getZoneOffsetMinutes('Australia/Sydney', JAN), 660);
  assert.equal(getZoneOffsetMinutes('Australia/Brisbane', JAN), 600);
  assert.equal(getZoneOffsetMinutes('Australia/Perth', JAN), 480);
  assert.equal(getZoneOffsetMinutes('Australia/Darwin', JAN), 570);
  // 标准时间季：Adelaide +570 依然与 Brisbane +600 不同
  assert.equal(getZoneOffsetMinutes('Australia/Adelaide', JUL), 570);
  assert.equal(getZoneOffsetMinutes('Australia/Brisbane', JUL), 600);
  assert.equal(getZoneOffsetMinutes('Australia/Perth', JUL), 480);
});

test('双轨独立性：设备配置 Brisbane 而网络出口在 Sydney，两时区互不影响', () => {
  const ipZone = resolveIpTimezone({
    geo: { countryCode: 'AU', regionCode: 'NSW', latitude: -33.8688, longitude: 151.2093 },
    now: JAN,
  });
  const deviceZone = resolveDeviceTimezone({
    device: { timezone: 'Australia/Brisbane' },
    ipZone,
    now: JAN,
  });
  assert.equal(ipZone.iana, 'Australia/Sydney');
  assert.equal(ipZone.utcOffsetMinutes, 660);
  assert.equal(deviceZone.status, 'success');
  assert.equal(deviceZone.source, 'device');
  assert.equal(deviceZone.iana, 'Australia/Brisbane');
  assert.equal(deviceZone.utcOffsetMinutes, 600);
  assert.equal(deviceZone.isDaylightSaving, false);
});

test('双轨交叉校验：设备时区与 GPS 同时提供时保留 GPS 结果', () => {
  const r = resolveDeviceTimezone({
    device: {
      timezone: 'Australia/Sydney',
      location: { latitude: -33.8688, longitude: 151.2093 },
    },
    now: JAN,
  });
  assert.equal(r.status, 'success');
  assert.equal(r.source, 'device');
  assert.equal(r.validation.gpsIana, 'Australia/Sydney');
  assert.equal(r.validation.matches, true);
});

test('双轨交叉校验：配置时区与 GPS 实测不一致时明确暴露', () => {
  const r = resolveDeviceTimezone({
    device: {
      timezone: 'Australia/Sydney',
      location: { latitude: -27.4698, longitude: 153.0251 }, // 实际在 Brisbane
    },
    now: JAN,
  });
  assert.equal(r.status, 'success');
  assert.equal(r.iana, 'Australia/Sydney'); // 仍以设备显式配置为准（需求 3.3）
  assert.equal(r.validation.gpsIana, 'Australia/Brisbane');
  assert.equal(r.validation.matches, false);
});

test('GPS 模式：Broken Hill 坐标返回 Broken_Hill 而非 Sydney', () => {
  const r = resolveDeviceTimezone({
    device: { location: { latitude: -31.9555, longitude: 141.4652 } },
    now: JAN,
  });
  assert.equal(r.status, 'success');
  assert.equal(r.iana, 'Australia/Broken_Hill');
  assert.equal(r.utcOffsetMinutes, 630);
});
