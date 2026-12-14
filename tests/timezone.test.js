// 时区基础能力测试：UTC Offset 计算、夏令时判定、当地时间格式、时区名校验。
// 所有期望值均为独立核实的事实（与具体实现解耦）。

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  getZoneOffsetMinutes,
  isDaylightSaving,
  getLocalTimeIso,
  formatOffsetMinutes,
  getIntlCapabilities,
  canonicalizeTimezone,
  isValidIanaTimezone,
} from '../src/timezone/index.js';

const JAN = new Date('2026-01-15T03:00:00Z'); // 南半球盛夏 / 北半球隆冬
const JUL = new Date('2026-07-15T03:00:00Z');

test('UTC Offset：各大洲已知事实', () => {
  assert.equal(getZoneOffsetMinutes('Asia/Shanghai', JAN), 480);
  assert.equal(getZoneOffsetMinutes('Asia/Shanghai', JUL), 480);
  assert.equal(getZoneOffsetMinutes('Australia/Sydney', JAN), 660);
  assert.equal(getZoneOffsetMinutes('Australia/Sydney', JUL), 600);
  assert.equal(getZoneOffsetMinutes('Australia/Adelaide', JAN), 630);
  assert.equal(getZoneOffsetMinutes('Australia/Adelaide', JUL), 570);
  assert.equal(getZoneOffsetMinutes('Australia/Perth', JAN), 480);
  assert.equal(getZoneOffsetMinutes('Australia/Perth', JUL), 480);
  assert.equal(getZoneOffsetMinutes('Australia/Brisbane', JAN), 600);
  assert.equal(getZoneOffsetMinutes('Australia/Darwin', JAN), 570);
  assert.equal(getZoneOffsetMinutes('Australia/Hobart', JAN), 660);
  assert.equal(getZoneOffsetMinutes('Australia/Lord_Howe', JAN), 660);
  assert.equal(getZoneOffsetMinutes('Australia/Lord_Howe', JUL), 630);
  assert.equal(getZoneOffsetMinutes('Australia/Broken_Hill', JAN), 630);
  assert.equal(getZoneOffsetMinutes('Australia/Eucla', JAN), 525); // UTC+8:45
  assert.equal(getZoneOffsetMinutes('America/New_York', JAN), -300);
  assert.equal(getZoneOffsetMinutes('America/New_York', JUL), -240);
  assert.equal(getZoneOffsetMinutes('Etc/GMT', JAN), 0);
});

test('夏令时判定：南半球、北半球与无夏令时时区', () => {
  assert.equal(isDaylightSaving('Australia/Sydney', JAN), true);
  assert.equal(isDaylightSaving('Australia/Sydney', JUL), false);
  assert.equal(isDaylightSaving('Australia/Adelaide', JAN), true);
  assert.equal(isDaylightSaving('Australia/Adelaide', JUL), false);
  assert.equal(isDaylightSaving('Australia/Perth', JAN), false);
  assert.equal(isDaylightSaving('Australia/Perth', JUL), false);
  assert.equal(isDaylightSaving('Asia/Shanghai', JAN), false);
  assert.equal(isDaylightSaving('Asia/Shanghai', JUL), false);
  assert.equal(isDaylightSaving('Australia/Brisbane', JAN), false);
  assert.equal(isDaylightSaving('America/New_York', JAN), false);
  assert.equal(isDaylightSaving('America/New_York', JUL), true);
});

test('当地时间 ISO 格式', () => {
  assert.equal(getLocalTimeIso('Australia/Sydney', new Date('2026-01-14T16:00:00Z')), '2026-01-15T03:00:00+11:00');
  assert.equal(getLocalTimeIso('Asia/Shanghai', new Date('2026-01-15T03:00:00Z')), '2026-01-15T11:00:00+08:00');
  assert.equal(getLocalTimeIso('Australia/Adelaide', new Date('2026-07-15T03:00:00Z')), '2026-07-15T12:30:00+09:30');
  assert.equal(getLocalTimeIso('America/New_York', new Date('2026-07-15T03:00:00Z')), '2026-07-14T23:00:00-04:00');
});

test('偏移量格式化', () => {
  assert.equal(formatOffsetMinutes(660), '+11:00');
  assert.equal(formatOffsetMinutes(480), '+08:00');
  assert.equal(formatOffsetMinutes(570), '+09:30');
  assert.equal(formatOffsetMinutes(525), '+08:45');
  assert.equal(formatOffsetMinutes(-300), '-05:00');
  assert.equal(formatOffsetMinutes(0), '+00:00');
});

test('运行环境 Intl 能力自检', () => {
  const caps = getIntlCapabilities();
  assert.equal(caps.intlAvailable, true);
  assert.equal(caps.formatToPartsAvailable, true);
  assert.equal(caps.sampleZoneCheck, true, `Sydney sample offset = ${caps.sampleOffsetMinutes}; ${caps.detail}`);
});

test('IANA 时区名校验与规范化', () => {
  assert.equal(canonicalizeTimezone('Australia/Sydney'), 'Australia/Sydney');
  assert.equal(canonicalizeTimezone('  australia/sydney '), 'Australia/Sydney');
  assert.equal(canonicalizeTimezone('Asia/Shanghai'), 'Asia/Shanghai');
  assert.equal(canonicalizeTimezone('Australia/Broken_Hill'), 'Australia/Broken_Hill');
  assert.equal(canonicalizeTimezone('Asia/Chongqing'), 'Asia/Shanghai'); // 已废弃别名
  assert.equal(canonicalizeTimezone('PRC'), 'Asia/Shanghai');
  // 固定偏移写法必须被拒绝（需求 3.1）
  assert.equal(canonicalizeTimezone('UTC+10'), null);
  assert.equal(canonicalizeTimezone('UTC+11'), null);
  assert.equal(canonicalizeTimezone('GMT+8'), null);
  assert.equal(canonicalizeTimezone('+08:00'), null);
  // 其他非法输入
  assert.equal(canonicalizeTimezone('Not/AZone'), null);
  assert.equal(canonicalizeTimezone(''), null);
  assert.equal(canonicalizeTimezone(123), null);
  assert.equal(canonicalizeTimezone(undefined), null);
  assert.equal(isValidIanaTimezone('Australia/Melbourne'), true);
  assert.equal(isValidIanaTimezone('UTC+10'), false);
});
