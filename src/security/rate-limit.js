// 轻量限流（需求 9.5）。
// 基于 isolate 内存的固定窗口计数器，按客户端 IP 维度。
// 注意：这是单实例尽力限流，多副本场景应同时在 EdgeOne 控制台配置
// 平台级速率限制规则（见 docs/deployment.md）。

import { DEFAULT_RATE_LIMIT_PER_MINUTE } from '../config.js';

const WINDOW_MS = 60 * 1000;
const windows = new Map(); // key -> { start, count }

export function getRateLimitPerMinute(env) {
  const value = Number(env && env.RATE_LIMIT_PER_MINUTE);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_RATE_LIMIT_PER_MINUTE;
}

/**
 * @returns {{ allowed: true, remaining: number } | { allowed: false, retryAfterSeconds: number }}
 */
export function checkRateLimit(key, limitPerMinute) {
  if (!limitPerMinute || limitPerMinute <= 0) return { allowed: true, remaining: Infinity };
  const now = Date.now();

  // 偶发清理过期窗口，防止 Map 无限增长
  if (windows.size > 10000) {
    for (const [k, w] of windows) {
      if (now - w.start >= WINDOW_MS) windows.delete(k);
    }
  }

  let window = windows.get(key);
  if (!window || now - window.start >= WINDOW_MS) {
    window = { start: now, count: 0 };
    windows.set(key, window);
  }
  window.count += 1;

  if (window.count > limitPerMinute) {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((window.start + WINDOW_MS - now) / 1000)) };
  }
  return { allowed: true, remaining: limitPerMinute - window.count };
}
