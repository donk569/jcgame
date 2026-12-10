/**
 * 登录/注册/回调都要把用户送回「来的时候那一页」，这个参数来自 URL（?from=...），
 * 属于不可信输入。只接受站内相对路径，其余一律回落到兜底地址。
 *
 * 挡掉的情况：
 *   //evil.com        —— 协议相对地址，浏览器会当成外站
 *   https://evil.com  —— 绝对地址
 *   /\evil.com        —— 反斜杠在某些浏览器里等价于斜杠
 *   含控制字符/换行   —— 头注入、日志伪造
 */
const FALLBACK = '/me';
const MAX_LENGTH = 300;

export function safeRedirect(raw: string | null | undefined, fallback: string = FALLBACK): string {
  if (!raw) return fallback;
  const value = raw.trim();
  if (!value || value.length > MAX_LENGTH) return fallback;
  if (!value.startsWith('/')) return fallback;
  // 协议相对地址：//host 或 /\host
  if (value.startsWith('//') || value.startsWith('/\\')) return fallback;
  if (value.includes('\\')) return fallback;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) return fallback;
  return value;
}
