/**
 * 安装程序封装：把上传的 ZIP / EXE 包 + 封面，在浏览器里合成一个真正的
 * Windows 安装程序（JCGameSetup 桩 + 注入封面图标 + 追加游戏包与配置）。
 *
 * 产出的安装程序运行后：
 *   选择安装位置 → 解压文件 → 写图标文件 → 桌面/开始菜单快捷方式（图标=封面）
 *   → 登记卸载项 → 可勾选立即运行；安装程序本身的图标也被替换为封面。
 *
 * 对已经是安装程序的 EXE（文件名带 setup/install 或含 NSIS/Inno 特征），
 * 只把它的图标替换为封面，保留其原有安装流程。
 */
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit';
import { buildCoverAssets, bytesToBase64 } from './ico';
import { listExeCandidates, listZipEntries } from './zipList';

export type InstallerMode = 'wrap-zip' | 'wrap-exe' | 'patch-icon' | 'raw';

export interface BuildPlan {
  mode: InstallerMode;
  /** 可作为主程序启动的 EXE 列表（第一个为默认选择） */
  candidates: string[];
  /** 给发布页的说明文字 */
  note: string;
}

export interface WrapMeta {
  appName: string;
  appId: string;
  version: string;
  publisher: string;
  exeName: string;
  homepage: string;
}

const HEAD_BYTES = 1024 * 1024;

function buildExtension(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.tar.gz')) return 'tar.gz';
  const idx = lower.lastIndexOf('.');
  return idx >= 0 ? lower.slice(idx + 1) : '';
}

function asciiHead(bytes: Uint8Array): string {
  let out = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    out += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return out;
}

function looksLikeInstaller(fileName: string, head: string): boolean {
  if (/(^|[-_. (])(setup|installer|install)([-_. )]|$)/i.test(fileName) || /安装/.test(fileName)) return true;
  return head.includes('NullsoftInst') || head.includes('Inno Setup');
}

/** 上传后立刻分析构建包，决定后续封装方式。 */
export async function inspectBuildFile(file: File): Promise<BuildPlan> {
  const ext = buildExtension(file.name);
  if (ext === 'zip') {
    let candidates: string[] = [];
    try {
      candidates = listExeCandidates(await listZipEntries(file));
    } catch {
      candidates = [];
    }
    return {
      mode: 'wrap-zip',
      candidates,
      note: '将自动封装为 Windows 安装程序：安装时可选安装位置，完成后在桌面创建快捷方式，安装程序与快捷方式图标都使用你的封面。',
    };
  }
  if (ext === 'exe') {
    let head = '';
    try {
      head = asciiHead(new Uint8Array(await file.slice(0, Math.min(file.size, HEAD_BYTES)).arrayBuffer()));
    } catch {
      head = '';
    }
    if (looksLikeInstaller(file.name, head)) {
      return {
        mode: 'patch-icon',
        candidates: [],
        note: '检测到这是现成的安装程序：会保留它自身的安装步骤，并把安装程序图标替换为你的封面。若希望平台统一创建带封面图标的桌面快捷方式，建议改传游戏文件夹压缩的 ZIP 或未打包的主程序 EXE。',
      };
    }
    return {
      mode: 'wrap-exe',
      candidates: [file.name],
      note: '将自动封装为 Windows 安装程序：安装时可选安装位置，完成后在桌面创建快捷方式，安装程序与快捷方式图标都使用你的封面。单文件 EXE 只包含它自己，配套的 _Data 等文件夹需要放进 ZIP 一起上传。',
    };
  }
  if (ext === 'msi') {
    return { mode: 'raw', candidates: [], note: 'MSI 安装包会按原文件分发，无法自动替换图标与快捷方式。' };
  }
  return { mode: 'raw', candidates: [], note: '该格式无法自动封装安装流程，会按原文件分发。' };
}

/**
 * PE 结构自检。
 *
 * resedit 的 outputResource 默认不允许资源段收缩：新图标比原来的小时，
 * 资源段的 VirtualSize 变小了，但 SizeOfRawData 仍保留旧的大尺寸、后续段也不挪位置，
 * 这种头信息 Windows 的 .NET 加载器直接拒绝（报「This application could not be started」）。
 * 这里按正常链接器产出的 PE 不变量兜底检查，宁可报错也不上传打不开的安装程序。
 */
function assertPeLayout(bytes: Uint8Array): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 0x40 || bytes[0] !== 0x4d || bytes[1] !== 0x5a) throw new Error('安装程序模板不是有效的 Windows 可执行文件');
  const pe = view.getUint32(0x3c, true);
  if (pe + 24 > bytes.length || view.getUint32(pe, true) !== 0x00004550) throw new Error('安装程序模板不是有效的 PE 文件');
  const sections = view.getUint16(pe + 6, true);
  const opt = pe + 24;
  const optSize = view.getUint16(pe + 20, true);
  const fileAlign = view.getUint32(opt + 36, true);
  const sec = opt + optSize;
  if (sec + sections * 40 > bytes.length) throw new Error('安装程序打包结果异常：区段表不完整');
  const ranges: Array<[number, number]> = [];
  for (let i = 0; i < sections; i += 1) {
    const o = sec + i * 40;
    const vsize = view.getUint32(o + 8, true);
    const va = view.getUint32(o + 12, true);
    const rawSize = view.getUint32(o + 16, true);
    const rawPtr = view.getUint32(o + 20, true);
    if (rawSize === 0) continue;
    if (rawPtr + rawSize > bytes.length) throw new Error('安装程序打包结果异常：区段超出文件范围');
    // 正常链接器：SizeOfRawData 只会比 VirtualSize 多出不到一个 FileAlignment 的对齐零头
    if (vsize > 0 && rawSize > vsize && rawSize - vsize >= fileAlign) throw new Error('安装程序打包结果异常：资源区段大小不一致');
    ranges.push([va, va + vsize]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < ranges.length; i += 1) {
    if (ranges[i][0] < ranges[i - 1][1]) throw new Error('安装程序打包结果异常：区段地址重叠');
  }
}

/** 用 ico 替换 PE 文件里的图标资源组（安装程序本体图标）。 */
export function patchPeIcon(exeBytes: Uint8Array, icoBytes: Uint8Array): Uint8Array {
  const exe = NtExecutable.from(exeBytes);
  const res = NtExecutableResource.from(exe);
  const groups = Resource.IconGroupEntry.fromEntries(res.entries);
  const iconFile = Data.IconFile.from(icoBytes);
  const icons = iconFile.icons.map((item) => item.data);
  if (groups.length > 0) {
    for (const group of groups) {
      Resource.IconGroupEntry.replaceIconsForResource(res.entries, group.id, group.lang, icons);
    }
  } else {
    Resource.IconGroupEntry.replaceIconsForResource(res.entries, 32512, 0, icons);
  }
  // 第三个参数 allowShrink=true：图标变小时同步收缩 .rsrc 的 RawSize/VirtualSize 并后移后续区段，
  // 否则 .NET 安装程序桩会变成打不开的坏 PE（见 assertPeLayout 注释）。
  res.outputResource(exe, false, true);
  const out = new Uint8Array(exe.generate());
  assertPeLayout(out);
  return out;
}

let stubRequest: Promise<Uint8Array> | null = null;

/** 安装程序桩（public/installer/stub.bin，由 npm run build:stub 生成）。 */
export function loadInstallerStub(): Promise<Uint8Array> {
  if (!stubRequest) {
    stubRequest = fetch(`${import.meta.env.BASE_URL}installer/stub.bin`, { cache: 'force-cache' })
      .then(async (res) => {
        if (!res.ok) throw new Error('安装程序模板缺失（installer/stub.bin）');
        return new Uint8Array(await res.arrayBuffer());
      })
      .catch((error) => {
        stubRequest = null;
        throw error;
      });
  }
  return stubRequest;
}

export interface WrapOptions {
  stub: Uint8Array;
  payload: Blob;
  kind: 'zip' | 'exe';
  cover: Blob | string;
  meta: WrapMeta;
}

export interface WrapResult {
  blob: Blob;
  ico: Uint8Array;
  bytes: number;
}

/** 合成安装程序：桩（注入封面图标）+ 游戏包 + 配置 + 44 字节尾标。 */
export async function buildWrappedInstaller(options: WrapOptions): Promise<WrapResult> {
  const { ico, coverJpeg } = await buildCoverAssets(options.cover);
  const stub = patchPeIcon(options.stub, ico);
  const configObj = {
    v: 1,
    appName: options.meta.appName,
    appId: options.meta.appId,
    version: options.meta.version,
    publisher: options.meta.publisher,
    kind: options.kind,
    exeName: options.meta.exeName,
    homepage: options.meta.homepage,
    iconIco: bytesToBase64(ico),
    coverJpg: bytesToBase64(coverJpeg),
  };
  const config = new TextEncoder().encode(JSON.stringify(configObj));
  const footer = new ArrayBuffer(44);
  const dv = new DataView(footer);
  footerMagic().forEach((byte, index) => dv.setUint8(index, byte));
  dv.setBigInt64(8, BigInt(stub.length), true);
  dv.setBigInt64(16, BigInt(options.payload.size), true);
  dv.setBigInt64(24, BigInt(stub.length + options.payload.size), true);
  dv.setBigInt64(32, BigInt(config.length), true);

  const blob = new Blob([stub as BlobPart, options.payload, config as BlobPart, footer], {
    type: 'application/octet-stream',
  });
  return { blob, ico, bytes: blob.size };
}

function footerMagic(): Uint8Array {
  return new TextEncoder().encode('JCGINST1');
}

/** 已是安装程序的 EXE：只替换图标，返回新的可执行文件。 */
export async function patchInstallerIcon(file: File, cover: Blob | string): Promise<{ blob: Blob; bytes: number }> {
  const { ico } = await buildCoverAssets(cover);
  const raw = new Uint8Array(await file.arrayBuffer());
  const patched = patchPeIcon(raw, ico);
  const blob = new Blob([patched as BlobPart], { type: 'application/octet-stream' });
  return { blob, bytes: blob.size };
}
