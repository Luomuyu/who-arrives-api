// 兜底路由：未匹配到的路径统一返回 JSON 404。
import { handleNotFoundRequest } from '../src/routes/not-found.js';

export function onRequest(context) {
  return handleNotFoundRequest(context);
}
