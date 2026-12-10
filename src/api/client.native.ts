/**
 * APK 内的实现：service 直接在本进程里创建，库调用零网络。
 *
 * 这个文件与 client.web.ts 只会有一个被打进包——Metro 按平台选文件，
 * 所以装到手机上的 APK 里没有 HTTP 客户端。
 */
import { openExpoDriver } from '@/backend/db.native';
import { createService } from '@/backend/service';
import { loadSecret, saveSecret } from '@/services/credentials';

import type { LibraryApi, MediaSource } from './library-api';

/** 同一个 service 复用，数据库只开一次 */
const servicePromise = openExpoDriver().then((driver) =>
  createService({ driver, credentials: { load: loadSecret, save: saveSecret } }),
);

const getService = () => servicePromise;

export { useLibraryVersion, useLibraryQuery, useScanState, useImageSource, notifyLibraryChanged, publishScanState } from './hooks';

export const api: LibraryApi = {
  async listAccounts() {
    return (await getService()).listAccounts();
  },

  async getAccount(id) {
    return (await getService()).getAccount(id);
  },

  async saveAccount(input) {
    return (await getService()).saveAccount(input);
  },

  async deleteAccount(id) {
    return (await getService()).deleteAccount(id);
  },

  async testConnection(input) {
    return (await getService()).testConnection(input);
  },

  async listItems(filter, limit = 60, offset = 0) {
    return (await getService()).listItems(filter, limit, offset);
  },

  async countItems(filter) {
    return (await getService()).countItems(filter);
  },

  async listFacets(kind, limit = 30, offset = 0) {
    return (await getService()).listFacets(kind, limit, offset);
  },

  async countFacets(kind) {
    return (await getService()).countFacets(kind);
  },

  async getFacetName(kind, id) {
    return (await getService()).getFacetName(kind, id);
  },

  async getItem(id) {
    return (await getService()).getItem(id);
  },

  async getMedia(id) {
    return (await getService()).getMedia(id);
  },

  async toggleFavorite(itemId) {
    return (await getService()).toggleFavorite(itemId);
  },

  async saveProgress(itemId, mediaId, positionSec, durationSec) {
    return (await getService()).saveProgress(itemId, mediaId, positionSec, durationSec);
  },

  async getSetting(key) {
    return (await getService()).getSetting(key);
  },

  async setSetting(key, value) {
    return (await getService()).setSetting(key, value);
  },

  /**
   * 扫描在本进程里跑，轮询间隔可以很短。
   */
  async scan(accountId, onProgress) {
    const service = await getService();

    await service.scanStart(accountId);

    while (true) {
      const state = await service.scanPoll();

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

      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  },

  cancelScan() {
    getService()
      .then((service) => service.scanCancel())
      .catch(() => undefined);
  },

  async resolveMedia(mediaId): Promise<MediaSource | null> {
    const service = await getService();
    const media = await service.resolveMedia(mediaId);

    // 片源或视频源已不存在
    if (!media) {
      return null;
    }

    return { uri: media.url, headers: await service.authHeader(media.accountId) };
  },

  async resolveImage(accountId, remoteUrl) {
    const service = await getService();

    return { uri: remoteUrl, headers: await service.authHeader(accountId) };
  },
};