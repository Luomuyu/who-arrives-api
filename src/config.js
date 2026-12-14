// 全局配置常量。运行时可调项（密钥、限流阈值等）通过 Makers 环境变量传入，见 docs/env.md。

export const SERVICE_NAME = 'who-arrives-api';
export const SERVICE_VERSION = '1.0.0';
export const API_VERSION = 'v1';

// POST 请求体上限。EdgeOne 平台上限为 1 MB，这里对硬件接口收紧到 16 KB，
// 正常设备请求远小于该值，超大请求直接拒绝。
export const MAX_BODY_BYTES = 16 * 1024;

// 认证时间戳允许偏差（秒），防重放。
export const AUTH_TIMESTAMP_WINDOW_SECONDS = 300;

// 默认限流：每客户端 IP 每分钟请求数（仅单 isolate 内生效，平台侧建议另配规则）。
export const DEFAULT_RATE_LIMIT_PER_MINUTE = 120;

// /api/v1/health 中现场计算并返回的时区样例，
// 用于在真实运行环境验证 IANA 识别、UTC Offset 与夏令时能力（需求 4.2）。
export const HEALTH_SAMPLE_ZONES = [
  'Asia/Shanghai',
  'Australia/Sydney',
  'Australia/Melbourne',
  'Australia/Brisbane',
  'Australia/Perth',
  'Australia/Adelaide',
  'Australia/Darwin',
  'Australia/Hobart',
];
