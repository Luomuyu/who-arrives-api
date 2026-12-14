// EdgeOne Edge Functions 入口：GET / 服务目录。
import { handleRootRequest } from '../src/routes/root.js';

export function onRequest(context) {
  return handleRootRequest(context);
}
