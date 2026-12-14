// 基于 Intl.DateTimeFormat 的时区计算：UTC Offset、夏令时判定、当地 ISO 时间。
// 这是 IANA 时区规则的权威来源（运行时 ICU 内置 TZDB），不硬编码任何
// 夏令时切换日期（需求 3.5 / 4.2）。
//
// 原理：formatToParts 取目标时区的墙上时间，与真实 UTC 时间戳相减得到偏移；
// 夏令时判定用「当年 1 月 1 日 / 7 月 1 日偏移的较小值」作为标准时间基线，
// 当前偏移大于基线即夏令时。该判法对南北半球及半小时时区（Lord Howe）均成立。

const formatterCache = new Map();

function getFormatter(timeZone) {
  let dtf = formatterCache.get(timeZone);
  if (dtf === undefined) {
    dtf = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatterCache.set(timeZone, dtf);
  }
  return dtf;
}

function getWallParts(timeZone, date) {
  const parts = {};
  for (const part of getFormatter(timeZone).formatToParts(date)) {
    parts[part.type] = part.value;
  }
  return parts;
}

// 返回指定时区在指定时刻的 UTC 偏移（分钟，东正西负）。
export function getZoneOffsetMinutes(timeZone, date = new Date()) {
  const p = getWallParts(timeZone, date);
  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
  );
  return Math.round((asUtc - date.getTime()) / 60000);
}

// 当年标准偏移（1 月与 7 月偏移取较小者）。
function getStandardOffsetMinutes(timeZone, date) {
  const year = Number(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric' }).format(date),
  );
  const jan = getZoneOffsetMinutes(timeZone, new Date(Date.UTC(year, 0, 1)));
  const jul = getZoneOffsetMinutes(timeZone, new Date(Date.UTC(year, 6, 1)));
  return Math.min(jan, jul);
}

// 当前是否处于夏令时。
export function isDaylightSaving(timeZone, date = new Date()) {
  return getZoneOffsetMinutes(timeZone, date) > getStandardOffsetMinutes(timeZone, date);
}

// 形如 2026-01-15T14:00:00+11:00 的当地 ISO 8601 字符串。
export function getLocalTimeIso(timeZone, date = new Date()) {
  const p = getWallParts(timeZone, date);
  const offset = getZoneOffsetMinutes(timeZone, date);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${formatOffsetMinutes(offset)}`;
}

// +660 → "+11:00"，-300 → "-05:00"。
export function formatOffsetMinutes(offsetMinutes) {
  const sign = offsetMinutes < 0 ? '-' : '+';
  const abs = Math.abs(offsetMinutes);
  const h = String(Math.floor(abs / 60)).padStart(2, '0');
  const m = String(abs % 60).padStart(2, '0');
  return `${sign}${h}:${m}`;
}

// 运行环境能力自检，供 /api/v1/health 暴露（需求 4.2 的运行时验证）。
export function getIntlCapabilities() {
  const caps = {
    engine: 'Intl.DateTimeFormat',
    intlAvailable: typeof Intl !== 'undefined',
    formatToPartsAvailable: false,
    supportedValuesOfAvailable: false,
    sampleZoneCheck: false,
    sampleOffsetMinutes: null,
    detail: '',
  };
  try {
    caps.formatToPartsAvailable =
      typeof Intl !== 'undefined' &&
      typeof Intl.DateTimeFormat.prototype.formatToParts === 'function';
    caps.supportedValuesOfAvailable =
      typeof Intl !== 'undefined' && typeof Intl.supportedValuesOf === 'function';
  } catch {
    // 保守降级，不影响主流程
  }
  try {
    // 悉尼 2026-01-15T03:00Z 处于夏令时，偏移必为 +11:00 = 660 分钟。
    const offset = getZoneOffsetMinutes('Australia/Sydney', new Date('2026-01-15T03:00:00Z'));
    caps.sampleOffsetMinutes = offset;
    caps.sampleZoneCheck = offset === 660;
    if (!caps.sampleZoneCheck) {
      caps.detail = `Sydney sample offset = ${offset}, expected 660`;
    }
  } catch (e) {
    caps.detail = `Intl 时区计算不可用: ${e && e.message ? e.message : e}`;
  }
  return caps;
}
