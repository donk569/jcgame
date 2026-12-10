/** 纯格式化函数，与数据源无关。 */
export function formatBytes(bytes: number) {
  // 库里的字节数来自 jsonb，可能是 undefined / null / 字符串，一律先归一
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} MB`;
  return `${Math.round(n / 1024)} KB`;
}

export function formatCount(n: number) {
  const value = Number(n);
  if (!Number.isFinite(value)) return '0';
  if (value >= 10000) return `${(value / 10000).toFixed(1)} 万`;
  return value.toLocaleString('zh-CN');
}
