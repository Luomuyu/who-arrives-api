# 环境变量配置说明

在 Makers 控制台 → 项目设置 → 环境变量 中配置（可分别配置 Preview / Production）。代码统一通过 `context.env.<VAR>` 读取；本地 `edgeone makers dev` 会同步控制台变量。

## 变量一览

| 变量 | 必填 | 默认 | 说明 |
|---|---|---|---|
| `DEVICE_CREDENTIALS` | 生产建议必填 | 无 | 设备凭证表，JSON 对象：`{"<deviceId>": "<每设备独立密钥>"}`。密钥要求 ≥32 字符 |
| `AUTH_REQUIRED` | 否 | 不开启 | `"1"` 或 `"true"` 时 `/api/v1/resolve` 强制设备认证；开启但未配置 `DEVICE_CREDENTIALS` 时该接口返回 500（fail-closed） |
| `RATE_LIMIT_PER_MINUTE` | 否 | `120` | 每客户端 IP 每分钟请求上限（isolate 内固定窗口） |

外部时区查询服务的 Key 无需配置——默认方案为本地边界数据库，零外部调用（见 docs/timezone-design.md）。未来若切换到外部供应商，仅需在 `src/timezone/` 内替换 provider 并新增对应变量（如 `TIMEZONE_API_KEY`），业务代码不写死第三方地址。

## 设备凭证生成与登记（需求 9.6）

每台设备一枚独立随机密钥：

```bash
# 每台设备执行一次，产线把输出写入设备安全存储，同时登记到凭证表
openssl rand -hex 32
# 例如：3f9a...（64 个十六进制字符）
```

`DEVICE_CREDENTIALS` 示例（控制台中为一段 JSON 文本）：

```json
{"device-001": "8f14e45fceea167a5a36dedd4bea254375c6e5c9a1e6d5f9b3c2e7a1d4f8b6c5", "device-002": "c1c4..."}
```

要点：

- 密钥仅存在于设备安全存储与 Makers 环境变量，**绝不出现在代码仓库、响应体与日志**；
- 吊销设备 = 从 JSON 中删除对应条目并保存（部署后生效）；轮换密钥 = 替换对应值；
- 设备数量大时建议后续迁移到 KV 存储的密钥表（代码已将凭证读取收敛在 `src/security/auth.js` 单点，便于替换）。

## 安全建议

1. 生产环境务必设置 `AUTH_REQUIRED=1` 并配置完整凭证表。
2. Preview 与 Production 使用**不同**的凭证表，避免测试凭证泄露影响生产。
3. 定期（如每半年）轮换密钥；泄露事件发生时立即轮换。
4. 环境变量值变更后需重新部署（或按控制台提示重启函数实例）生效。
