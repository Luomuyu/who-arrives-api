// 真实客户端公网 IP 提取。
// 只信任 EdgeOne 在边缘注入的 request.eo.clientIp，绝不信任客户端可自行伪造的
// 请求头（X-Forwarded-For / CF-Connecting-IP 等），需求 7.1 / 9.9。

export function getClientIp(request) {
  const eo = request.eo || {};
  const ip = eo.clientIp;
  if (typeof ip !== 'string') return null;
  const trimmed = ip.trim();
  return trimmed === '' ? null : trimmed;
}

export function getIpVersion(ip) {
  if (!ip) return null;
  return ip.includes(':') ? 6 : 4;
}
