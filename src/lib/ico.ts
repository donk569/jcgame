/**
 * 浏览器端把封面图转成 Windows 图标（.ico）与向导用 JPG。
 *
 * ICO 用 PNG 帧（256/128/64/48/32/16），Windows Vista 及以上都认；
 * 方块取封面中心裁切，保证安装程序图标 / 桌面快捷方式图标和封面观感一致。
 */

const ICO_SIZES = [256, 128, 64, 48, 32, 16];

export interface CoverAssets {
  ico: Uint8Array;
  coverJpeg: Uint8Array;
}

interface LoadedSource {
  draw: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

async function loadImageSource(source: Blob | string): Promise<LoadedSource> {
  if (typeof source === 'string') {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('封面图片加载失败'));
      img.src = source;
    });
    return { draw: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
  }
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(source);
      return { draw: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      /* 个别格式 createImageBitmap 不认，退回 <img> */
    }
  }
  const objUrl = URL.createObjectURL(source);
  const img = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('封面图片读取失败'));
      img.src = objUrl;
    });
  } catch (error) {
    URL.revokeObjectURL(objUrl);
    throw error;
  }
  return {
    draw: img,
    width: img.naturalWidth,
    height: img.naturalHeight,
    close: () => URL.revokeObjectURL(objUrl),
  };
}

function canvasToBytes(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('封面图片处理失败'));
          return;
        }
        blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
      },
      type,
      quality,
    );
  });
}

export function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

/** 封面 → 多尺寸 ico + 向导侧栏用 JPG。 */
export async function buildCoverAssets(source: Blob | string): Promise<CoverAssets> {
  const src = await loadImageSource(source);
  try {
    if (!src.width || !src.height) throw new Error('封面图片尺寸无效');
    const side = Math.min(src.width, src.height);
    const sx = Math.round((src.width - side) / 2);
    const sy = Math.round((src.height - side) / 2);

    const frames: { size: number; png: Uint8Array }[] = [];
    for (const size of ICO_SIZES) {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('浏览器不支持画布');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src.draw, sx, sy, side, side, 0, 0, size, size);
      frames.push({ size, png: await canvasToBytes(canvas, 'image/png') });
    }

    // 向导左侧封面：高度 640，按原图比例
    const h = 640;
    const w = Math.max(1, Math.round((h * src.width) / src.height));
    const coverCanvas = document.createElement('canvas');
    coverCanvas.width = w;
    coverCanvas.height = h;
    const coverCtx = coverCanvas.getContext('2d');
    if (!coverCtx) throw new Error('浏览器不支持画布');
    coverCtx.imageSmoothingEnabled = true;
    coverCtx.imageSmoothingQuality = 'high';
    coverCtx.drawImage(src.draw, 0, 0, w, h);
    const coverJpeg = await canvasToBytes(coverCanvas, 'image/jpeg', 0.82);

    const dir = new Uint8Array(6 + frames.length * 16);
    const dv = new DataView(dir.buffer);
    dv.setUint16(0, 0, true);
    dv.setUint16(2, 1, true);
    dv.setUint16(4, frames.length, true);
    let offset = dir.length;
    frames.forEach((frame, index) => {
      const base = 6 + index * 16;
      dir[base] = frame.size >= 256 ? 0 : frame.size;
      dir[base + 1] = frame.size >= 256 ? 0 : frame.size;
      dir[base + 2] = 0;
      dir[base + 3] = 0;
      dv.setUint16(base + 4, 1, true);
      dv.setUint16(base + 6, 32, true);
      dv.setUint32(base + 8, frame.png.length, true);
      dv.setUint32(base + 12, offset, true);
      offset += frame.png.length;
    });

    const ico = concatBytes([dir, ...frames.map((frame) => frame.png)]);
    return { ico, coverJpeg };
  } finally {
    src.close();
  }
}
