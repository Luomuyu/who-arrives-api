// GET /api/v1/timezone —— 公网 IP 时区（轻量响应，不含 GEO 详情）。
import { handleIpInfoRequest } from '../../../src/routes/ip-info.js';

export function onRequest(context) {
  return handleIpInfoRequest(context, { includeGeo: false });
}
