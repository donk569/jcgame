import type { SyntheticEvent } from 'react';

/** 站内占位图（随 base 路径变化，GitHub Pages 子路径下也能取到） */
const PLACEHOLDER = `${(import.meta.env.BASE_URL || '/').replace(/\/?$/, '/')}art/placeholder.svg`;

/**
 * 给 <img onError={imgFallback}> 用：远程图片 404 / 加载失败时换成本地占位图，
 * 只换一次，避免占位图本身失败时死循环。用户数据里的图片地址不可信，别露破图图标。
 */
export function imgFallback(event: SyntheticEvent<HTMLImageElement>) {
  const img = event.currentTarget;
  if (img.dataset.fallbackApplied) return;
  img.dataset.fallbackApplied = '1';
  img.src = PLACEHOLDER;
}
