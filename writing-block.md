# Who Arrives — 开发需求说明书

## 1. 项目目标

重新开发 Who Arrives，将原有 Cloudflare Workers 实现迁移至 **腾讯云 EdgeOne Makers**，优先使用 **Edge Functions**，构建一个面向嵌入式硬件的轻量级网络信息与时区识别 API。

硬件通过 Wi-Fi 或有线网络直接访问 API，不依赖浏览器环境。

系统需要同时识别并返回两种时区：

1. **公网 IP 时区（IP Timezone）**：根据 EdgeOne 获取的真实客户端公网 IP 及其地理位置推断。
2. **设备实际所在地时区（Device Timezone）**：由硬件主动上报 IANA 时区，或通过硬件提供的 GPS 坐标计算。

两种时区必须独立处理，不得将公网出口 IP 所在地的时区直接当成设备实际所在地时区。

主要销售市场：

- 中国大陆
- 澳大利亚

项目必须正确支持澳大利亚各地区的夏令时规则。

## 2. 技术平台与架构

### 2.1 首选平台

腾讯云 EdgeOne Makers。

首选运行环境：

- Edge Functions
- JavaScript ES2023+
- V8 Edge Runtime
- Web Standard Request / Response API
- EdgeOne 提供的客户端 IP 和 GEO 信息

Edge Functions 适合轻量、高并发、低延迟 API。当前官方文档列出的限制包括：单函数代码包最大 5 MB、请求 Body 最大 1 MB、单次 CPU 时间片 200 ms。开发时必须将这些限制纳入设计。

参考：
- [EdgeOne Makers — Edge Functions](https://pages.edgeone.ai/document/edge-functions)
- [EdgeOne Makers — Functions 概览](https://pages.edgeone.ai/document/pages-functions-overview)

### 2.2 请求信息获取

通过 EdgeOne Edge Functions 的请求对象读取：

- `request.eo.clientIp`
- `request.eo.geo`

GEO 信息包括：

- ASN
- continent
- countryName
- countryCodeAlpha2
- countryCodeAlpha3
- regionName
- regionCode
- cityName
- latitude
- longitude

注意：EdgeOne 提供的 GEO 数据不包含直接可用的 IANA 时区字段，不能假设 `request.eo.geo` 已经包含时区。

参考：
[腾讯云 EdgeOne Request 文档](https://cloud.tencent.com/document/product/1552/81902)

### 2.3 整体架构

```text
嵌入式硬件
    |
    | HTTPS API Request
    | 设备时区 / GPS 坐标（可选）
    |
    v
EdgeOne Makers
    |
    v
Edge Functions
    |
    +-- 获取客户端公网 IP
    |
    +-- 获取 EdgeOne GEO 信息
    |
    +-- 查询公网 IP 所在时区
    |
    +-- 识别设备实际所在地时区
    |
    +-- 计算当前 UTC Offset / DST 状态
    |
    v
JSON Response
```

不再使用 Cloudflare Workers 作为中间处理层，不需要 VPS 作为反向代理。

## 3. 时区系统设计

### 3.1 必须使用 IANA 时区标识

所有时区统一使用 IANA Time Zone Database 标准标识。

正确示例：

```text
Asia/Shanghai
Australia/Sydney
Australia/Melbourne
Australia/Brisbane
Australia/Perth
Australia/Adelaide
Australia/Darwin
Australia/Hobart
```

禁止只保存固定 UTC 偏移量作为时区配置。

例如：

```text
UTC+10
UTC+11
```

固定偏移量无法正确处理夏令时切换。

### 3.2 公网 IP 时区

处理流程：

1. 使用 `request.eo.clientIp` 获取客户端 IP。
2. 读取 `request.eo.geo.latitude` 和 `longitude`。
3. 根据客户端 IP 的 GEO 坐标查询对应的 IANA 时区。
4. 返回公网 IP 所在地时区。
5. 同时保留 IP 地理位置数据及其来源。

时区查询方式：

优先采用稳定的坐标到 IANA 时区查询服务，或经过验证的地理时区边界数据库。

开发时需要评估：

- 中国大陆网络可用性。
- 澳大利亚网络可用性。
- 查询延迟。
- 服务稳定性。
- 请求配额及费用。
- 是否支持 IPv4 和 IPv6。
- 数据更新机制。
- 是否可以缓存查询结果。

不得将 EdgeOne 节点所在地时区误认为客户端 IP 所在地时区。

如果查询服务不可用，应返回明确的查询状态，不得伪造时区结果。

### 3.3 设备实际所在地时区

设备时区应支持两种输入方式。

**方式 A：设备直接上报 IANA 时区（优先）**

例如：

```json
{
  "deviceTimezone": "Australia/Sydney"
}
```

服务器验证时区名称合法后，直接使用该时区规则。

**方式 B：设备上报 GPS 坐标**

例如：

```json
{
  "deviceLocation": {
    "latitude": -33.8688,
    "longitude": 151.2093
  }
}
```

服务器根据坐标查询对应的 IANA 时区。

GPS 坐标必须进行范围验证：

- Latitude：-90 至 90
- Longitude：-180 至 180

如果两种输入同时存在，默认以设备明确配置的 IANA 时区为准，并保留 GPS 计算结果用于校验。

设备没有提供时区或坐标时：

- 不得自动把 IP 时区认定为实际安装地时区。
- 返回 `deviceTimezone: null`。
- 返回 `deviceTimezoneStatus: "not_configured"`。
- 可以提示设备完成时区配置。

如确实需要备用推断，应明确标记为 `ip_fallback`，不能与设备实际时区混淆。

### 3.4 中国大陆时区规则

中国大陆设备默认时区：

```text
Asia/Shanghai
```

中国大陆统一使用 UTC+8 民用时间，不实施夏令时。

设备可以允许用户修改配置，但默认出厂配置应为 `Asia/Shanghai`。

### 3.5 澳大利亚时区规则

澳大利亚必须支持不同州和地区的时区。

| 地区 | IANA 时区 | 夏令时 |
|---|---|---|
| Sydney | Australia/Sydney | 有 |
| Melbourne | Australia/Melbourne | 有 |
| Canberra | Australia/Sydney | 有 |
| Brisbane | Australia/Brisbane | 无 |
| Perth | Australia/Perth | 无 |
| Adelaide | Australia/Adelaide | 有 |
| Darwin | Australia/Darwin | 无 |
| Hobart | Australia/Hobart | 有 |

注意：

- 澳大利亚东部、中部和西部的标准时间不同。
- 部分州实施夏令时，部分州不实施。
- 夏令时开始和结束日期必须遵循对应地区的时区数据库规则。
- 不允许通过简单的月份判断夏令时。
- 不允许把所有澳大利亚设备统一设成 `Australia/Sydney` 后就认为时区处理完成。

## 4. 夏令时与 UTC Offset 处理

这是项目的核心功能之一。

### 4.1 必须支持自动夏令时

系统必须根据 IANA 时区规则自动计算：

- 当前当地时间
- 当前 UTC Offset
- 当前是否处于夏令时
- 夏令时切换后的 Offset

例如：

| 时区 | 标准时间 | 夏令时 |
|---|---|---|
| Australia/Sydney | UTC+10 | UTC+11 |
| Australia/Melbourne | UTC+10 | UTC+11 |
| Australia/Adelaide | UTC+9:30 | UTC+10:30 |
| Australia/Hobart | UTC+10 | UTC+11 |
| Australia/Brisbane | UTC+10 | 不变 |
| Australia/Perth | UTC+8 | 不变 |
| Asia/Shanghai | UTC+8 | 不变 |

以上仅为对应地区的常规规则说明，实际计算必须以 IANA 时区数据库为准。

### 4.2 时区计算要求

优先使用运行环境支持的 IANA 时区数据库能力，例如：

```js
Intl.DateTimeFormat
```

但必须通过 EdgeOne Makers 实际运行测试，确认：

1. 可以识别上述 IANA 时区。
2. 能正确计算当前 UTC Offset。
3. 能正确识别夏令时。
4. 能正确处理夏令时切换前后的时间。
5. 时区数据库更新后能够应用最新规则。

如果运行时的时区数据库能力不满足要求，应使用可靠的时区查询服务或独立计算方案。

不得自行硬编码澳大利亚夏令时切换日期。

### 4.3 时区数据更新

必须制定 IANA TZDB 更新策略。

时区数据库可能因为政府调整当地时间法规而更新，因此不能只在开发时验证一次。

应记录所使用的时区数据库版本（如果运行环境或查询服务能够提供），并建立定期验证机制。

## 5. API 设计

允许重新设计 API，不要求兼容原版 Who Arrives JSON 结构。

建议统一使用 `/api/v1` 版本前缀。

### 5.1 获取完整信息

```http
POST /api/v1/resolve
Content-Type: application/json
```

请求示例：

```json
{
  "device": {
    "id": "device-001",
    "market": "AU",
    "timezone": "Australia/Sydney"
  }
}
```

也支持 GPS 模式：

```json
{
  "device": {
    "id": "device-001",
    "market": "AU",
    "location": {
      "latitude": -33.8688,
      "longitude": 151.2093
    }
  }
}
```

### 5.2 成功响应格式

```json
{
  "success": true,
  "timestamp": "2026-12-14T00:00:00.000Z",
  "ip": {
    "address": "203.0.113.10",
    "version": 4
  },
  "geo": {
    "countryCode": "AU",
    "countryName": "Australia",
    "region": "New South Wales",
    "city": "Sydney",
    "latitude": -33.8688,
    "longitude": 151.2093,
    "asn": 12345
  },
  "timezones": {
    "ip": {
      "iana": "Australia/Sydney",
      "utcOffsetMinutes": 660,
      "isDaylightSaving": true,
      "source": "ip_geo",
      "status": "success"
    },
    "device": {
      "iana": "Australia/Sydney",
      "utcOffsetMinutes": 660,
      "isDaylightSaving": true,
      "source": "device",
      "status": "success"
    }
  }
}
```

注意：示例 IP、ASN 和时间数据仅用于说明响应结构，实际响应必须来自真实请求及计算结果。

### 5.3 API 端点

| 方法 | 路径 | 功能 |
|---|---|---|
| GET | `/api/v1/info` | 获取公网 IP、GEO 和 IP 时区 |
| POST | `/api/v1/resolve` | 获取完整信息及设备时区 |
| GET | `/api/v1/timezone` | 获取公网 IP 时区 |
| GET | `/api/v1/health` | 检查 API 运行状态 |

`/api/v1/resolve` 为硬件主要调用接口。

### 5.4 响应字段规范

公网 IP 时区：

- `timezones.ip.iana`
- `timezones.ip.utcOffsetMinutes`
- `timezones.ip.isDaylightSaving`
- `timezones.ip.source`
- `timezones.ip.status`

设备时区：

- `timezones.device.iana`
- `timezones.device.utcOffsetMinutes`
- `timezones.device.isDaylightSaving`
- `timezones.device.source`
- `timezones.device.status`

来源字段建议：

| source | 含义 |
|---|---|
| `ip_geo` | 根据公网 IP 地理位置推断 |
| `device` | 设备直接上报 IANA 时区 |
| `gps` | 根据设备 GPS 坐标计算 |
| `ip_fallback` | 设备未配置时使用 IP 推断作为备用值 |

时区状态建议：

- `success`
- `not_configured`
- `lookup_failed`
- `invalid_timezone`
- `unsupported_location`

## 6. 硬件固件要求

### 6.1 基本要求

硬件必须支持 HTTPS POST 请求。

设备需要具备以下能力：

- 发送 JSON。
- 解析 JSON 响应。
- 保存设备 ID。
- 保存设备时区配置。
- 处理 API 超时和重试。
- 处理时区配置更新。

### 6.2 市场配置

设备出厂时根据销售市场设置默认配置：

中国大陆：

```json
{
  "market": "CN",
  "timezone": "Asia/Shanghai"
}
```

澳大利亚：

```json
{
  "market": "AU",
  "timezone": null
}
```

澳大利亚设备首次安装时必须通过以下任一方式确定实际时区：

1. 安装人员选择城市。
2. 用户在设备配置界面选择时区。
3. 设备 GPS 提供安装位置。

如果无法取得实际安装地信息，应保持未配置状态，而不是默认把公网 IP 时区当作设备时区。

### 6.3 时区保存

硬件应保存 IANA 时区字符串，而不是仅保存 UTC Offset。

例如：

```text
Australia/Sydney
```

不能仅保存：

```text
UTC+10
```

固件可以在本地时钟显示时，根据 IANA 规则自动转换夏令时。

## 7. GEO 与时区查询实现

### 7.1 IP GEO

使用 EdgeOne 原生请求 GEO 数据。

不得信任普通客户端自行提交的 `X-Forwarded-For`、`CF-Connecting-IP` 等请求头作为真实 IP 来源。

不得继续使用 Cloudflare Worker 的 `request.cf` 作为 IP 和 GEO 的主要来源。

### 7.2 时区查询模块

将时区查询实现为独立模块，方便未来更换供应商：

```text
src/
  timezone/
    index.js
    ip-timezone.js
    coordinate-timezone.js
    validate-timezone.js
    offset.js
```

要求：

- 时区查询服务可替换。
- 不在业务代码中写死第三方 API 地址。
- 外部服务 API Key 使用 Makers 环境变量管理。
- 对外部查询设置合理超时。
- 查询失败时返回明确状态。
- 可以缓存稳定的 IP GEO 到时区映射结果。
- 不得缓存带有旧 UTC Offset 的完整时区结果，以免夏令时切换后返回过期偏移量。

### 7.3 查询服务选择

开发阶段需要比较至少两种实现：

**方案 A：第三方坐标时区查询 API**

优点：

- 集成简单。
- 无需打包完整时区边界数据库。
- 数据更新由服务商负责。

缺点：

- 依赖外部网络。
- 可能产生请求费用。
- 中国大陆和澳大利亚的访问质量需要实测。

**方案 B：自维护时区边界数据库**

优点：

- 可以减少运行时第三方 API 调用。
- 可自行控制数据更新和查询逻辑。

缺点：

- 数据体积和 CPU 消耗需要评估。
- 需要维护时区边界数据。
- 必须确认能够适配 Edge Functions 的 5 MB 代码包限制。

优先选择在 Edge Functions 限制内，可靠性、准确性和延迟综合表现最佳的方案。

如果完整时区边界数据库无法满足 Edge Functions 的限制，不应强行塞入函数包，可以考虑把时区查询拆分到 Makers Cloud Functions。

## 8. 性能与缓存

API 主要用于嵌入式硬件，要求响应轻量、稳定。

建议：

- API 响应采用 JSON。
- 不返回无用的大字段。
- 设置合理的外部查询超时。
- IP GEO 时区映射可按数据来源设置缓存。
- 不缓存设备身份相关的私有响应。
- 不允许缓存不同设备的时区配置响应。
- 返回正确的 `Cache-Control`。
- 对健康检查接口提供轻量响应。

建议初始目标：

| 指标 | 目标 |
|---|---|
| API 响应体 | 尽量小于 5 KB |
| 内部处理 CPU 时间 | 尽量小于 100 ms |
| 正常请求成功率 | 不低于 99.9% |
| 时区结果 | 返回 IANA 标识 |
| 查询失败 | 明确返回状态，不伪造结果 |

性能目标属于开发验收目标，实际结果需要在中国大陆和澳大利亚网络环境中测试。

## 9. 安全要求

1. 所有 API 强制 HTTPS。
2. 对请求 Body 进行大小和格式限制。
3. 验证时区名称是否合法。
4. 验证 GPS 坐标范围。
5. 设置请求频率限制。
6. 设备身份认证采用独立设备凭证，不使用所有设备共用的明文全局密钥。
7. 设备凭证不得出现在响应内容和日志中。
8. 对外部时区查询服务的密钥使用环境变量管理。
9. 不允许客户端通过伪造 IP 请求头修改服务器识别到的真实公网 IP。
10. 默认不长期保存设备公网 IP 和 GPS 坐标；确需记录时应明确数据用途和保存期限。

## 10. 项目结构建议

建议使用 Makers 原生 Edge Functions 项目结构：

```text
/
├── edge-functions/
│   └── api/
│       └── v1/
│           ├── info.js
│           ├── resolve.js
│           ├── timezone.js
│           └── health.js
│
├── src/
│   ├── geo/
│   │   ├── client-ip.js
│   │   └── client-geo.js
│   │
│   ├── timezone/
│   │   ├── ip-timezone.js
│   │   ├── coordinate-timezone.js
│   │   ├── device-timezone.js
│   │   ├── offset.js
│   │   └── validation.js
│   │
│   ├── response/
│   │   └── json.js
│   │
│   └── security/
│       ├── auth.js
│       └── validation.js
│
├── tests/
│   ├── api.test.js
│   ├── timezone.test.js
│   ├── dst.test.js
│   ├── china.test.js
│   └── australia.test.js
│
├── README.md
└── edgeone.json
```

具体目录和文件可根据 Makers 实际构建约定调整。

Edge Functions 的文件系统路由应与最终 API 路径保持一致。

## 11. 测试与验收

### 11.1 中国大陆测试

至少测试：

- 上海：`Asia/Shanghai`
- 北京：`Asia/Shanghai`
- 广州：`Asia/Shanghai`
- 深圳：`Asia/Shanghai`

验收要求：

- IP 时区识别正常。
- 设备时区识别正常。
- UTC Offset 为 +480 分钟。
- 不发生错误的夏令时切换。

### 11.2 澳大利亚测试

至少测试：

- Sydney：`Australia/Sydney`
- Melbourne：`Australia/Melbourne`
- Brisbane：`Australia/Brisbane`
- Perth：`Australia/Perth`
- Adelaide：`Australia/Adelaide`
- Darwin：`Australia/Darwin`
- Hobart：`Australia/Hobart`

验收要求：

- 各地区返回正确 IANA 时区。
- 夏令时地区能自动切换。
- 不实施夏令时的地区保持标准时间。
- 不同地区不能错误地共用同一个 UTC Offset。

### 11.3 夏令时专项测试

必须测试：

1. 夏令时开始前。
2. 夏令时开始后。
3. 夏令时结束前。
4. 夏令时结束后。
5. 夏令时切换日期附近的时间。
6. 跨年时间。
7. 闰年时间。

测试不能只验证某一天的 UTC Offset，还必须验证时区规则在日期变化后自动生效。

### 11.4 网络测试

分别在中国大陆和澳大利亚进行实际网络测试：

- Wi-Fi 网络。
- 有线网络。
- 不同运营商。
- IPv4。
- IPv6（如设备网络支持）。
- VPN 或代理网络。

需要确认：

- EdgeOne 返回的客户端 IP 符合预期。
- IP GEO 与 IP 时区对应正确。
- 设备实际时区不会因为网络出口变化而改变。
- 查询失败时不会返回错误的默认时区。

### 11.5 API 异常测试

测试：

- 缺少设备时区。
- 非法 IANA 时区。
- GPS 坐标超范围。
- 无效 JSON。
- 第三方时区服务超时。
- IP GEO 信息缺失。
- 设备认证失败。
- 请求频率超限。

所有异常必须返回规范 JSON 错误信息。

## 12. 部署要求

部署平台：EdgeOne Makers。

部署方式：

1. 创建 Makers 项目。
2. 连接 GitHub 仓库。
3. 使用 Edge Functions。
4. 本地使用 EdgeOne CLI 进行调试。
5. 使用 Preview 环境进行测试。
6. 测试通过后发布 Production。
7. 绑定自定义域名 `time.luomuyu.xyz`。
8. 配置 HTTPS 证书。
9. 使用真实中国大陆和澳大利亚网络完成最终验收。

原有 `luomuyu.xyz` 根域名及其他 DNS 记录不应受到影响，只调整 `time.luomuyu.xyz` 所需的接入配置。

参考：
- [Makers 部署流程](https://pages.edgeone.ai/document/deployment-overview)
- [Makers 构建与环境管理](https://pages.edgeone.ai/document/build-guide)

## 13. 开发交付物

最终必须交付：

1. 完整可部署的 EdgeOne Makers 项目源代码。
2. 所有 API 路由。
3. 双时区识别模块。
4. IANA 时区验证与 UTC Offset 计算模块。
5. 澳大利亚夏令时专项测试。
6. 中国大陆时区测试。
7. API 接口文档。
8. 嵌入式硬件请求和响应示例。
9. 固件端时区配置说明。
10. Makers 部署说明。
11. 环境变量配置说明。
12. 故障排查说明。

不接受只提供代码片段或伪代码作为最终交付。

## 14. 最终验收标准

项目完成必须同时满足：

- [ ] 运行于 EdgeOne Makers。
- [ ] 优先采用 Edge Functions。
- [ ] 无需 Cloudflare Worker。
- [ ] 无需 VPS。
- [ ] 能获取 EdgeOne 提供的真实客户端 IP。
- [ ] 能获取 EdgeOne GEO 信息。
- [ ] 能独立返回公网 IP 推断时区。
- [ ] 能独立返回设备实际所在地时区。
- [ ] 支持设备直接上报 IANA 时区。
- [ ] 支持 GPS 坐标计算时区。
- [ ] 中国大陆默认时区正确。
- [ ] 澳大利亚各地区时区正确。
- [ ] 澳大利亚夏令时自动切换正确。
- [ ] 返回当前 UTC Offset。
- [ ] 返回夏令时状态。
- [ ] 不把 IP 时区误认为设备实际时区。
- [ ] 查询失败时返回明确状态。
- [ ] 通过中国大陆和澳大利亚真实网络测试。
- [ ] 完整项目可在 Makers 中部署运行。

---

**开发优先级：**

1. 首先实现 EdgeOne 客户端 IP 和 GEO 获取。
2. 实现 IP 时区与设备时区双轨处理。
3. 实现 IANA 时区和夏令时计算。
4. 完成 API 和硬件端协议。
5. 完成中国大陆及澳大利亚测试。
6. 完成 Makers Production 部署。

**最终设计原则：公网 IP 时区描述网络出口位置，设备时区描述设备实际安装位置。两者必须独立、准确、可验证，并始终遵循 IANA 时区及夏令时规则。**