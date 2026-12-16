import { useRef, useState } from 'react';
import { DownloadSimple, X } from '@phosphor-icons/react';
import { getDesktopDownloadUrl } from '@/api/distribution';
import type { Game } from '@/api/types';
import { formatBytes } from '@/lib/format';
import { acceleratedDownload, formatEta, formatSpeed, type DownloadProgress } from '@/lib/download';

type Phase = 'idle' | 'preparing' | 'downloading' | 'handoff';

function fileNameFromUrl(raw: string): string {
  try {
    const name = decodeURIComponent(new URL(raw).pathname.split('/').filter(Boolean).pop() ?? '');
    return name || 'download.exe';
  } catch {
    return 'download.exe';
  }
}

export function GameDownload({ game, onDownload }: { game: Game; onDownload: () => void }) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const build = game.download;
  if (!build || (!build.storagePath && !build.file)) {
    return <p className="mt-3 text-[13px] text-muted">开发者暂未提供下载。</p>;
  }
  const extension = /\.(exe|msi|zip|7z|tar\.gz|dmg)(?:$|[?#])/i.exec(build.fileName || build.file)?.[1]?.toLowerCase();
  const isInstaller = extension === 'exe' || extension === 'msi';
  const hasDesktopShortcut = build.desktopShortcut || (game.slug === 'rooftop-dash' && game.version === '0.9.0');
  const wrapped = Boolean(build.installer?.wrapped);
  // 库里的 download 是 jsonb，字段可能缺（历史数据/手工改库），这里一律当不可信数据处理
  const archive = isInstaller
    && typeof build.archiveFallback?.file === 'string'
    && build.archiveFallback.file.startsWith('https://')
    ? build.archiveFallback
    : undefined;
  const isArchive = extension === 'zip' || extension === '7z' || extension === 'tar.gz';
  const archiveFormat = archive && /\.(zip|7z|tar\.gz)(?:$|[?#])/i.exec(archive.file)?.[1]?.toUpperCase();
  const busy = phase === 'preparing' || phase === 'downloading';

  async function download() {
    if (!build || busy) return;
    setError('');
    setNotice('');
    setPhase('preparing');
    setProgress(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const url = await getDesktopDownloadUrl(build);
      if (controller.signal.aborted) return;
      onDownload();
      setPhase('downloading');
      const fileName = build.fileName || fileNameFromUrl(url);
      const result = await acceleratedDownload({
        url,
        fileName,
        signal: controller.signal,
        onProgress: (p) => setProgress(p),
      });
      setProgress(null);
      if (result === 'accelerated') {
        setPhase('idle');
        setNotice('下载完成，文件已交给浏览器保存。');
      } else {
        setPhase('handoff');
      }
    } catch (err) {
      setProgress(null);
      if (err instanceof DOMException && err.name === 'AbortError') {
        setPhase('idle');
        setNotice('已取消下载。');
        return;
      }
      setPhase('idle');
      setError('无法获取下载地址或下载中断，请检查网络后重试。');
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  function cancel() {
    abortRef.current?.abort();
  }

  const percent = progress ? Math.min(100, Math.max(0, Math.round(progress.percent))) : 0;

  return (
    <div className="mt-4">
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" type="button" onClick={() => void download()} disabled={busy}>
          <DownloadSimple size={16} weight="bold" />
          {phase === 'preparing'
            ? '正在准备下载…'
            : phase === 'downloading'
              ? `下载中 ${percent}%`
              : isInstaller
                ? '下载 Windows 安装程序'
                : isArchive ? '下载压缩包' : '下载客户端'}
        </button>
        {busy && phase === 'downloading' && (
          <button className="btn btn-ghost btn-sm" type="button" onClick={cancel}>
            <X size={13} weight="bold" />
            取消
          </button>
        )}
        {phase === 'handoff' && (
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => void download()}>
            重新下载
          </button>
        )}
        {archive && !busy && (
          <a className="btn btn-ghost" href={archive.file} onClick={onDownload}>
            下载{archiveFormat ? ` ${archiveFormat} ` : ''}压缩包
          </a>
        )}
      </div>

      {phase === 'downloading' && progress && (
        <div className="mt-3 max-w-[420px]" role="status" aria-live="polite">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-brand transition-[width] duration-200" style={{ width: `${percent}%` }} />
          </div>
          <p className="mono mt-1.5 text-[11.5px] text-bone-dim">
            {formatBytes(progress.loaded)} / {formatBytes(progress.total)} · {formatSpeed(progress.speed)}
            {progress.eta > 0 ? ` · 剩余${formatEta(progress.eta)}` : ''}
            <span className="text-muted-dim"> · 多线程加速中</span>
          </p>
        </div>
      )}

      <p className="mt-2 text-[12px] text-muted">
        {build.platform}
        {build.bytes > 0 && ` · ${formatBytes(build.bytes)}`}
        {isInstaller && wrapped && ' · 运行安装程序后可选择安装位置，安装完成后在桌面创建快捷方式（图标为游戏封面）'}
        {isInstaller && !wrapped && (hasDesktopShortcut ? ' · 打开安装程序，选择安装位置，安装后从桌面启动' : ' · 下载后运行安装程序')}
        {isArchive && ' · 解压整个文件夹后运行游戏'}
      </p>
      {archive && (
        <p className="mt-1 text-[12px] text-muted">
          若浏览器拦截，可下载备用压缩包（{formatBytes(archive.bytes)}），解压后运行游戏。
        </p>
      )}
      {phase === 'handoff' && (
        <p className="mt-2 text-[12px] text-muted" role="status">
          该下载源不支持多线程加速，已交给浏览器直接下载；若没有开始，请点「重新下载」。
        </p>
      )}
      {notice && <p className="mt-2 text-[12px] text-teal" role="status">{notice}</p>}
      {error && <p className="mt-2 text-[13px] text-danger" role="alert">{error}</p>}
    </div>
  );
}
