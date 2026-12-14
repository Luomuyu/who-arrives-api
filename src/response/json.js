// 统一 JSON 响应与错误格式（需求 5 / 11.5：所有异常返回规范 JSON）。
// 所有接口均 Cache-Control: no-store——响应依赖请求者身份，绝不允许被缓存
// （需求 8：不允许缓存不同设备的时区配置响应）。

const BASE_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'access-control-allow-origin': '*',
};

export function jsonOk(data, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...BASE_HEADERS, ...headers },
  });
}

export function jsonError(code, message, { status = 400, headers = {} } = {}) {
  return jsonOk({ success: false, error: { code, message } }, { status, headers });
}

export function methodNotAllowed(allow = 'GET') {
  return jsonError('METHOD_NOT_ALLOWED', `该接口仅支持 ${allow} 请求。`, {
    status: 405,
    headers: { allow },
  });
}
