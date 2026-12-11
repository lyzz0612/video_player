/**
 * 库的对外接口（界面用到的全部方法）。两边实现同一个形状。
 */
import type { Account, Facet, FacetKind, ItemCard, ItemDetail, ItemFilter, LastScan, MediaFile } from '@/backend/library';
import type { ScanProgress, ScanResult } from '@/backend/scanner';

export type { Account, Bookmark, Facet, FacetKind, ItemCard, ItemDetail, ItemFilter, LastScan, MediaFile } from '@/backend/library';
export type { ScanProgress, ScanResult } from '@/backend/scanner';

export type AccountInput = Pick<Account, 'kind' | 'name' | 'baseUrl' | 'username' | 'roots'> & {
  id?: number;
  /** 只有新增或改密码时才传 */
  password?: string;
};

/** 播放与图片用的地址。App 直连并带鉴权头；浏览器走服务端代理，没有 headers */
export type MediaSource = { uri: string; headers?: Record<string, string> };

export type LibraryApi = {
  listAccounts(): Promise<Account[]>;
  getAccount(id: number): Promise<Account | null>;
  saveAccount(input: AccountInput): Promise<number>;
  deleteAccount(id: number): Promise<void>;
  /** 测试连接：返回各扫描根下条目总数 */
  testConnection(input: { baseUrl: string; username: string; password: string; roots: string[] }): Promise<number>;

  listItems(filter: ItemFilter, limit?: number, offset?: number): Promise<ItemCard[]>;
  countItems(filter: ItemFilter): Promise<number>;
  listFacets(kind: FacetKind, limit?: number, offset?: number): Promise<Facet[]>;
  countFacets(kind: FacetKind): Promise<number>;
  getFacetName(kind: FacetKind, id: number | string): Promise<string | null>;
  getItem(id: number): Promise<ItemDetail | null>;
  getMedia(id: number): Promise<MediaFile | null>;

  toggleFavorite(itemId: number): Promise<boolean>;
  /** 归档或取消归档，按整部作品 */
  setArchived(itemId: number, archived: boolean): Promise<void>;
  saveProgress(itemId: number, mediaId: number, positionSec: number, durationSec: number): Promise<void>;
  /** 最近一次扫描；从没扫描过为 null */
  getLastScan(): Promise<LastScan | null>;

  /** 打点。同一片源几秒内已有打点时复用那条，此时 created 为 false、positionSec 是旧打点的时间 */
  addBookmark(itemId: number, mediaId: number, positionSec: number): Promise<{ id: number; positionSec: number; created: boolean }>;
  /** 删除打点，连带它的截图文件 */
  removeBookmark(bookmarkId: number): Promise<void>;
  /** 回填打点的截图文件名；传 null 表示没有图。只有取帧的一端会调 */
  setBookmarkThumb(bookmarkId: number, fileName: string | null): Promise<void>;

  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;

  /** 扫描：同一时间一个，进度回调 */
  scan(accountId: number, onProgress: (progress: ScanProgress) => void): Promise<ScanResult>;
  cancelScan(): void;

  resolveMedia(mediaId: number): Promise<MediaSource | null>;
  resolveImage(accountId: number, remoteUrl: string): Promise<MediaSource | null>;
};