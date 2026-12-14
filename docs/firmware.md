# 嵌入式硬件接入与固件时区配置说明

硬件通过 Wi-Fi 或有线网络直连 API，不依赖浏览器环境。固件需要具备：发送 JSON、解析 JSON 响应、保存设备 ID 与时区配置、处理超时与重试、支持时区配置更新（需求 6.1）。

## 1. 接入流程建议

```text
上电联网
  → GET  /api/v1/info      （连通性自检；读取 IP/GEO，供安装 App 展示）
  → 读取本地保存的时区配置
      ├── 已配置 IANA 时区 → POST /api/v1/resolve 携带 device.timezone
      ├── 支持 GPS 且有定位 → POST /api/v1/resolve 携带 device.location
      └── 两者都没有      → 保持「未配置」，等待安装/配置，不得默认使用 IP 时区
  → 解析 timezones.device.localTime / utcOffsetMinutes 驱动本地时钟显示
```

## 2. 请求与响应示例

### 2.1 配置了 IANA 时区的设备（澳大利亚，方式 A，优先）

```bash
curl -s -X POST https://time.luomuyu.xyz/api/v1/resolve \
  -H 'Content-Type: application/json' \
  -d '{"device":{"id":"device-001","market":"AU","timezone":"Australia/Sydney"}}'
```

```json
{
  "success": true,
  "timestamp": "2026-01-15T03:00:00.000Z",
  "ip": { "address": "203.0.113.10", "version": 4 },
  "geo": { "countryCode": "AU", "countryName": "Australia", "region": "New South Wales", "regionCode": "NSW", "city": "Sydney", "latitude": -33.8688, "longitude": 151.2093, "asn": 1221 },
  "timezones": {
    "ip":     { "iana": "Australia/Sydney", "utcOffsetMinutes": 660, "isDaylightSaving": true, "localTime": "2026-01-15T14:00:00+11:00", "source": "ip_geo", "status": "success" },
    "device": { "iana": "Australia/Sydney", "utcOffsetMinutes": 660, "isDaylightSaving": true, "localTime": "2026-01-15T14:00:00+11:00", "source": "device", "status": "success" }
  }
}
```

（示例 IP/ASN/时间为说明值，实际响应以真实请求为准。）

### 2.2 GPS 模式（方式 B）

```bash
curl -s -X POST https://time.luomuyu.xyz/api/v1/resolve \
  -H 'Content-Type: application/json' \
  -d '{"device":{"id":"device-002","market":"AU","location":{"latitude":-33.8688,"longitude":151.2093}}}'
```

响应中 `timezones.device.source` 为 `"gps"`。

### 2.3 未配置时区（布里斯班设备、出厂默认）

```json
{
  "success": true,
  "timestamp": "2026-01-15T03:00:00.000Z",
  "ip": { "address": "203.0.113.10", "version": 4 },
  "geo": { "countryCode": "AU", "regionCode": "NSW", "city": "Sydney", "...": "..." },
  "timezones": {
    "ip":     { "iana": "Australia/Sydney", "utcOffsetMinutes": 660, "isDaylightSaving": true, "localTime": "...", "source": "ip_geo", "status": "success" },
    "device": { "iana": null, "utcOffsetMinutes": null, "isDaylightSaving": null, "localTime": null, "source": null, "status": "not_configured" }
  }
}
```

固件收到 `not_configured` 时应提示完成时区配置（需求 3.3）；**不要**把 `timezones.ip` 写入设备时区存储。

### 2.4 中国大陆出厂设备

```bash
curl -s -X POST https://time.luomuyu.xyz/api/v1/resolve \
  -H 'Content-Type: application/json' \
  -d '{"device":{"id":"device-003","market":"CN","timezone":"Asia/Shanghai"}}'
```

预期 `timezones.device.utcOffsetMinutes == 480`、`isDaylightSaving == false`，且全年如此。

## 3. 设备认证（AUTH_REQUIRED=1 时必须）

请求头：

```text
Authorization: Device <deviceId>:<unixSeconds>:<hex(HMAC-SHA256(deviceSecret, "<METHOD>:<PATH>:<deviceId>:<unixSeconds>"))>
```

- `PATH` 只取 URL 路径（如 `/api/v1/resolve`），不含域名与查询串；
- `unixSeconds` 为签名时刻的 Unix 秒，服务器容忍 ±300 秒偏差（设备需保持 RTC/NTP 校时）；
- 每台设备使用**独立**密钥（32 字节随机数，常写为 64 位 hex），由产线写入设备安全存储，并在 Makers 环境变量 `DEVICE_CREDENTIALS` 中登记，见 docs/env.md。

ESP32 (Arduino) 签名参考实现（用 mbedTLS，无需额外库）：

```cpp
#include "mbedtls/md.h"

String deviceAuthHeader(const String& deviceId, const String& secret,
                        const String& method, const String& path) {
  String ts = String((uint32_t)time(nullptr));            // 需先完成 NTP 校时
  String message = method + ":" + path + ":" + deviceId + ":" + ts;
  uint8_t mac[32];
  mbedtls_md_context_t ctx;
  mbedtls_md_init(&ctx);
  mbedtls_md_setup(&ctx, mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), 1);
  mbedtls_md_hmac_starts(&ctx, (const uint8_t*)secret.c_str(), secret.length());
  mbedtls_md_hmac_update(&ctx, (const uint8_t*)message.c_str(), message.length());
  mbedtls_md_hmac_finish(&ctx, mac);
  mbedtls_md_free(&ctx);
  String hex;
  for (int i = 0; i < 32; i++) { char b[3]; snprintf(b, 3, "%02x", mac[i]); hex += b; }
  return "Device " + deviceId + ":" + ts + ":" + hex;
}
```

## 4. 超时与重试

- 超时建议：连接 10 s、总超时 20 s；周期性调用（如每天校时一次）避开整点。
- 重试：指数退避（如 5 s → 30 s → 5 min），仅对网络错误与 5xx 重试；4xx 属请求问题，重试无意义，应记录并上报。
- 收到 401：检查设备时钟（NTP 失败是时间戳超差的最常见原因）与密钥。
- 收到 429：按 `Retry-After` 头等待。

## 5. 固件时区配置规范（需求 3.1 / 6.2 / 6.3）

1. **保存 IANA 字符串**，如 `Australia/Sydney`；禁止只保存 `UTC+10` 这类固定偏移——它无法表达夏令时切换。
2. 出厂默认按市场写入：
   - 中国大陆：`{"market":"CN","timezone":"Asia/Shanghai"}`；
   - 澳大利亚：`{"market":"AU","timezone":null}`，首次安装时通过安装人员选城市 / 用户配置界面 / 设备 GPS 三者之一确定实际时区；无法取得时保持 `null`（未配置），而不是默认采用公网 IP 时区。
3. 城市选择建议直接枚举 IANA 区名：

   | 城市 | 保存值 |
   |---|---|
   | 悉尼/堪培拉 | `Australia/Sydney` |
   | 墨尔本 | `Australia/Melbourne` |
   | 布里斯班 | `Australia/Brisbane` |
   | 珀斯 | `Australia/Perth` |
   | 阿德莱德 | `Australia/Adelaide` |
   | 达尔文 | `Australia/Darwin` |
   | 霍巴特 | `Australia/Hobart` |
   | 中国大陆任意城市 | `Asia/Shanghai` |

4. 本地时钟显示：优先直接使用服务端返回的 `timezones.device.localTime`（已含偏移）；若本地计算，则用 `utcOffsetMinutes` + `isDaylightSaving`，并在每次 resolve 后刷新——夏令时切换当天两次调用的偏移会自动从 600 变为 660（悉尼），固件无需实现任何切换日期逻辑。
5. 存储写入时机：仅在配置动作发生时写入；每次 resolve 的结果只用于运行时显示，避免把 `ip_fallback` 结果误存为设备配置。

## 6. 响应处理清单

- 先判 `success`；为 false 时按 `error.code` 分类处理（见 docs/api.md）。
- `timezones.device.status`：
  - `success` → 正常使用；
  - `not_configured` → 触发配置引导；
  - `invalid_timezone` → 本地保存的时区名非法，重新配置；
  - `lookup_failed` / `unsupported_location` → 服务端明确失败，保留上次有效配置，稍后重试。
- `timezones.device.validation.matches == false` 时：设备配置与 GPS 实测不一致，可通过日志/提示让安装人员复核（不影响正常服务）。
