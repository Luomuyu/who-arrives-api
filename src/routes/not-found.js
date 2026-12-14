// 未匹配路由的统一 404（JSON，需求 11.5：所有异常返回规范 JSON）。

import { jsonError, methodNotAllowed } from '../response/json.js';

export function handleNotFoundRequest(context) {
  if (context.request.method !== 'GET') return methodNotAllowed('GET');
  return jsonError('NOT_FOUND', '接口不存在，请查阅 / 的服务目录。', { status: 404 });
}
