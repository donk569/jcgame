/** 给客户端/快捷方式用的安装包文件名（纯 ASCII，避免下载时编码问题）。 */
export function installerFileName(baseName: string, version: string): string {
  const clean = (baseName || 'game').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'game';
  const ver = (version || '').replace(/[^0-9A-Za-z._-]+/g, '') || '1.0.0';
  return `${clean}-Setup-${ver}.exe`;
}
