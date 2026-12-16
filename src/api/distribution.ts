import { HAS_BACKEND, supabase } from './supabase';
import { storageErrorMessage } from './backend';
import type { DownloadBuild } from './types';

const BUILD_BUCKET = 'game-builds';
/** 签名下载链接有效期：6 小时，避免大文件在慢速网络下下载到一半链接过期 */
const SIGN_TTL_SECONDS = 6 * 60 * 60;

export async function uploadDesktopBuild(ownerId: string, file: Blob, fileName?: string): Promise<string> {
  if (!supabase || !HAS_BACKEND) throw new Error('当前环境无法托管安装包');
  const rawName = fileName || (file instanceof File ? file.name : 'setup.exe');
  const name = rawName.replace(/[^\w.-]+/g, '_');
  const path = `${ownerId}/${crypto.randomUUID()}-${name}`;
  const { error } = await supabase.storage.from(BUILD_BUCKET).upload(path, file, {
    contentType: 'application/octet-stream',
    cacheControl: '3600',
    upsert: false,
  });
  if (error) throw new Error(storageErrorMessage(error, { size: file.size }));
  return path;
}

export async function getDesktopDownloadUrl(build: DownloadBuild): Promise<string> {
  if (build.storagePath && supabase) {
    const { data, error } = await supabase.storage.from(BUILD_BUCKET).createSignedUrl(
      build.storagePath, SIGN_TTL_SECONDS, { download: build.fileName || true },
    );
    if (error) throw error;
    return data.signedUrl;
  }

  const url = new URL(build.file);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('下载地址无效');
  return url.href;
}
