// GET / —— 服务目录，便于人工与硬件初步连通性检查。

import { SERVICE_NAME, SERVICE_VERSION, API_VERSION } from '../config.js';
import { jsonOk, methodNotAllowed } from '../response/json.js';

const ENDPOINTS = [
  { method: 'GET', path: '/api/v1/health', description: '运行状态与时区能力自检' },
  { method: 'GET', path: '/api/v1/info', description: '公网 IP、GEO 与 IP 时区' },
  { method: 'GET', path: '/api/v1/timezone', description: '公网 IP 时区' },
  { method: 'POST', path: '/api/v1/resolve', description: '完整信息 + 设备实际所在地时区（硬件主接口）' },
];

export function handleRootRequest(context) {
  const { request } = context;
  if (request.method !== 'GET') return methodNotAllowed('GET');
  return jsonOk({
    success: true,
    service: SERVICE_NAME,
    version: SERVICE_VERSION,
    apiVersion: API_VERSION,
    timestamp: new Date().toISOString(),
    endpoints: ENDPOINTS,
  });
}
