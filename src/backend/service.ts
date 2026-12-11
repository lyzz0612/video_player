/**
 * 业务入口：把库、扫描、凭据、远端访问组装成一个与平台无关的服务。
 *
 * 同一个 service 被两处实例化：
 *   - APK 内：src/api/client.native.ts，驱动是 expo-sqlite，凭据进系统安全存储
 *   - 开发服务器：dev-server.ts（Node），驱动是 node:sqlite，凭据落本地文件
 */
import { parseCode } from './code';
import type { SqlDriver } from './db';
import type { NfoData } from './nfo';
import { Library, type Account, type Facet, type FacetKind, type ItemCard, type ItemDetail, type ItemFilter, type LastScan, type MediaFile } from './library';
import { scanAccount, type ScanProgress, type ScanResult } from './scanner';
import { buildUrl, createAuthHeader, DavClient } from './webdav';

/** 凭据存储：APK 用 SecureStore，dev-server 用本地文件 */
export type CredentialStore = {
  load(accountId: number): Promise<string>;
  save(accountId: number, secret: string): Promise<void>;
};

export type ServiceDeps = {
  driver: SqlDriver;
  credentials: CredentialStore;
  /** WebDAV 请求用，默认全局 fetch */
  fetcher?: typeof fetch;
};

export type AccountInput = Pick<Account, 'kind' | 'name' | 'baseUrl' | 'username' | 'roots'> & {
  id?: number;
  /** 只有新增或改密码时才传 */
  password?: string;
};

export type ScanSnapshot = { accountId: number; progress: ScanProgress };

type ScanRun = {
  accountId: number;
  controller: AbortController;
  progress: ScanProgress;
  done: boolean;
  result: ScanResult | null;
  error: string | null;
};

const EMPTY_PROGRESS: ScanProgress = { dirs: 0, files: 0, added: 0, updated: 0, skipped: 0, unmatched: [], currentDir: '' };

export function createService({ driver, credentials, fetcher }: ServiceDeps) {
  const library = Library.open(driver);
  const clients = new Map<number, { client: DavClient; baseUrl: string; username: string }>();

  let scan: ScanRun | null = null;

  /**
   * 取（或建）某个视频源的 WebDAV 客户端；配置没变就复用。
   */
  async function getClient(accountId: number): Promise<DavClient | null> {
    const db = await library;
    const account = await db.getAccount(accountId);

    // 视频源已删除
    if (!account) {
      return null;
    }

    const cached = clients.get(accountId);

    // 配置没变
    if (cached && cached.baseUrl === account.baseUrl && cached.username === account.username) {
      return cached.client;
    }

    const secret = await credentials.load(accountId);
    const client = new DavClient(account.baseUrl, { username: account.username, password: secret }, fetcher);

    clients.set(accountId, { client, baseUrl: account.baseUrl, username: account.username });

    return client;
  }

  /**
   * 记一次扫描结果，并清掉扫描状态。
   */
  async function finishScan(accountId: number, error: string | null): Promise<void> {
    const db = await library;

    await db.markScanned(accountId, error);
  }

  return {
    //region 视频源

    async listAccounts(): Promise<Account[]> {
      return (await library).listAccounts();
    },

    async getAccount(id: number): Promise<Account | null> {
      return (await library).getAccount(id);
    },

    async saveAccount(input: AccountInput): Promise<number> {
      const db = await library;
      const accountId = await db.saveAccount(input);

      // 传了密码才写；不传表示保持原密码
      if (input.password !== undefined) {
        await credentials.save(accountId, input.password);
      }

      clients.delete(accountId);

      return accountId;
    },

    /**
     * 测试连接：列一遍各扫描根，返回条目总数。浏览器版也走这里（服务端发请求）。
     */
    async testConnection(input: { baseUrl: string; username: string; password: string; roots: string[] }): Promise<number> {
      const client = new DavClient(input.baseUrl, { username: input.username, password: input.password }, fetcher);
      const counts = await Promise.all(input.roots.map((root) => client.testConnection(root)));

      return counts.reduce((sum, count) => sum + count, 0);
    },

    async deleteAccount(id: number): Promise<void> {
      const db = await library;

      await db.deleteAccount(id);
      await credentials.save(id, '');
      clients.delete(id);
    },

    //endregion

    //region 查询

    async listItems(filter: ItemFilter, limit: number, offset: number): Promise<ItemCard[]> {
      return (await library).listItems(filter, limit, offset);
    },

    async countItems(filter: ItemFilter): Promise<number> {
      return (await library).countItems(filter);
    },

    async listFacets(kind: FacetKind, limit: number, offset: number): Promise<Facet[]> {
      return (await library).listFacets(kind, limit, offset);
    },

    async countFacets(kind: FacetKind): Promise<number> {
      return (await library).countFacets(kind);
    },

    async getFacetName(kind: FacetKind, id: number | string): Promise<string | null> {
      return (await library).getFacetName(kind, id);
    },

    async getItem(id: number): Promise<ItemDetail | null> {
      return (await library).getItem(id);
    },

    async getMedia(id: number): Promise<MediaFile | null> {
      return (await library).getMedia(id);
    },

    //endregion

    //region 用户状态、归档与设置

    async toggleFavorite(itemId: number): Promise<boolean> {
      return (await library).toggleFavorite(itemId);
    },

    async setArchived(itemId: number, archived: boolean): Promise<void> {
      await (await library).setArchived(itemId, archived);
    },

    async getLastScan(): Promise<LastScan | null> {
      return (await library).getLastScan();
    },

    async saveProgress(itemId: number, mediaId: number, positionSec: number, durationSec: number): Promise<void> {
      await (await library).saveProgress(itemId, mediaId, positionSec, durationSec);
    },

    async getSetting(key: string): Promise<string | null> {
      return (await library).getSetting(key);
    },

    async setSetting(key: string, value: string): Promise<void> {
      await (await library).setSetting(key, value);
    },

    //endregion

    //region 打点

    async addBookmark(itemId: number, mediaId: number, positionSec: number): Promise<{ id: number; positionSec: number; created: boolean }> {
      return (await library).addBookmark(itemId, mediaId, positionSec);
    },

    /**
     * 删行，返回它原来的截图文件名。文件由 APK 端删：这里同时跑在 Node 里，不碰文件。
     */
    async removeBookmark(id: number): Promise<string | null> {
      return (await library).removeBookmark(id);
    },

    async setBookmarkThumb(id: number, fileName: string | null): Promise<void> {
      await (await library).setBookmarkThumb(id, fileName);
    },

    async listBookmarkThumbs(): Promise<string[]> {
      return (await library).listBookmarkThumbs();
    },

    //endregion

    //region 扫描

    /**
     * 起一次扫描（不等待完成）。同一时间只有一个。
     */
    async scanStart(accountId: number): Promise<void> {
      // 已有扫描
      if (scan && !scan.done) {
        throw new Error('已有扫描正在进行');
      }

      const db = await library;
      const account = await db.getAccount(accountId);

      // 视频源不存在
      if (!account) {
        throw new Error('视频源不存在');
      }

      const client = await getClient(accountId);

      // 客户端建不出来
      if (!client) {
        throw new Error('视频源不存在');
      }

      const controller = new AbortController();
      const startedAt = Date.now();
      const run: ScanRun = { accountId, controller, progress: { ...EMPTY_PROGRESS }, done: false, result: null, error: null };

      scan = run;
      // 不 await：进度靠 scanPoll 读
      void (async () => {
        try {
          run.result = await scanAccount({
            accountId,
            roots: account.roots,
            client,
            library: await library,
            startedAt,
            signal: controller.signal,
            resolveUrl: (path) => (/^https?:\/\//i.test(path) ? path : buildUrl(account.baseUrl, path)),
            onProgress: (progress) => {
              run.progress = progress;
            },
          });
          await finishScan(accountId, run.result.errors.length > 0 ? run.result.errors.slice(0, 3).join('\n') : null);
        } catch (error) {
          run.error = (error as Error).message;
          await finishScan(accountId, run.error);
        } finally {
          // 不论成败都记下这次扫描：失败或取消之前已经入库的作品也算这一批。记不上也不能让扫描状态卡住
          await (await library).setLastScan({ accountId, startedAt }).catch(() => undefined);
          run.done = true;
        }
      })();
    },

    /**
     * 读扫描状态。progress 为 null 表示没有扫描（从未跑过或已清空）。
     */
    async scanPoll(): Promise<{ done: boolean; progress: ScanProgress | null; result: ScanResult | null; error: string | null }> {
      // 没有扫描记录
      if (!scan) {
        return { done: true, progress: null, result: null, error: null };
      }

      return { done: scan.done, progress: scan.progress, result: scan.result, error: scan.error };
    },

    async scanCancel(): Promise<void> {
      scan?.controller.abort();
    },

    //endregion

    //region 播放与图片

    /**
     * 播放地址（绝对地址），由调用方决定直接给播放器还是走代理。
     */
    async resolveMedia(mediaId: number): Promise<{ accountId: number; url: string } | null> {
      const db = await library;
      const media = await db.getMedia(mediaId);

      // 片源不存在
      if (!media) {
        return null;
      }

      const account = await db.getAccount(media.accountId);

      // 视频源已删除
      if (!account) {
        return null;
      }

      return { accountId: account.id, url: buildUrl(account.baseUrl, media.remotePath) };
    },

    /**
     * 某个视频源的鉴权头，媒体代理用。
     */
    async authHeader(accountId: number): Promise<Record<string, string>> {
      const db = await library;
      const account = await db.getAccount(accountId);

      // 视频源不存在
      if (!account) {
        return {};
      }

      return createAuthHeader({ username: account.username, password: await credentials.load(account.id) });
    },

    /**
     * 解析番号（调试 / 工具用）。
     */
    parseCode,

    //endregion
  };
}

export type Service = ReturnType<typeof createService>;

/** 描述扫描到的媒体（测试与工具用） */
export type ScannedMediaLike = { code: string; nfo: NfoData | null };