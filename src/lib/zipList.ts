/**
 * 轻量 ZIP 目录读取（不解压）：只读中央目录，用来在发布时找出压缩包里的主程序 EXE，
 * 供自动生成的安装程序创建桌面快捷方式。
 *
 * 不支持 ZIP64（超过 4GB 的包），遇到时返回空数组，由作者手填主程序路径。
 */

export interface ZipEntryInfo {
  name: string;
  size: number;
  directory: boolean;
}

function findEndOfCentralDirectory(tail: Uint8Array): number {
  const dv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  for (let i = tail.length - 22; i >= 0; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) return i;
  }
  return -1;
}

export function parseCentralDirectory(dir: Uint8Array, count: number): ZipEntryInfo[] {
  const dv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  const decoder = new TextDecoder('utf-8');
  const entries: ZipEntryInfo[] = [];
  let offset = 0;
  for (let i = 0; i < count && offset + 46 <= dir.length; i++) {
    if (dv.getUint32(offset, true) !== 0x02014b50) break;
    const size = dv.getUint32(offset + 24, true);
    const nameLen = dv.getUint16(offset + 28, true);
    const extraLen = dv.getUint16(offset + 30, true);
    const commentLen = dv.getUint16(offset + 32, true);
    const nameBytes = dir.subarray(offset + 46, offset + 46 + nameLen);
    const name = decoder.decode(nameBytes);
    entries.push({ name, size, directory: name.endsWith('/') });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** 读取 Blob（ZIP 文件）的条目列表。失败或 ZIP64 时抛错。 */
export async function listZipEntries(file: Blob): Promise<ZipEntryInfo[]> {
  if (file.size < 22) return [];
  const tailLen = Math.min(file.size, 65557);
  const tail = new Uint8Array(await file.slice(file.size - tailLen).arrayBuffer());
  const eocd = findEndOfCentralDirectory(tail);
  if (eocd < 0) throw new Error('不是有效的 ZIP 文件');
  const dv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  const total = dv.getUint16(eocd + 10, true);
  const cdSize = dv.getUint32(eocd + 12, true);
  const cdOffset = dv.getUint32(eocd + 16, true);
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new Error('ZIP64 格式暂不支持自动识别');
  }
  const dir = new Uint8Array(await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  return parseCentralDirectory(dir, total);
}

const SKIP_EXE = /(unins|uninstall|unitycrashhandler|crashhandler|crashreport|vc_redist|vcredist|dxsetup|dxwebsetup|prereq|oalinst|dotnet|createdump|notapipe)/i;

/**
 * 从 ZIP 条目里挑最像「主程序」的 EXE：层级最浅优先，其次体积最大；
 * 跳过卸载程序 / 崩溃处理器 / 运行库安装器等。
 */
export function pickMainExe(entries: ZipEntryInfo[]): string | null {
  const exes = entries
    .filter((e) => !e.directory && /\.exe$/i.test(e.name))
    .map((e) => ({
      name: e.name.replace(/\\/g, '/').replace(/^\.\//, ''),
      size: e.size,
      depth: e.name.split('/').length,
      skipped: SKIP_EXE.test(e.name),
    }));
  if (exes.length === 0) return null;
  const usable = exes.filter((e) => !e.skipped);
  const pool = usable.length > 0 ? usable : exes;
  pool.sort((a, b) => a.depth - b.depth || b.size - a.size);
  return pool[0].name;
}

/** 全部 EXE 候选（给发布页下拉选择用），主程序排第一。 */
export function listExeCandidates(entries: ZipEntryInfo[]): string[] {
  const main = pickMainExe(entries);
  const rest = entries
    .filter((e) => !e.directory && /\.exe$/i.test(e.name))
    .map((e) => e.name.replace(/\\/g, '/').replace(/^\.\//, ''))
    .filter((name) => name !== main)
    .sort((a, b) => a.localeCompare(b));
  return main ? [main, ...rest] : rest;
}
