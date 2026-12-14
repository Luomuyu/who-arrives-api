# 时区识别方案设计（需求 3.2 / 4.3 / 7.3）

## 1. 为什么不用第三方坐标时区 API（方案 A）

开发阶段对两种实现做过对比：

| 维度 | 方案 A：第三方坐标时区 API | 方案 B：自维护时区边界数据库（**已采用**） |
|---|---|---|
| 集成成本 | 低，但要处理鉴权、配额、错误语义 | 中，一次性引入数据 |
| 运行时依赖 | 每次查询一次跨网调用 | 零外部调用，纯本地计算 |
| 中国大陆网络质量 | 未知/需实测，可能被墙或高延迟 | 无影响 |
| 澳大利亚网络质量 | 需实测 | 无影响 |
| 延迟 | 数十至数百 ms（加在每次请求上） | <1 ms（73 KB 字符串查表） |
| 费用 | 按次计费，随设备数线性增长 | 无 |
| API Key 管理 | 需要，且在边缘函数中需防泄露 | 不需要 |
| 数据更新 | 服务商负责 | 需自建更新流程（见第 5 节） |
| 体积/CPU | 无 | 73 KB 数据 + 查表，远低于 5 MB / 200 ms 限制 |
| 故障面 | 服务商故障、限流、区域不可达 → 主链路故障 | 无外部故障面 |

嵌入式硬件场景对可用性要求 99.9%（需求 8）：方案 A 把一个外部服务的 SLO 叠加进了主链路，且中国大陆访问第三方时区 API 的可用性不可控。**结论：采用方案 B**，坐标→时区查询完全本地化；同时保留供应商可替换性（查询收敛在 `src/timezone/coordinate-timezone.js` 单文件，业务代码不写死任何第三方地址，未来切换只需替换该模块并新增环境变量）。

如果未来数据规模超出 Edge Functions 限制（当前 73 KB，几乎不可能），可把该模块整体迁至 Makers Cloud Functions（Node.js，无 5 MB 限制），Edge Function 走内部调用——架构上已预留该拆分路径。

## 2. IP 时区的解析链（需求 3.2）

1. `request.eo.clientIp`：EdgeOne 平台注入的真实客户端公网 IP（IPv4/IPv6 均支持）。任何客户端可伪造的头（`X-Forwarded-For`、`CF-Connecting-IP` 等）一律不读。
2. `request.eo.geo` 的 `latitude/longitude`：EdgeOne 对该 IP 的地理定位。
3. 坐标 → IANA 区名：本地边界数据库精确查询（能区分 Broken Hill、Eucla、Lord Howe 这类州内特例）。结果按 0.01° 网格缓存时区**名**（LRU + 24h TTL）；**绝不缓存带 UTC Offset 的完整结果**，偏移量永远现算，杜绝夏令时切换后返回过期偏移（需求 7.2）。
4. 坐标缺失时的保守回退：仅当时区与行政区严格一一对应时使用——中国大陆（全境 UTC+8 民用时间，`country_fallback`）与澳大利亚各州/领地（`region_fallback`），其余地区如实返回 `lookup_failed`。
5. `request.eo.geo` 无 IANA 字段（平台限制，需求 2.2），因此不存在"直接读时区"的捷径，也绝不会把边缘节点所在地误认为客户端所在地。

## 3. 设备时区的解析链（需求 3.3）

优先级 `device.timezone`（校验通过的 IANA 名）> `device.location`（GPS）> 显式 `allowIpFallback`（标注 `ip_fallback`）> `not_configured`。两者同时提供时以显式配置为准，GPS 结果保留在 `validation` 中交叉校验。全程与 IP 时区使用独立的解析与响应字段，互不污染。

## 4. 中国大陆民用时间策略（需求 3.4）

IANA 数据库中 `Asia/Urumqi`（及已废弃的 `Asia/Chongqing` 等别名）覆盖新疆等地，但其民用时间与 `Asia/Shanghai` 完全一致（中国全境法定统一使用北京时间）。策略：

- 校验层先把废弃别名规范到现行区名（`src/timezone/validate-timezone.js`）；
- 结果层把 `Asia/Urumqi` 归一化为 `Asia/Shanghai`，并在响应中用 `normalizedFrom: "Asia/Urumqi"` 留痕（`src/timezone/china.js`）；
- 效果：中国大陆任意坐标/IP 得到的都是 `Asia/Shanghai`、UTC+8、全年无夏令时，满足验收（UTC Offset +480）。

## 5. 时区数据更新机制（需求 4.3）

系统涉及**两份**时区数据，更新机制独立：

### 5.1 运行时 TZDB（偏移与夏令时规则的权威来源）

- 来源：EdgeOne Edge Functions 的 V8 ICU 内置 IANA TZDB，随平台升级自动更新——政府调整法规、IANA 发版后，无需改代码即可生效。
- **验证**（部署即验证 + 例行验证）：
  - `GET /api/v1/health` 现场计算 8 个必需时区并返回 `sampleZoneCheck`（悉尼夏令时 +660 的自检），部署后立即确认运行时能力；
  - 每年 4 月 / 10 月澳洲切换日后第一天例行核对（docs/deployment.md 第 7 节）；
  - 本地测试套件包含全年逐日扫描，能捕获规则漂移。
- **版本记录**：health 响应中返回引擎自检结果；Node 侧可用 `process.config.variables.icu_version` 类比，但边缘运行时不暴露 ICU 版本号，因此以行为验证（而非版本号）作为准绳——`sampleZoneCheck` 是硬校验。

### 5.2 vendored 边界数据（坐标→区名映射）

- 来源：`tz-lookup` v6.1.25（基于 timezone-boundary-builder 绘制的 IANA 边界），文件 `src/timezone/tzdata.js`（约 80 KB，CC0 1.0 Universal 许可，原始 LICENSE 已随附）。
- 版本记录：文件头与 health 响应的 `tzData: { vendor, version, generatedAt }`。
- **刷新流程**（IANA 边界变化时，通常数年一次）：

  ```bash
  mkdir -p .scratch/tz-pkg && npm pack tz-lookup --pack-destination .scratch/tz-pkg
  tar -xzf .scratch/tz-pkg/tz-lookup-*.tgz -C .scratch/tz-pkg/extracted --strip-components=1 2>/dev/null || (mkdir -p .scratch/tz-pkg/extracted && tar -xzf .scratch/tz-pkg/tz-lookup-*.tgz -C .scratch/tz-pkg/extracted)
  node tools/vendor-tzdata.mjs .scratch/tz-pkg/extracted/package/tz.js --version <新版本号>
  node tools/verify-tzdata.mjs .scratch/tz-pkg/extracted/package/tz.js   # 差分验证：与原始包逐点比对
  npm test                                                              # 全量回归（城市/DST 已知事实）
  ```

  通过后提交新的 `tzdata.js`，推送即完成发布。

### 5.3 两份数据不一致时以谁为准

偏移与夏令时一律以运行时 TZDB 为准；边界数据只决定"这是哪个区名"。即使边界数据滞后（如某地改属新时区），只要运行时 TZDB 是新的，返回的偏移依然正确，只是区名可能滞后——因此例行验证以 health 的实际偏移为准绳。

## 6. 夏令时计算的实现约束

- 使用 `Intl.DateTimeFormat` 的 `formatToParts` 计算偏移（`src/timezone/offset.js`），不硬编码任何切换日期（需求 4.2）；
- 夏令时判定用「当年 1 月/7 月偏移的较小值」为标准基线，当前偏移更大即夏令时——对南/北半球与半小时时区（Lord Howe）均成立；
- `hourCycle: 'h23'` 规避午夜 24:00 表示问题；
- 运行时若 Intl 异常，返回 `lookup_failed` 且 `iana` 保留、偏移为 null——宁可缺失不可错误（需求 3.2）。
