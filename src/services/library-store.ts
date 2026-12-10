/**
 * App 内的库单例与变更通知。页面订阅 version，库有写入时 bump 一次触发刷新。
 */
import { useEffect, useState, useSyncExternalStore } from 'react';

import { Library, type Account } from '@/core/library';
import { scanAccount, type ScanProgress, type ScanResult } from '@/core/scanner';
import { buildUrl, createAuthHeader, DavClient } from '@/core/webdav';
import { openExpoDriver } from '@/db/expo-driver';

import { loadSecret } from './credentials';

let libraryPromise: Promise<Library> | null = null;
let version = 0;
const listeners = new Set<() => void>();

/**
 * 取库实例（首次调用时打开数据库并建表）。
 */
export function getLibrary(): Promise<Library> {
  libraryPromise ??= openExpoDriver().then((driver) => Library.open(driver));

  return libraryPromise;
}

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
 * 跑一次异步库查询，库变更时自动重跑。
 */
export function useLibraryQuery<T>(query: (library: Library) => Promise<T>, deps: unknown[]): { data: T | undefined; error: Error | null; loading: boolean } {
  const libraryVersion = useLibraryVersion();
  const token = `${libraryVersion}#${JSON.stringify(deps)}`;
  const [state, setState] = useState<{ token: string; data: T | undefined; error: Error | null } | null>(null);

  useEffect(() => {
    let cancelled = false;

    getLibrary()
      .then(query)
      .then(
        (data) => !cancelled && setState({ token, data, error: null }),
        (error: Error) => !cancelled && setState((previous) => ({ token, data: previous?.data, error })),
      );

    return () => {
      cancelled = true;
    };
    // deps 已经编码进 token
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // 刷新期间保留上一次的数据，避免页面闪空
  return { data: state?.data, error: state?.error ?? null, loading: state?.token !== token };
}

//region 访问远端

const clients = new Map<number, { client: DavClient; account: Account; secret: string }>();

/**
 * 按视频源取 WebDAV 客户端（带缓存，密码变更后调用 forgetClient）。
 */
export async function getClient(account: Account): Promise<{ client: DavClient; secret: string }> {
  const cached = clients.get(account.id);

  // 配置没变就复用
  if (cached && cached.account.baseUrl === account.baseUrl && cached.account.username === account.username) {
    return cached;
  }

  const secret = await loadSecret(account.id);
  const client = new DavClient(account.baseUrl, { username: account.username, password: secret });

  clients.set(account.id, { client, account, secret });

  return { client, secret };
}

/**
 * 丢弃缓存的客户端。
 */
export function forgetClient(accountId: number): void {
  clients.delete(accountId);
  authHeaders.delete(accountId);
}

const authHeaders = new Map<number, Record<string, string>>();
const headerListeners = new Set<() => void>();

/**
 * 同步取图片请求头（列表渲染时不能 await）。未缓存时先返回空并在后台预热。
 */
export function useAuthHeaders(accountId: number | null): Record<string, string> | undefined {
  const headers = useSyncExternalStore(
    (listener) => {
      headerListeners.add(listener);

      return () => headerListeners.delete(listener);
    },
    () => (accountId == null ? undefined : authHeaders.get(accountId)),
  );

  useEffect(() => {
    // 没有视频源，或已经缓存
    if (accountId == null || authHeaders.has(accountId)) {
      return;
    }

    let cancelled = false;

    getLibrary()
      .then((library) => library.getAccount(accountId))
      .then(async (account) => {
        // 视频源已删除
        if (!account) {
          return;
        }

        const secret = await loadSecret(account.id);
        const value = createAuthHeader({ username: account.username, password: secret });

        // 已被别的组件写入过
        if (cancelled || authHeaders.has(accountId)) {
          return;
        }

        authHeaders.set(accountId, value);

        for (const listener of headerListeners) {
          listener();
        }
      });

    return () => {
      cancelled = true;
    };
  }, [accountId]);

  return headers;
}

//endregion

//region 扫描

type ScanState = { accountId: number; progress: ScanProgress; controller: AbortController } | null;

let scanState: ScanState = null;
const scanListeners = new Set<() => void>();

function emitScan(): void {
  for (const listener of scanListeners) {
    listener();
  }
}

/**
 * 订阅当前扫描状态。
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

/**
 * 扫描一个视频源。同一时间只跑一个扫描。
 */
export async function startScan(accountId: number): Promise<ScanResult> {
  // 已有扫描在跑
  if (scanState) {
    throw new Error('已有扫描正在进行');
  }

  const library = await getLibrary();
  const account = await library.getAccount(accountId);

  // 视频源不存在
  if (!account) {
    throw new Error('视频源不存在');
  }

  const controller = new AbortController();
  const { client } = await getClient(account);

  scanState = { accountId, controller, progress: { dirs: 0, files: 0, added: 0, updated: 0, skipped: 0, unmatched: [], currentDir: '' } };
  emitScan();

  try {
    const result = await scanAccount({
      accountId,
      roots: account.roots,
      client,
      library,
      signal: controller.signal,
      resolveUrl: (path) => (/^https?:\/\//i.test(path) ? path : buildUrl(account.baseUrl, path)),
      onProgress: (progress) => {
        scanState = { accountId, controller, progress };
        emitScan();

        // 每 20 个目录刷新一次列表，让海报墙边扫边长
        if (progress.dirs % 20 === 0) {
          notifyLibraryChanged();
        }
      },
    });

    await library.markScanned(accountId, result.errors.length > 0 ? result.errors.slice(0, 3).join('\n') : null);

    return result;
  } catch (error) {
    await library.markScanned(accountId, (error as Error).message);
    throw error;
  } finally {
    scanState = null;
    emitScan();
    notifyLibraryChanged();
  }
}

/**
 * 取消当前扫描。
 */
export function cancelScan(): void {
  scanState?.controller.abort();
}

//endregion
