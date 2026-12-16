/**
 * 下载加速：
 * 1. 先探测下载源是否支持 CORS + Range（Supabase 存储支持，GitHub Release 不支持）；
 * 2. 支持的话用 6 个并发连接分段拉取（每段 2MB，失败自动重试），内存拼好后一次性交给浏览器保存；
 * 3. 不支持（跨域受限 / 体积过大）则回退浏览器原生下载。
 *
 * 对国内访问海外对象存储这种「单连接被限速/丢包」的场景，多连接能明显提升吞吐。
 */

export interface DownloadProgress {
  loaded: number;
  total: number;
  percent: number;
  speed: number;
  /** 剩余秒数，未知为 -1 */
  eta: number;
}

export interface AcceleratedDownloadOptions {
  url: string;
  fileName: string;
  onProgress?: (progress: DownloadProgress) => void;
  signal?: AbortSignal;
}

const CONNECTIONS = 6;
const CHUNK_SIZE = 2 * 1024 * 1024;
/** 超过这个体积不再内存拼装，直接交给浏览器（避免移动端内存吃紧） */
const MAX_ACCEL_BYTES = 300 * 1024 * 1024;
const MAX_ATTEMPTS = 3;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as { name?: string }).name === 'AbortError');
}

function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function nativeDownload(url: string, fileName: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

interface ProbeResult {
  total: number;
  ranges: boolean;
}

async function probeSource(url: string, signal?: AbortSignal): Promise<ProbeResult | null> {
  const init: RequestInit = { cache: 'no-store', mode: 'cors', credentials: 'omit', signal };
  try {
    // 1) 先拿总大小：HEAD 不带响应体；部分源不支持 HEAD 时退回 GET 并立刻取消。
    //    Content-Length 是 CORS 安全响应头，跨域可直接读取。
    let res = await fetch(url, { ...init, method: 'HEAD' });
    if (!res.ok || !res.headers.get('content-length')) {
      res = await fetch(url, { ...init, method: 'GET' });
      if (!res.ok) {
        try {
          await res.body?.cancel();
        } catch {
          /* 忽略 */
        }
        return null;
      }
    }
    const total = Number(res.headers.get('content-length') || '0');
    try {
      await res.body?.cancel();
    } catch {
      /* HEAD 没有 body，或已读完 */
    }
    if (!(total > 0)) return null;

    // 2) 再用 2 字节的 Range 请求确认是否支持分段（只依赖状态码 206，
    //    不依赖未暴露的 Content-Range 响应头）。
    const range = await fetch(url, { ...init, method: 'GET', headers: { Range: 'bytes=0-1' } });
    const partial = range.status === 206;
    try {
      await range.body?.cancel();
    } catch {
      /* 忽略 */
    }
    return { total, ranges: partial };
  } catch (error) {
    if (isAbortError(error)) throw error;
    return null;
  }
}

/**
 * 开始下载。返回 'accelerated' 表示已用多线程拉完并触发保存；
 * 返回 'browser' 表示已交给浏览器原生下载。
 */
export async function acceleratedDownload(options: AcceleratedDownloadOptions): Promise<'accelerated' | 'browser'> {
  const { url, fileName, onProgress, signal } = options;
  if (signal?.aborted) throw new DOMException('已取消下载', 'AbortError');

  const probe = await probeSource(url, signal);
  const canAccelerate = Boolean(
    probe
      && probe.ranges
      && probe.total > 0
      && probe.total <= MAX_ACCEL_BYTES
      && typeof ReadableStream !== 'undefined'
      && typeof fetch === 'function',
  );
  if (!probe || !canAccelerate) {
    nativeDownload(url, fileName);
    return 'browser';
  }

  const total = probe.total;
  const buffer = new Uint8Array(total);
  const chunks: { start: number; end: number }[] = [];
  for (let start = 0; start < total; start += CHUNK_SIZE) {
    chunks.push({ start, end: Math.min(total - 1, start + CHUNK_SIZE - 1) });
  }

  let loaded = 0;
  let cursor = 0;
  let lastTick = performance.now();
  let lastLoaded = 0;
  let speed = 0;
  let finished = false;

  const emit = (force = false) => {
    const now = performance.now();
    const elapsed = now - lastTick;
    if (force || elapsed >= 250) {
      if (elapsed > 0) {
        const instant = ((loaded - lastLoaded) / elapsed) * 1000;
        speed = speed > 0 ? speed * 0.6 + instant * 0.4 : instant;
      }
      lastTick = now;
      lastLoaded = loaded;
      const clamped = Math.min(loaded, total);
      onProgress?.({
        loaded: clamped,
        total,
        percent: total > 0 ? Math.min(100, (clamped / total) * 100) : 0,
        speed: loaded >= total ? 0 : speed,
        eta: speed > 1 && loaded < total ? (total - loaded) / speed : -1,
      });
    }
  };

  const timer = window.setInterval(() => emit(), 250);
  emit(true);

  const worker = async (): Promise<void> => {
    while (!finished) {
      const index = cursor++;
      if (index >= chunks.length) return;
      const { start, end } = chunks[index];
      const expected = end - start + 1;
      let attempt = 0;
      for (;;) {
        try {
          const res = await fetch(url, {
            method: 'GET',
            headers: { Range: `bytes=${start}-${end}` },
            signal,
            cache: 'no-store',
            mode: 'cors',
            credentials: 'omit',
          });
          if (res.status !== 206) throw new Error('下载源未返回分段内容');
          if (!res.body) {
            const whole = new Uint8Array(await res.arrayBuffer());
            if (whole.length !== expected) throw new Error('分段大小不一致');
            buffer.set(whole, start);
            loaded += expected;
            break;
          }
          const reader = res.body.getReader();
          let position = start;
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            if (position + value.length > end + 1) {
              try {
                await reader.cancel();
              } catch {
                /* 忽略 */
              }
              throw new Error('分段超出预期范围');
            }
            buffer.set(value, position);
            position += value.length;
            loaded += value.length;
            emit();
          }
          if (position !== end + 1) throw new Error('分段读取不完整');
          break;
        } catch (error) {
          if (isAbortError(error) || signal?.aborted) throw error;
          attempt += 1;
          if (attempt >= MAX_ATTEMPTS) throw error;
          await sleep(400 * attempt);
          if (signal?.aborted) throw new DOMException('已取消下载', 'AbortError');
        }
      }
    }
  };

  try {
    const workerCount = Math.min(CONNECTIONS, chunks.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
  } catch (error) {
    finished = true;
    window.clearInterval(timer);
    if (isAbortError(error) || signal?.aborted) throw new DOMException('已取消下载', 'AbortError');
    // 分段下载失败（网络抖动/源站限制）：退回浏览器原生下载，不让用户卡死
    nativeDownload(url, fileName);
    return 'browser';
  }
  finished = true;
  window.clearInterval(timer);
  loaded = total;
  onProgress?.({ loaded: total, total, percent: 100, speed: 0, eta: 0 });

  saveBlob(new Blob([buffer], { type: 'application/octet-stream' }), fileName);
  return 'accelerated';
}

export function formatSpeed(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '计算中…';
  if (bytesPerSecond >= 1024 * 1024) return `${(bytesPerSecond / 1024 / 1024).toFixed(1)} MB/s`;
  return `${Math.max(1, Math.round(bytesPerSecond / 1024))} KB/s`;
}

export function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  if (seconds < 60) return `约 ${Math.ceil(seconds)} 秒`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return `约 ${minutes} 分 ${rest} 秒`;
}
