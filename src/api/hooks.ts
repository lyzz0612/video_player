/**
 * 与平台无关的界面侧状态：库版本通知、查询 hook、扫描进度订阅、图片地址解析。
 * 数据来自 ./client（平台选中的实现）。
 */
import { useEffect, useState, useSyncExternalStore } from 'react';

import type { MediaSource } from './library-api';

let version = 0;
const listeners = new Set<() => void>();

/**
 * 通知所有页面库已变更。
 */
export function notifyLibraryChanged(): void {
  version += 1;

  for (const listener of listeners) {
    listener();
  }
}

/**
 * 订阅库版本号。
 */
export function useLibraryVersion(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    () => version,
  );
}

/**
 * 跑一次异步查询，库变更时自动重跑；刷新期间保留旧数据避免页面闪空。
 */
export function useLibraryQuery<T>(query: () => Promise<T>, deps: unknown[]): { data: T | undefined; error: Error | null; loading: boolean } {
  const libraryVersion = useLibraryVersion();
  const token = `${libraryVersion}#${JSON.stringify(deps)}`;
  const [state, setState] = useState<{ token: string; data: T | undefined; error: Error | null } | null>(null);

  useEffect(() => {
    let cancelled = false;

    query().then(
      (data) => !cancelled && setState({ token, data, error: null }),
      (error: Error) => !cancelled && setState((previous) => ({ token, data: previous?.data, error })),
    );

    return () => {
      cancelled = true;
    };
    // deps 已经编码进 token
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  return { data: state?.data, error: state?.error ?? null, loading: state?.token !== token };
}

//region 扫描进度

type ScanState = { accountId: number; progress: import('@/backend/scanner').ScanProgress } | null;

let scanState: ScanState = null;
const scanListeners = new Set<() => void>();

/**
 * 由页面在扫描时调用，把进度广播给所有订阅者。
 */
export function publishScanState(next: ScanState): void {
  scanState = next;

  for (const listener of scanListeners) {
    listener();
  }
}

/**
 * 订阅当前扫描进度。
 */
export function useScanState(): ScanState {
  return useSyncExternalStore(
    (listener) => {
      scanListeners.add(listener);

      return () => scanListeners.delete(listener);
    },
    () => scanState,
  );
}

//endregion

//region 图片

const imageCache = new Map<string, MediaSource>();

/**
 * 把远端海报地址换成可渲染的来源（App 直连带鉴权头，浏览器走代理）。
 */
export function useImageSource(remoteUrl: string | null, accountId: number | null): MediaSource | null {
  const cacheKey = remoteUrl && accountId != null ? `${accountId}|${remoteUrl}` : '';
  const [resolved, setResolved] = useState<{ key: string; source: MediaSource } | null>(null);
  const cached = imageCache.get(cacheKey);

  useEffect(() => {
    // 没有地址 / 已缓存 / 正在等
    if (!remoteUrl || accountId == null || imageCache.has(cacheKey)) {
      return;
    }

    let cancelled = false;

    import('./client').then(({ api }) =>
      api.resolveImage(accountId, remoteUrl).then((source) => {
        // 视频源已删除
        if (!source) {
          return;
        }

        imageCache.set(cacheKey, source);

        if (!cancelled) {
          setResolved({ key: cacheKey, source });
        }
      }),
    );

    return () => {
      cancelled = true;
    };
  }, [cacheKey, remoteUrl, accountId]);

  return cached ?? (resolved?.key === cacheKey ? resolved.source : null);
}

//endregion