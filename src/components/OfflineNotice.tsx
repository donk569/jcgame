import { useSyncExternalStore } from 'react';
import { getRemoteSnapshot, subscribeRemote, USE_REMOTE } from '@/api';

/**
 * 远端连不上、正在用静态快照兜底时，在底部给一条说明。
 * 不遮挡内容，只说明「看到的是离线快照，写操作暂不可用」，避免误导。
 */
export function OfflineNotice() {
  const snap = useSyncExternalStore(subscribeRemote, getRemoteSnapshot, getRemoteSnapshot);
  if (!USE_REMOTE || !snap.fallback) return null;
  return (
    <div
      role="status"
      className="fixed bottom-4 left-1/2 z-[110] w-[calc(100%-2rem)] max-w-[520px] -translate-x-1/2 rounded-[10px] border border-line bg-ink-800 px-4 py-2.5 text-center text-[12.5px] leading-relaxed text-bone-dim shadow-lg"
    >
      当前连接较慢，正在展示离线快照：登录、留言和下载暂时不可用。
    </div>
  );
}
