/**
 * 浏览器开发时的实现：core 在本地测试服务器（dev-server.ts，Node）里跑，
 * 页面只发 HTTP。所以 WebDAV 请求由服务端发出——不需要对方允许跨域，
 * 密码也不进浏览器。
 *
 * 地址用相对路径 /api/*，由 Metro 开发服务器转发到 dev-server。
 */
import type { LibraryApi, MediaSource } from './library-api';

/**
 * 调一次服务端方法。
 */
async function rpc<T>(op: string, ...args: unknown[]): Promise<T> {
  const response = await fetch('/api/rpc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op, args }),
  });
  const payload = (await response.json().catch(() => null)) as { result?: T; error?: string } | null;

  // 服务端报错
  if (!response.ok) {
    throw new Error(payload?.error ?? `请求失败：HTTP ${response.status}`);
  }

  return payload?.result as T;
}

/**
 * 媒体与图片走服务端代理：鉴权头与 Range 都由服务端处理。
 */
function proxyUrl(accountId: number, remoteUrl: string): MediaSource {
  return { uri: `/api/media/${accountId}?u=${encodeURIComponent(remoteUrl)}` };
}

export { useLibraryVersion, useLibraryQuery, useScanState, useImageSource, notifyLibraryChanged, publishScanState } from './hooks';

export const api: LibraryApi = {
  listAccounts: () => rpc('listAccounts'),
  getAccount: (id) => rpc('getAccount', id),
  saveAccount: (input) => rpc('saveAccount', input),
  deleteAccount: (id) => rpc('deleteAccount', id),
  testConnection: (input) => rpc('testConnection', input),

  listItems: (filter, limit = 60, offset = 0) => rpc('listItems', filter, limit, offset),
  countItems: (filter) => rpc('countItems', filter),
  listFacets: (kind, limit = 30, offset = 0) => rpc('listFacets', kind, limit, offset),
  countFacets: (kind) => rpc('countFacets', kind),
  getFacetName: (kind, id) => rpc('getFacetName', kind, id),
  getItem: (id) => rpc('getItem', id),
  getMedia: (id) => rpc('getMedia', id),

  toggleFavorite: (itemId) => rpc('toggleFavorite', itemId),
  setArchived: (itemId, archived) => rpc('setArchived', itemId, archived),
  getLastScan: () => rpc('getLastScan'),
  saveProgress: (itemId, mediaId, positionSec, durationSec) => rpc('saveProgress', itemId, mediaId, positionSec, durationSec),

  // 浏览器不取帧，永远不会有截图文件；这几个方法只是让接口形状和 App 内一致
  addBookmark: (itemId, mediaId, positionSec) => rpc('addBookmark', itemId, mediaId, positionSec),
  removeBookmark: (bookmarkId) => rpc('removeBookmark', bookmarkId),
  setBookmarkThumb: (bookmarkId, fileName) => rpc('setBookmarkThumb', bookmarkId, fileName),

  getSetting: (key) => rpc('getSetting', key),
  setSetting: (key, value) => rpc('setSetting', key, value),

  /**
   * 扫描在服务端跑，这里起一次再轮询进度，接口形状与 App 内一致。
   */
  async scan(accountId, onProgress) {
    await rpc('scanStart', accountId);

    while (true) {
      const state = await rpc<{ done: boolean; progress: Awaited<Parameters<typeof onProgress>[0]> | null; result: unknown; error: string | null }>('scanPoll');

      // 进度有更新
      if (state.progress) {
        onProgress(state.progress);
      }

      // 结束
      if (state.done) {
        // 服务端抛错
        if (state.error) {
          throw new Error(state.error);
        }

        return state.result as Awaited<ReturnType<LibraryApi['scan']>>;
      }

      await new Promise((resolve) => setTimeout(resolve, 800));
    }
  },

  cancelScan() {
    rpc('scanCancel').catch(() => undefined);
  },

  async resolveMedia(mediaId) {
    const media = await rpc<{ accountId: number; url: string } | null>('resolveMedia', mediaId);

    return media ? proxyUrl(media.accountId, media.url) : null;
  },

  async resolveImage(accountId, remoteUrl) {
    return proxyUrl(accountId, remoteUrl);
  },
};