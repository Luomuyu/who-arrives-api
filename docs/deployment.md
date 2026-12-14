# Makers 部署说明

部署平台：腾讯云 EdgeOne Makers（Edge Functions）。无需 Cloudflare Worker、无需 VPS。

## 1. 前置

- GitHub 仓库（本项目根目录即仓库根，`edge-functions/` 为函数目录）。
- EdgeOne 控制台账号，已开通 Makers。

## 2. 部署步骤（需求 12）

1. 将本仓库推送到 GitHub，仓库名建议 `who-arrives-api`（package.json 与服务标识已按此命名；若改用其他仓库名不影响部署）。
2. Makers 控制台 → 创建项目 → 关联该 GitHub 仓库。
3. 构建配置：本项目为纯 Edge Functions 项目，**零构建**——无需 buildCommand / outputDirectory（edgeone.json 已提供 API 头部与禁缓存配置）。函数包约 90 KB，远低于 5 MB 限制。
4. 在控制台配置环境变量（见 docs/env.md）：至少 `DEVICE_CREDENTIALS`（生产建议）与 `AUTH_REQUIRED=1`、`RATE_LIMIT_PER_MINUTE`。Preview 与 Production 可分别配置。
5. 推送代码自动构建发布；先用 **Preview 环境**验证，再发布 **Production**。
6. 本地调试：`npm install -g edgeone && edgeone makers dev`（CLI 会同步控制台环境变量到本地；注意本地 CLI 的 `fetch` 无法访问节点缓存/回源）。
7. 绑定自定义域名 `time.luomuyu.xyz` 并签发 HTTPS 证书。只需新增该子域名的 CNAME 接入记录，`luomuyu.xyz` 根域名与其他 DNS 记录不受影响。
8. 生产验收（第 6 节）通过后固定发布。

## 3. 部署后自检清单

```bash
# 1) 服务目录可达
curl -s https://time.luomuyu.xyz/
# 2) 健康检查：status 必须为 ok，且 8 个 zones 全部有偏移值
curl -s https://time.luomuyu.xyz/api/v1/health
# 3) IP 时区：在大陆网络执行应返回 Asia/Shanghai / 480；澳洲网络返回对应州时区
curl -s https://time.luomuyu.xyz/api/v1/info
# 4) 主接口
curl -s -X POST https://time.luomuyu.xyz/api/v1/resolve \
  -H 'Content-Type: application/json' \
  -d '{"device":{"id":"smoke-001","market":"AU","timezone":"Australia/Sydney"}}'
```

关键判定：

- `health.status == "ok"` 且 `runtime.tzEngine.sampleZoneCheck == true`——证明生产运行时能识别 IANA 并正确计算夏令时（需求 4.2 的运行时验证）；
- `health.zones` 中 `Australia/Sydney.utcOffsetMinutes` 在澳洲夏令时季（10 月首个周日 ~ 次年 4 月首个周日）应为 660，其余时间 600；
- `info` 的 `ip.address` 必须是发起请求网络的真实出口 IP（对比本机公网 IP 核对）。

## 4. 平台级限流与缓存

- 本服务已设 isolate 内限流 + `Cache-Control: no-store` + edgeone.json `caches: cacheTtl=-1`（/api/v1/** 禁止平台缓存）。
- 建议在 EdgeOne 控制台再为 `/api/v1/*` 配置平台级速率限制规则（多副本下 isolate 限流不共享计数）。

## 5. 发布流程与回滚

- 每次推送触发构建；生产发布前先在 Preview 域名验证（Preview 与 Production 环境变量独立）。
- 回滚：Makers 控制台的部署历史中选择上一版本重新发布即可。

## 6. 真实网络验收（需求 11.4）

在中国大陆与澳大利亚分别执行，覆盖：Wi-Fi、有线、不同运营商、IPv4、IPv6（如支持）、VPN/代理。

### 6.1 中国大陆（需求 11.1）

在上海、北京、广州、深圳各执行：

```bash
curl -s https://time.luomuyu.xyz/api/v1/info
curl -s -X POST https://time.luomuyu.xyz/api/v1/resolve \
  -H 'Content-Type: application/json' \
  -d '{"device":{"id":"cn-test","market":"CN","timezone":"Asia/Shanghai"}}'
```

验收：IP 时区识别正常（`Asia/Shanghai`）；设备时区正常；`utcOffsetMinutes == 480`；`isDaylightSaving == false`（任何日期）；无错误夏令时切换。可在 `https://time.luomuyu.xyz/api/v1/health` 的 zones 里直接确认。

### 6.2 澳大利亚（需求 11.2）

在七个地区实测（现场或对应出口网络）：

| 地点 | 预期 timezones.ip.iana |
|---|---|
| Sydney | `Australia/Sydney` |
| Melbourne | `Australia/Melbourne` |
| Brisbane | `Australia/Brisbane`（无夏令时） |
| Perth | `Australia/Perth`（无夏令时） |
| Adelaide | `Australia/Adelaide` |
| Darwin | `Australia/Darwin`（无夏令时） |
| Hobart | `Australia/Hobart` |

验收：各区返回正确 IANA；夏令时州自动切换、非夏令时州恒定；不同地区不共用错误偏移。设备实际时区不随网络出口变化（携带固定 `device.timezone` 调用 resolve，出口换网络后 `timezones.device` 应保持不变，仅 `timezones.ip` 变化）。

### 6.3 异常路径抽测（需求 11.5）

```bash
curl -s -X POST https://time.luomuyu.xyz/api/v1/resolve -H 'Content-Type: application/json' -d '{bad json}'          # 400 INVALID_JSON
curl -s -X POST https://time.luomuyu.xyz/api/v1/resolve -H 'Content-Type: application/json' -d '{"device":{"location":{"latitude":91,"longitude":0}}}'  # 400 INVALID_COORDINATES
curl -s -X POST https://time.luomuyu.xyz/api/v1/resolve -H 'Content-Type: application/json' -d '{"device":{"timezone":"UTC+10"}}'                       # 200 invalid_timezone
curl -s https://time.luomuyu.xyz/api/v1/unknown                                                                                    # 404 NOT_FOUND
```

## 7. 上线后例行验证（需求 4.3）

- 监控拨测 `GET /api/v1/health`：`status != ok` 或 `sampleZoneCheck != true` 告警。
- 每年 4 月与 10 月澳洲切换日后第一天，核对 health.zones 与 `/api/v1/info`（澳洲出口）偏移已翻转。
- 关注时区规则变化（政府调整法规时 IANA 会发版），按 docs/timezone-design.md 的更新机制执行。
