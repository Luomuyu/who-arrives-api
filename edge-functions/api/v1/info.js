// GET /api/v1/info —— 公网 IP、GEO 与 IP 时区。
import { handleIpInfoRequest } from '../../../src/routes/ip-info.js';

export function onRequest(context) {
  return handleIpInfoRequest(context, { includeGeo: true });
}
