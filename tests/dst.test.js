// 澳大利亚夏令时专项测试（需求 11.3）。
// 覆盖：夏令时开始前/后、结束前/后、切换瞬间逐秒、切换日附近、跨年、闰年、
// 全年逐日扫描（证明时区规则在日期变化后自动生效，而非只验证某一天的偏移）。
// 所有期望时刻均经过独立计算核实：澳洲夏令时为 4 月第一个周日 3:00 结束、
// 10 月第一个周日 2:00 开始（Lord Howe 为半点切换，Adelaide 结束于 16:30Z）。

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { getZoneOffsetMinutes, isDaylightSaving, getLocalTimeIso } from '../src/timezone/index.js';

function at(iso) {
  return new Date(iso);
}

test('2026 悉尼：夏令时结束瞬间（2026-04-05 03:00 AEDT → 02:00 AEST = 2026-04-04T16:00Z）', () => {
  assert.equal(getZoneOffsetMinutes('Australia/Sydney', at('2026-04-04T15:59:59Z')), 660);
  assert.equal(isDaylightSaving('Australia/Sydney', at('2026-04-04T15:59:59Z')), true);
  assert.equal(getZoneOffsetMinutes('Australia/Sydney', at('2026-04-04T16:00:00Z')), 600);
  assert.equal(isDaylightSaving('Australia/Sydney', at('2026-04-04T16:00:00Z')), false);
});

test('2026 悉尼：夏令时开始瞬间（2026-10-04 02:00 AEST → 03:00 AEDT = 2026-10-03T16:00Z）', () => {
  assert.equal(getZoneOffsetMinutes('Australia/Sydney', at('2026-10-03T15:59:59Z')), 600);
  assert.equal(getZoneOffsetMinutes('Australia/Sydney', at('2026-10-03T16:00:00Z')), 660);
  assert.equal(isDaylightSaving('Australia/Sydney', at('2026-10-03T16:00:00Z')), true);
});

test('2026 阿德莱德：切换瞬间（UTC+9:30 ↔ UTC+10:30，切换点晚悉尼 30 分钟）', () => {
  assert.equal(getZoneOffsetMinutes('Australia/Adelaide', at('2026-04-04T16:29:59Z')), 630);
  assert.equal(getZoneOffsetMinutes('Australia/Adelaide', at('2026-04-04T16:30:00Z')), 570);
  assert.equal(getZoneOffsetMinutes('Australia/Adelaide', at('2026-10-03T16:29:59Z')), 570);
  assert.equal(getZoneOffsetMinutes('Australia/Adelaide', at('2026-10-03T16:30:00Z')), 630);
});

test('2026 霍巴特：与悉尼同日切换', () => {
  assert.equal(getZoneOffsetMinutes('Australia/Hobart', at('2026-04-04T15:59:59Z')), 660);
  assert.equal(getZoneOffsetMinutes('Australia/Hobart', at('2026-04-04T16:00:00Z')), 600);
  assert.equal(getZoneOffsetMinutes('Australia/Hobart', at('2026-10-03T16:00:00Z')), 660);
});

test('2026 Lord Howe：半小时夏令时（结束于 15:00Z，开始于 15:30Z）', () => {
  assert.equal(getZoneOffsetMinutes('Australia/Lord_Howe', at('2026-04-04T14:59:59Z')), 660);
  assert.equal(getZoneOffsetMinutes('Australia/Lord_Howe', at('2026-04-04T15:00:00Z')), 630);
  assert.equal(getZoneOffsetMinutes('Australia/Lord_Howe', at('2026-10-03T15:29:59Z')), 630);
  assert.equal(getZoneOffsetMinutes('Australia/Lord_Howe', at('2026-10-03T15:30:00Z')), 660);
});

test('2026 布里斯班/珀斯/达尔文：切换日附近不发生任何变化', () => {
  const around = ['2026-04-04T00:00:00Z', '2026-04-05T12:00:00Z', '2026-10-03T00:00:00Z', '2026-10-04T12:00:00Z'];
  for (const iso of around) {
    assert.equal(getZoneOffsetMinutes('Australia/Brisbane', at(iso)), 600, `Brisbane @ ${iso}`);
    assert.equal(getZoneOffsetMinutes('Australia/Perth', at(iso)), 480, `Perth @ ${iso}`);
    assert.equal(getZoneOffsetMinutes('Australia/Darwin', at(iso)), 570, `Darwin @ ${iso}`);
  }
});

test('回拨重复小时：同一当地时刻 02:30 先后属于 +11:00 与 +10:00', () => {
  // 2026-04-05 02:30 AEDT（切换前）与 02:30 AEST（切换后）真实存在于两个 UTC 时刻
  assert.equal(getLocalTimeIso('Australia/Sydney', at('2026-04-04T15:30:00Z')), '2026-04-05T02:30:00+11:00');
  assert.equal(getLocalTimeIso('Australia/Sydney', at('2026-04-04T16:30:00Z')), '2026-04-05T02:30:00+10:00');
});

test('跨年：2027 年规则自动重新生效', () => {
  // 2027-01-01 仍处于夏令时（4 月才结束）
  assert.equal(getZoneOffsetMinutes('Australia/Sydney', at('2026-12-31T14:00:00Z')), 660);
  assert.equal(isDaylightSaving('Australia/Sydney', at('2026-12-31T14:00:00Z')), true);
  // 2027 年 6 月恢复标准时间
  assert.equal(getZoneOffsetMinutes('Australia/Sydney', at('2027-06-15T03:00:00Z')), 600);
  assert.equal(getZoneOffsetMinutes('Australia/Adelaide', at('2027-06-15T03:00:00Z')), 570);
});

test('闰年：2028-02-29 正确按夏令时计算', () => {
  assert.equal(getZoneOffsetMinutes('Australia/Sydney', at('2028-02-29T03:00:00Z')), 660);
  assert.equal(isDaylightSaving('Australia/Sydney', at('2028-02-29T03:00:00Z')), true);
});

function scanYearOffsets(timeZone, year) {
  const changes = [];
  let prev = null;
  const start = Date.UTC(year, 0, 1);
  const days = (Date.UTC(year + 1, 0, 1) - start) / 86400000;
  for (let day = 0; day < days; day++) {
    const offset = getZoneOffsetMinutes(timeZone, new Date(start + day * 86400000));
    if (prev !== null && offset !== prev) {
      changes.push({ date: new Date(start + day * 86400000).toISOString().slice(0, 10), offset });
    }
    prev = offset;
  }
  return changes;
}

test('2026 全年逐日扫描：悉尼恰好两次切换且日期正确（规则随日期自动生效）', () => {
  const changes = scanYearOffsets('Australia/Sydney', 2026);
  assert.deepEqual(changes, [
    { date: '2026-04-05', offset: 600 },
    { date: '2026-10-04', offset: 660 },
  ]);
});

test('2026 全年逐日扫描：霍巴特同样恰好两次切换', () => {
  const changes = scanYearOffsets('Australia/Hobart', 2026);
  assert.deepEqual(changes, [
    { date: '2026-04-05', offset: 600 },
    { date: '2026-10-04', offset: 660 },
  ]);
});

test('2026 全年逐日扫描：阿德莱德两次切换且偏移成对（+10:30 / +9:30）', () => {
  const changes = scanYearOffsets('Australia/Adelaide', 2026);
  assert.deepEqual(changes, [
    { date: '2026-04-05', offset: 570 },
    { date: '2026-10-04', offset: 630 },
  ]);
});

test('2026 全年逐日扫描：无夏令时地区整年零切换', () => {
  assert.deepEqual(scanYearOffsets('Australia/Brisbane', 2026), []);
  assert.deepEqual(scanYearOffsets('Australia/Perth', 2026), []);
  assert.deepEqual(scanYearOffsets('Australia/Darwin', 2026), []);
  assert.deepEqual(scanYearOffsets('Asia/Shanghai', 2026), []);
});
