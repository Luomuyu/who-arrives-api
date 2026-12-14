// POST /api/v1/resolve —— 硬件主接口：完整信息 + 设备实际所在地时区。
import { handleResolveRequest } from '../../../src/routes/resolve.js';

export async function onRequest(context) {
  return handleResolveRequest(context);
}
