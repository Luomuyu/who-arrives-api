// 进程内（单 isolate 生命周期）简易 LRU + TTL 缓存。
// 仅用于缓存稳定的「坐标 → IANA 时区名」映射结果；
// 严禁缓存带 UTC Offset 的完整时区结果，否则夏令时切换后会返回过期偏移量（需求 7.2）。

export function createMemoryCache({ maxEntries = 4096, ttlMs = 24 * 60 * 60 * 1000 } = {}) {
  // Map 的迭代顺序即插入顺序，借助删除重插实现 LRU 触碰更新。
  const store = new Map();

  return {
    get(key) {
      const hit = store.get(key);
      if (hit === undefined) return undefined;
      if (Date.now() > hit.expiresAt) {
        store.delete(key);
        return undefined;
      }
      store.delete(key);
      store.set(key, hit);
      return hit.value;
    },
    set(key, value) {
      if (store.size >= maxEntries) {
        const oldest = store.keys().next().value;
        if (oldest !== undefined) store.delete(oldest);
      }
      store.set(key, { value, expiresAt: Date.now() + ttlMs });
    },
    get size() {
      return store.size;
    },
  };
}
