// 中国大陆时区测试（需求 3.4 / 11.1）。
// 验收：主要城市返回 Asia/Shanghai、UTC Offset +480、全年无夏令时；
// 新疆等历史别名区名归一化到北京民用时间且留痕。

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  timezoneForCoordinates,
  resolveIpTimezone,
  resolveDeviceTimezone,
  getZoneOffsetMinutes,
  canonicalizeTimezone,
} from '../src/timezone/index.js';

const CN_CITIES = [
  ['上海', 31.2304, 121.4737],
  ['北京', 39.9042, 116.4074],
  ['广州', 23.1291, 113.2644],
  ['深圳', 22.5431, 114.0579],
];

const NOW = new Date('2026-01-15T03:00:00Z');

test('坐标查询：中国大陆主要城市全部命中 Asia/Shanghai', () => {
  for (const [, lat, lon] of CN_CITIES) {
    const r = timezoneForCoordinates(lat, lon);
    assert.equal(r.status, 'success');
    assert.equal(r.iana, 'Asia/Shanghai');
  }
});

test('原始边界数据：乌鲁木齐在 IANA 中确为独立区名（供归一化策略留痕）', () => {
  assert.equal(timezoneForCoordinates(43.8256, 87.6166).iana, 'Asia/Urumqi');
});

test('IP 时区：GEO 坐标 → Asia/Shanghai，偏移恒为 +480 分钟且无夏令时', () => {
  const r = resolveIpTimezone({
    geo: { countryCode: 'CN', cityName: 'Shanghai', regionCode: 'SH', latitude: 31.2304, longitude: 121.4737 },
  });
  assert.equal(r.status, 'success');
  assert.equal(r.iana, 'Asia/Shanghai');
  assert.equal(r.utcOffsetMinutes, 480);
  assert.equal(r.isDaylightSaving, false);
  assert.equal(r.source, 'ip_geo');
});

test('IP 时区：坐标缺失时按国家回退到 Asia/Shanghai 并标注', () => {
  const r = resolveIpTimezone({ geo: { countryCode: 'CN', cityName: 'Urumqi' } });
  assert.equal(r.status, 'success');
  assert.equal(r.iana, 'Asia/Shanghai');
  assert.equal(r.detail, 'country_fallback');
});

test('民用时间归一化：乌鲁木齐 GPS 坐标 → Asia/Shanghai 并保留 normalizedFrom', () => {
  const r = resolveDeviceTimezone({
    device: { location: { latitude: 43.8256, longitude: 87.6166 } },
    now: NOW,
  });
  assert.equal(r.status, 'success');
  assert.equal(r.source, 'gps');
  assert.equal(r.iana, 'Asia/Shanghai');
  assert.equal(r.normalizedFrom, 'Asia/Urumqi');
  assert.equal(r.utcOffsetMinutes, 480);
  assert.equal(r.isDaylightSaving, false);
});

test('历史别名：设备上报 Asia/Chongqing 规范化为 Asia/Shanghai', () => {
  assert.equal(canonicalizeTimezone('Asia/Chongqing'), 'Asia/Shanghai');
  const r = resolveDeviceTimezone({ device: { timezone: 'Asia/Chongqing' }, now: NOW });
  assert.equal(r.status, 'success');
  assert.equal(r.iana, 'Asia/Shanghai');
});

test('设备上报 Asia/Shanghai：偏移 +480，全年无夏令时', () => {
  assert.equal(getZoneOffsetMinutes('Asia/Shanghai', new Date('2026-01-15T03:00:00Z')), 480);
  assert.equal(getZoneOffsetMinutes('Asia/Shanghai', new Date('2026-07-15T03:00:00Z')), 480);
  const r = resolveDeviceTimezone({ device: { timezone: 'Asia/Shanghai', market: 'CN' }, now: NOW });
  assert.equal(r.status, 'success');
  assert.equal(r.source, 'device');
  assert.equal(r.utcOffsetMinutes, 480);
  assert.equal(r.isDaylightSaving, false);
});

test('设备未配置时区与坐标：不得把 IP 时区当作设备时区', () => {
  const ipZone = resolveIpTimezone({
    geo: { countryCode: 'CN', latitude: 31.2304, longitude: 121.4737 },
  });
  const r = resolveDeviceTimezone({ device: null, ipZone, now: NOW });
  assert.equal(r.status, 'not_configured');
  assert.equal(r.iana, null);
  assert.equal(r.source, null);
});
