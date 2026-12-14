# 故障排查说明

## 快速定位

1. `GET /api/v1/health` —— 一切排查的起点。`status` 与 `runtime.tzEngine` 说明运行时能力，`auth` 说明认证配置是否被服务端读到。
2. Makers 控制台 → 日志分析，按 `EO-LOG-UUID`（响应头/日志中的请求唯一标识）检索单次请求。

## 常见问题

### health.status 为 "degraded" 或 zones 中偏移为 null

运行时 `Intl.DateTimeFormat` 异常（ICU 时区数据缺失或受限）。这是部署环境的严重问题：

- 确认部署在 EdgeOne Edge Functions（不是其他平台）；
- 重新部署一次；仍异常则收集 health 完整响应（含 `detail`）提工单；
- 服务在 degraded 下仍会返回 IANA 区名，但 `utcOffsetMinutes` 等为 null 并标注 `lookup_failed`——不会返回错误偏移量。

### info 返回 timezone.status = "lookup_failed"

EdgeOne 未提供 GEO（`request.eo.geo` 缺失或无坐标）。属平台侧数据缺失，服务如实返回失败状态而非伪造结果：

- 确认请求确实经过 EdgeOne 边缘（本地 `edgeone makers dev` 下 GEO 为空属正常）；
- 在控制台确认 GEO 解析功能已随站点开启；
- 偶发缺失可由设备端重试解决。

### IP 地址不对 / 显示内网地址

- 服务只读取 `request.eo.clientIp`。若出现内网地址，说明流量未经过 EdgeOne（如直连回源、本地调试），或站点接入配置异常。
- 客户端伪造 `X-Forwarded-For` 不会影响结果——这是设计行为。

### resolve 返回 401

- 时间戳偏差超 ±300 秒：最常见原因是设备 RTC 未校时。先让设备完成 NTP 同步再重试。
- 401 且消息为「未知设备」：`deviceId` 不在 `DEVICE_CREDENTIALS` 中，或 Preview/Production 用了不同凭证表。
- 签名消息格式必须严格为 `METHOD:PATH:deviceId:unixSeconds`（PATH 为 `/api/v1/resolve`，不带域名/查询串；方法大写）。
- 若是 `AUTH_MISCONFIGURED`（500）：开启了 `AUTH_REQUIRED` 但未配置凭证，属服务端配置错误。

### resolve 返回 429

按 `Retry-After` 退避。若为正常业务量触发，调高 `RATE_LIMIT_PER_MINUTE` 并/或配置平台级限流白名单；同时检查设备端是否存在重试风暴（指数退避未生效）。

### 设备时区 status = "invalid_timezone"

设备保存的字符串不是合法 IANA 区名。常见错误：`UTC+10`（固定偏移，按设计拒绝）、`Australia/Sydney `（带空格，服务端会 trim 后再校验，一般可过）、大小写错误（服务端大小写不敏感）、本地化写法（`悉尼时间`）。让设备重新配置为标准 IANA 名（清单见 docs/firmware.md 第 5 节）。

### 设备时区 status = "not_configured"（预期行为）

设备既未上报时区也未上报坐标。按需求不使用 IP 时区兜底；如业务确实需要兜底，请求时显式携带 `device.allowIpFallback: true`，响应 `source` 将标注 `ip_fallback`。

### 时区偏移在夏令时切换日"不切换"

- 先看 `health.zones`：若线上 Sydney 偏移正确而设备侧错误，问题在设备端（把偏移缓存进了固件存储）。固件应在每次 resolve 后刷新偏移，不得持久化。
- 若 health 中也错误：确认是否运行了旧版本部署，重新部署；再看 `runtime.tzEngine.tzData.generatedAt` 与数据版本（见 docs/timezone-design.md）。

### normalizedFrom 字段出现（如 "Asia/Urumqi"）

不是错误：设备/GPS 落在 IANA 的 `Asia/Urumqi` 区，服务端按中国大陆民用时间策略归一化为 `Asia/Shanghai`，原区名保留在该字段供审计（docs/timezone-design.md 第 4 节）。

### edgeone makers dev 本地调试异常

- CLI 本地无法访问节点缓存/回源（平台限制），涉及缓存的对比测试请在 Preview 环境做；
- 本地环境变量为空导致 401/500：先在控制台配置变量，CLI 会同步；
- 改了 `edge-functions/` 或 `src/` 后需重启 dev 进程。

### 部署后 404

- 确认函数文件位于 `edge-functions/api/v1/`（路径必须与 URL 一致，大小写敏感）；
- 确认构建日志没有函数打包错误（相对 import 路径写错会在此暴露）；
- 未匹配路由统一走 `edge-functions/[[default]].js` 返回 JSON 404，若返回了平台默认 404 页说明函数未被识别，检查目录名。
