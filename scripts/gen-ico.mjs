import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

/**
 * 把任意图片转成多尺寸 Windows 图标（.ico，PNG 帧：256/128/64/48/32/16）。
 * 用法：node scripts/gen-ico.mjs <输入图片> <输出.ico>
 */

const sizes = [256, 128, 64, 48, 32, 16];

export async function buildIco(input, { square = true } = {}) {
  const frames = [];
  for (const size of sizes) {
    let pipeline = sharp(input, { animated: false }).resize(size, size, {
      fit: square ? 'cover' : 'contain',
      position: 'centre',
      background: { r: 15, g: 14, b: 12, alpha: 1 },
    });
    const png = await pipeline.png({ compressionLevel: 9 }).toBuffer();
    frames.push({ size, png });
  }
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  const entries = [];
  let offset = 6 + frames.length * 16;
  for (const f of frames) {
    const e = Buffer.alloc(16);
    e.writeUInt8(f.size >= 256 ? 0 : f.size, 0);
    e.writeUInt8(f.size >= 256 ? 0 : f.size, 1);
    e.writeUInt8(0, 2);
    e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(f.png.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += f.png.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...frames.map((f) => f.png)]);
}

const isMain = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('scripts/gen-ico.mjs');
if (isMain) {
  const [, , input, output] = process.argv;
  if (!input || !output) {
    console.error('用法：node scripts/gen-ico.mjs <输入图片> <输出.ico>');
    process.exit(1);
  }
  const ico = await buildIco(readFileSync(input));
  writeFileSync(output, ico);
  console.log(`已生成 ${output}（${ico.length} 字节）`);
}
