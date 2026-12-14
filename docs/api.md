# API 接口文档（v1）

- Base URL（生产）：`https://time.luomuyu.xyz`
- 所有响应均为 `application/json; charset=utf-8`，且 `Cache-Control: no-store`（响应依赖请求者身份，禁止缓存）。
- 强制 HTTPS。

## 响应总则

成功：`"success": true` + 业务字段。失败：`"success": false` + `error: { code, message }`。

| 错误码 | HTTP | 说明 |
|---|---|---|
| `INVALID_JSON` | 400 | 请求体不是合法 JSON |
| `INVALID_BODY` | 400 | 字段类型/格式不满足要求 |
| `INVALID_COORDINATES` | 400 | GPS 坐标超出范围（lat ∈ [-90,90]，lon ∈ [-180,180]） |
| `UNAUTHORIZED` | 401 | 设备认证缺失、格式错误、未知设备、签名无效或时间戳超差 |
| `AUTH_MISCONFIGURED` | 500 | 服务端开启 `AUTH_REQUIRED` 但未配置 `DEVICE_CREDENTIALS` |
| `RATE_LIMITED` | 429 | 请求频率超限（含 `Retry-After` 头） |
| `BODY_TOO_LARGE` | 413 | 请求体超过 16 KB |
| `METHOD_NOT_ALLOWED` | 405 | HTTP 方法不符（响应含 `Allow` 头） |
| `NOT_FOUND` | 404 | 接口不存在 |

## 时区对象语义

每个时区对象结构一致：

| 字段 | 类型 | 说明 |
|---|---|---|
| `iana` | string \| null | IANA 时区标识，如 `Australia/Sydney`；失败时为 null |
| `utcOffsetMinutes` | number \| null | 当前 UTC 偏移分钟数（东正西负，悉尼夏令时为 660） |
| `isDaylightSaving` | boolean \| null | 当前是否处于夏令时 |
| `localTime` | string \| null | 当地 ISO 8601 时间，如 `2026-01-15T03:00:00+11:00` |
| `source` | string \| null | `ip_geo`（IP 地理推断）/ `device`（设备上报）/ `gps`（设备坐标）/ `ip_fallback`（显式开启的兜底） |
| `status` | string | 见下表 |
| `normalizedFrom` | string（可选） | 中国民用时间归一化前的原始 IANA 名（如 `Asia/Urumqi`） |
| `detail` | string（可选） | 查询路径备注：`country_fallback` / `region_fallback` |
| `validation` | object（可选） | 仅当设备同时上报时区与 GPS：`{ gpsIana, matches }` |

`status` 取值：

| 状态 | 含义 |
|---|---|
| `success` | 查询与计算成功 |
| `not_configured` | 设备未提供时区与坐标（设备时区专用；不使用 IP 兜底） |
| `invalid_timezone` | 设备上报的时区名不是合法 IANA 标识（如 `UTC+10`） |
| `lookup_failed` | GEO 缺失、查询服务或计算引擎异常——明确失败，不伪造结果 |
| `unsupported_location` | 坐标无对应时区（如公海且无边界数据） |

## GET /api/v1/health

运行状态与时区能力自检。**无需认证、保持轻量**，可直接用于监控拨测。

```json
{
  "success": true,
  "service": "who-arrives-api",
  "version": "1.0.0",
  "apiVersion": "v1",
  "status": "ok",
  "timestamp": "2026-12-14T06:30:00.000Z",
  "runtime": {
    "tzEngine": {
      "engine": "Intl.DateTimeFormat",
      "intlAvailable": true,
      "formatToPartsAvailable": true,
      "supportedValuesOfAvailable": true,
      "sampleZoneCheck": true,
      "sampleOffsetMinutes": 660,
      "detail": "",
      "tzData": { "vendor": "tz-lookup", "version": "6.1.25", "generatedAt": "2026-12-14T06:27:24.898Z" }
    }
  },
  "auth": { "required": false, "credentialsConfigured": false, "credentialCount": 0 },
  "zones": [
    { "iana": "Asia/Shanghai", "utcOffsetMinutes": 480, "isDaylightSaving": false, "localTime": "2026-12-14T14:30:00+08:00" },
    { "iana": "Australia/Sydney", "utcOffsetMinutes": 660, "isDaylightSaving": true, "localTime": "2026-12-14T17:30:00+11:00" }
  ]
}
```

`status` 为 `ok` 表示运行时时区引擎自检通过（悉尼夏令时偏移 = +660）；为 `degraded` 表示 Intl 能力异常，应立即按 docs/troubleshooting.md 处理。`zones` 现场计算 8 个必需时区，是生产环境夏令时能力的实时验证证据。

## GET /api/v1/info

返回请求者的公网 IP、GEO 与 IP 时区。

```json
{
  "success": true,
  "timestamp": "2026-12-14T06:30:00.000Z",
  "ip": { "address": "203.0.113.10", "version": 4 },
  "geo": {
    "asn": 1221, "continent": "OC", "countryCode": "AU", "countryName": "Australia",
    "region": "New South Wales", "regionCode": "NSW", "city": "Sydney",
    "latitude": -33.8688, "longitude": 151.2093
  },
  "timezone": { "iana": "Australia/Sydney", "utcOffsetMinutes": 660, "isDaylightSaving": true, "localTime": "2026-12-14T17:30:00+11:00", "source": "ip_geo", "status": "success" }
}
```

GEO 数据来自 EdgeOne 平台注入（`request.eo.geo`），缺失字段为 `null`；IP 地址来自 `request.eo.clientIp`，客户端伪造的 `X-Forwarded-For` 等头不影响结果。`ip.version` 为 4 或 6。

## GET /api/v1/timezone

`/info` 的轻量版：只返回 `success`、`timestamp`、`ip`、`timezone`（不含 `geo`），适合周期性校时。

## POST /api/v1/resolve（硬件主接口）

Content-Type: `application/json`（空请求体等价 `{}`）。

请求体（全部字段可选）：

| 字段 | 类型 | 约束 |
|---|---|---|
| `device.id` | string | 1-64 个可见 ASCII 字符 |
| `device.market` | string | 两位大写 ISO 3166 alpha-2（`CN` / `AU`） |
| `device.timezone` | string | IANA 时区名，1-128 字符；合法性与 `UTC+10` 这类固定偏移写法会在服务端校验 |
| `device.location` | object | `{ latitude, longitude }`，数字且在合法范围 |
| `device.allowIpFallback` | boolean | 显式允许在设备未配置时以 IP 推断兜底（默认 false） |

```bash
curl -s -X POST https://time.luomuyu.xyz/api/v1/resolve \
  -H 'Content-Type: application/json' \
  -d '{"device":{"id":"device-001","market":"AU","timezone":"Australia/Sydney"}}'
```

成功响应见 README 示例；设备时区解析优先级与各状态语义见上文「时区对象语义」。

带认证的调用（`AUTH_REQUIRED=1` 时必须）：

```bash
TS=$(date +%s)
SIG=$(printf 'POST:/api/v1/resolve:device-001:%s' "$TS" \
  | openssl dgst -sha256 -hmac "$DEVICE_SECRET" -hex | awk '{print $NF}')
curl -s -X POST https://time.luomuyu.xyz/api/v1/resolve \
  -H 'Content-Type: application/json' \
  -H "Authorization: Device device-001:$TS:$SIG" \
  -d '{"device":{"id":"device-001","timezone":"Asia/Shanghai"}}'
```

签名消息为 `METHOD:PATH:deviceId:unixSeconds`，时钟偏差容忍 ±300 秒。固件端实现细节见 docs/firmware.md。

## 速率限制

单实例（isolate）按客户端 IP 固定窗口限流，默认 120 次/分钟，可用环境变量 `RATE_LIMIT_PER_MINUTE` 调整。超出返回 429 与 `Retry-After`。该限流为尽力而为，生产建议同时配置 EdgeOne 控制台的平台级速率限制规则（docs/deployment.md）。
