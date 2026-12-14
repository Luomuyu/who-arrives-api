# Who Arrives

面向嵌入式硬件的轻量级网络信息与时区识别 API，运行于**腾讯云 EdgeOne Makers（Edge Functions）**。

核心能力：**双时区独立识别**——

- **公网 IP 时区（IP Timezone）**：由 EdgeOne 注入的真实客户端公网 IP 及其 GEO 坐标推断，描述网络出口位置；
- **设备实际所在地时区（Device Timezone）**：由设备直接上报 IANA 时区，或由设备 GPS 坐标计算，描述设备实际安装位置。

两者全程独立解析、独立返回、绝不混用，并始终遵循 IANA 时区数据库与夏令时规则。主要市场为中国大陆与澳大利亚，完整支持澳大利亚各州不同的夏令时规则。

## 架构

```text
嵌入式硬件 (Wi-Fi / 有线)
    |  HTTPS  (设备 IANA 时区 或 GPS 坐标，可选)
    v
EdgeOne Makers 边缘节点
    |  request.eo.clientIp / request.eo.geo   ← 平台注入，不信任客户端伪造头
    v
Edge Functions (edge-functions/api/v1/*)
    ├── geo:          真实客户端 IP + GEO 归一化
    ├── timezone:     坐标→IANA 边界查询（本地数据，零外部依赖）
    │                 IANA 校验 / UTC Offset / 夏令时（Intl 引擎，不硬编码切换日期）
    ├── security:     每设备独立 HMAC 凭证 / 请求校验 / 限流
    └── response:     统一 JSON 与错误格式
```

设计要点：

- **零运行时第三方依赖**：坐标→时区采用自维护边界数据库（tz-lookup 数据，73 KB，远低于 5 MB 函数包限制），无外部 API 调用、无 API Key、无跨区网络质量风险，中国大陆与澳大利亚均无额外依赖。
- **夏令时不硬编码**：UTC Offset 与夏令时状态由运行时 `Intl.DateTimeFormat`（ICU 内置 TZDB）按 IANA 规则实时计算，悉尼/墨尔本/霍巴特 +10↔+11、阿德莱德 +9:30↔+10:30、Lord Howe 半小时制均自动生效；布里斯班、珀斯、达尔文与全中国恒定标准时间。
- **失败透明**：GEO 缺失、时区查询失败、Intl 能力异常时返回明确状态（`lookup_failed` 等），绝不伪造时区结果。
- **中国民用时间策略**：IANA 中的 `Asia/Urumqi` 等历史区名统一归一化为 `Asia/Shanghai`（UTC+8 民用时间），并在响应中用 `normalizedFrom` 留痕。

## 目录结构

```text
/
├── edge-functions/            # EdgeOne 文件系统路由（edge-functions/api/v1/info.js → /api/v1/info）
│   ├── index.js               # GET / 服务目录
│   ├── [[default]].js         # 未匹配路由 JSON 404
│   └── api/v1/{health,info,timezone,resolve}.js
├── src/                       # 平台无关的业务模块（Node 可直接测试）
│   ├── geo/                   # client-ip.js、client-geo.js
│   ├── timezone/              # 边界查询、校验、Offset/夏令时、IP/设备双轨策略
│   ├── security/              # auth.js、validation.js、rate-limit.js
│   ├── response/json.js       # 统一 JSON 输出
│   ├── cache/memory.js        # isolate 内 LRU 缓存（仅缓存时区名，绝不缓存偏移量）
│   └── config.js              # 常量配置
├── tests/                     # node --test 测试套件（60 用例）
├── tools/                     # tzdata 引入与差分验证脚本
├── docs/                      # 接口、固件、部署、环境变量、排查、时区设计文档
└── edgeone.json               # Makers 项目配置（API 不缓存等）
```

## 快速开始

本地测试（无需任何安装，Node ≥ 20 内置测试运行器）：

```bash
npm test
```

本地边缘调试（需 EdgeOne CLI，环境变量从控制台项目同步）：

```bash
npm install -g edgeone
edgeone makers dev
# 另一个终端：
curl "http://localhost:8080/api/v1/info"
```

部署：推送到 GitHub 并关联 Makers 项目自动构建发布，详见 [docs/deployment.md](docs/deployment.md)。

## API 一览

| 方法 | 路径 | 功能 |
|---|---|---|
| GET | `/api/v1/health` | 运行状态 + 时区能力实时自检（8 个必需时区的现场计算结果） |
| GET | `/api/v1/info` | 公网 IP、GEO、IP 时区 |
| GET | `/api/v1/timezone` | 公网 IP 时区（轻量） |
| POST | `/api/v1/resolve` | 完整信息 + 设备实际所在地时区（**硬件主接口**） |

响应示例（`/api/v1/resolve`，示例值以实际请求为准）：

```json
{
  "success": true,
  "timestamp": "2026-12-14T06:30:00.000Z",
  "ip": { "address": "203.0.113.10", "version": 4 },
  "geo": { "countryCode": "AU", "countryName": "Australia", "region": "New South Wales", "city": "Sydney", "latitude": -33.8688, "longitude": 151.2093, "asn": 1221 },
  "timezones": {
    "ip":     { "iana": "Australia/Sydney", "utcOffsetMinutes": 660, "isDaylightSaving": true, "localTime": "2026-12-14T17:30:00+11:00", "source": "ip_geo", "status": "success" },
    "device": { "iana": null, "utcOffsetMinutes": null, "isDaylightSaving": null, "localTime": null, "source": null, "status": "not_configured" }
  }
}
```

完整接口文档：[docs/api.md](docs/api.md)；固件接入与示例：[docs/firmware.md](docs/firmware.md)。

## 时区策略速查

| 地区 | IANA | 标准时间 | 夏令时 |
|---|---|---|---|
| 中国大陆（全境） | `Asia/Shanghai` | UTC+8 | 无 |
| Sydney / Melbourne / Hobart | 对应 IANA 区名 | UTC+10 | 有 → UTC+11 |
| Adelaide | `Australia/Adelaide` | UTC+9:30 | 有 → UTC+10:30 |
| Broken Hill (NSW) | `Australia/Broken_Hill` | UTC+9:30 | 有 → UTC+10:30 |
| Brisbane | `Australia/Brisbane` | UTC+10 | 无 |
| Perth | `Australia/Perth` | UTC+8 | 无 |
| Darwin | `Australia/Darwin` | UTC+9:30 | 无 |
| Lord Howe Island | `Australia/Lord_Howe` | UTC+10:30 | 有（半小时制）→ UTC+11 |
| Eucla (WA) | `Australia/Eucla` | UTC+8:45 | 无 |

夏令时切换日期由运行时时区数据库决定（澳洲：4 月第一个周日结束、10 月第一个周日开始，Lord Howe 为半点切换），代码中不写死任何日期。时区数据更新策略见 [docs/timezone-design.md](docs/timezone-design.md)。

## 设备时区优先级（需求 3.3）

1. 设备显式上报 `device.timezone`（IANA 名，优先采用）；
2. 否则用 `device.location` GPS 坐标计算；
3. 两者同时提供时：以显式配置为准，GPS 结果保留在 `validation` 字段供交叉校验；
4. 均未提供：返回 `status: "not_configured"`、`iana: null`——**绝不**把 IP 时区当作设备时区；
5. 设备可显式传 `allowIpFallback: true` 请求 IP 推断兜底，此时 `source` 标注为 `ip_fallback`。

## 安全要点（需求 9）

- 强制 HTTPS；请求体限制 16 KB（平台上限 1 MB）；统一 JSON 错误。
- 只信任 EdgeOne 注入的 `request.eo.clientIp`，忽略任何客户端 IP 伪造头。
- 设备认证：`Authorization: Device <id>:<unix秒>:<HMAC-SHA256>`，每设备独立密钥（环境变量管理，非共享明文密钥），±300 秒防重放；`AUTH_REQUIRED=1` 后强制（fail-closed）。
- 凭证与密钥绝不出现在响应与日志；建议同时在 EdgeOne 控制台配置平台级速率限制。

## 测试与验收

```bash
npm test        # 60 用例
```

覆盖：各大洲 UTC Offset 已知事实、澳大利亚夏令时专项（开始/结束逐秒瞬间、回拨重复小时、2027 跨年、2028 闰年、全年逐日扫描）、中国大陆四城市、澳洲七首府 + Broken Hill/Eucla/Lord Howe 特例、API 全部异常路径（非法 JSON/坐标/时区、超限、认证失败、405/404）。

`GET /api/v1/health` 在**生产运行时**现场计算并返回 8 个必需时区的偏移与夏令时状态，作为需求 4.2 的线上验证证据；中国大陆与澳大利亚的真实网络验收步骤见 [docs/deployment.md](docs/deployment.md) 第 6 节。

## 文档索引

| 文档 | 内容 |
|---|---|
| [docs/api.md](docs/api.md) | 全部接口的字段、错误码、状态语义 |
| [docs/firmware.md](docs/firmware.md) | 硬件请求/响应示例（curl / ESP32 Arduino）、认证签名、固件时区配置规范 |
| [docs/deployment.md](docs/deployment.md) | Makers 部署流程、域名 `time.luomuyu.xyz`、验收清单 |
| [docs/env.md](docs/env.md) | 环境变量说明与凭证生成 |
| [docs/troubleshooting.md](docs/troubleshooting.md) | 常见故障定位 |
| [docs/timezone-design.md](docs/timezone-design.md) | 时区查询方案对比（A/B）、TZDB 更新与验证机制 |
