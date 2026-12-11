/**
 * 本地媒体库：作品、媒体文件、演员、标签、厂商、用户状态的读写。
 * 元数据以本地库为准：导入只填空字段，不覆盖已有值（包括手工改过的）。
 */
import type { SqlDriver, SqlValue } from './db';
import { SCHEMA_SQL, SCHEMA_VERSION } from './schema';
import type { NfoData } from './nfo';

export type Account = {
  id: number;
  kind: 'webdav' | 'jellyfin';
  name: string;
  baseUrl: string;
  username: string;
  roots: string[];
  createdAt: number;
  lastScanAt: number | null;
  lastError: string | null;
  itemCount: number;
};

export type ItemCard = {
  id: number;
  code: string;
  title: string | null;
  posterUrl: string | null;
  accountId: number | null;
  releaseDate: string | null;
  favorite: boolean;
  positionSec: number;
  durationSec: number | null;
  /** 已归档：除了归档页，哪儿都不出现 */
  archived: boolean;
  /** 至少有一个可用的片源 */
  available: boolean;
};

export type MediaFile = {
  id: number;
  accountId: number;
  accountName: string;
  accountKind: 'webdav' | 'jellyfin';
  remotePath: string;
  size: number;
  part: number | null;
  mods: string[];
  status: 'ok' | 'missing';
};

/** 打点：片源上的一个时刻。thumb 是截图文件名，没取到图就是 null */
export type Bookmark = {
  id: number;
  mediaId: number;
  /** 所属片源还在不在。缺失时时间与截图仍有意义，但没法重试取帧 */
  mediaStatus: MediaFile['status'];
  positionSec: number;
  thumb: string | null;
  createdAt: number;
};

export type ItemDetail = ItemCard & {
  originalTitle: string | null;
  plot: string | null;
  durationMin: number | null;
  studio: string | null;
  rating: number | null;
  fanartUrl: string | null;
  actors: { id: number; name: string; thumb: string | null }[];
  tags: { id: number; name: string }[];
  media: MediaFile[];
  lastMediaId: number | null;
  /** 额外剧照，没有就是空数组 */
  images: string[];
  /** 打点，按时间升序；没有就是空数组 */
  bookmarks: Bookmark[];
};

/** 分面维度：演员、标签来自各自的表，厂商是 item.studio 这一列的去重 */
export type FacetKind = 'person' | 'tag' | 'studio';

export type Facet = {
  /** 演员、标签用行 id；厂商没有独立表，用名字 */
  id: number | string;
  name: string;
  count: number;
  posterUrl: string | null;
  accountId: number | null;
};

export type ItemFilter =
  | { kind: 'all' }
  | { kind: 'favorite' }
  | { kind: 'continue' }
  | { kind: 'person'; id: number }
  | { kind: 'tag'; id: number }
  | { kind: 'studio'; name: string }
  | { kind: 'search'; text: string }
  /** 最近一次扫描新入库的作品 */
  | { kind: 'lastScan' }
  /** 已归档的作品，按归档时间从新到旧 */
  | { kind: 'archived' }
  /** 随机抽样，不分页；seed 决定顺序，batch 为真时只在上次扫描那批里抽 */
  | { kind: 'sample'; seed: number; batch?: boolean };

/** 最近一次扫描。「最近新增」靠 startedAt 认批次：同一次扫描入库的作品 created_at 都等于它 */
export type LastScan = { accountId: number; startedAt: number };

export type ScannedMedia = {
  accountId: number;
  remotePath: string;
  size: number;
  etag: string | null;
  modifiedAt: number | null;
  code: string;
  part: number | null;
  mods: string[];
  nfo: NfoData | null;
  /** 已解析成完整地址的海报与背景图（扫描器负责相对路径解析） */
  posterUrl: string | null;
  fanartUrl: string | null;
  /** extrafanart/ 下的额外剧照，绝对地址 */
  extras: string[];
};

type ItemRow = {
  id: number;
  code: string;
  title: string | null;
  poster_url: string | null;
  account_id: number | null;
  release_date: string | null;
  favorite: number | null;
  position_sec: number | null;
  duration_sec: number | null;
  archived_at: number | null;
  available: number | null;
};

/** 至少有一个状态为 ok 的片源 */
const HAS_MEDIA = `EXISTS (SELECT 1 FROM item_media im JOIN media m ON m.id = im.media_id WHERE im.item_id = i.id AND m.status = 'ok')`;

/** 浏览查询用：有片源且未归档 */
const ACTIVE = `${HAS_MEDIA} AND i.archived_at IS NULL`;

/** 归档页用：已归档，不要求有片源（文件全丢的也要能恢复） */
const ARCHIVED = `i.archived_at IS NOT NULL`;

/** 收藏的排在前。没有状态行时 us.favorite 为 NULL，降序天然排在最后 */
const FAVORITES_FIRST = 'us.favorite DESC, ';

/** setting 里记最近一次扫描的键 */
const LAST_SCAN_KEY = 'last_scan';

/** 片源所属的视频源优先取可用的那个：ok 排在 missing 前面 */
const CARD_COLUMNS = `
  i.id, i.code, i.title, i.poster_url, i.release_date, i.archived_at,
  (SELECT m.account_id FROM item_media im JOIN media m ON m.id = im.media_id WHERE im.item_id = i.id ORDER BY m.status DESC, m.id LIMIT 1) AS account_id,
  ${HAS_MEDIA} AS available,
  us.favorite, us.position_sec, us.duration_sec`;

/** 同一片源上相差不超过这么多秒的打点视为重复 */
export const BOOKMARK_DEDUPE_SEC = 3;

export class Library {
  private constructor(private readonly db: SqlDriver) {}

  /**
   * 打开库并幂等建表，补齐旧库缺的列。
   */
  static async open(db: SqlDriver): Promise<Library> {
    await db.exec(SCHEMA_SQL);
    await Library.addMissingColumns(db);
    // 版本号只作记录。旧库里记的值可能落后于实际结构，所以写成真实值而不是沿用
    await db.run(
      `INSERT INTO setting (key, value) VALUES ('schema_version', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      [String(SCHEMA_VERSION)],
    );

    return new Library(db);
  }

  /**
   * 给已有的表补上后来加的列。CREATE TABLE IF NOT EXISTS 不会改已存在的表，
   * 所以按列名探测，缺了才 ALTER；新旧库走同一条路，不依赖版本号。
   */
  private static async addMissingColumns(db: SqlDriver): Promise<void> {
    const columns = await db.all<{ name: string }>(`PRAGMA table_info(item)`);
    const names = new Set(columns.map((column) => column.name));

    // 归档标记
    if (!names.has('archived_at')) {
      await db.run(`ALTER TABLE item ADD COLUMN archived_at INTEGER`);
    }
  }

  //region 视频源

  /**
   * 列出全部视频源及其作品数（已归档的不计）。
   */
  async listAccounts(): Promise<Account[]> {
    const rows = await this.db.all<Record<string, SqlValue>>(`
      SELECT a.*, (SELECT COUNT(DISTINCT im.item_id) FROM media m JOIN item_media im ON im.media_id = m.id JOIN item i ON i.id = im.item_id
                   WHERE m.account_id = a.id AND m.status = 'ok' AND i.archived_at IS NULL) AS item_count
      FROM account a ORDER BY a.id`);

    return rows.map(toAccount);
  }

  /**
   * 读取单个视频源。
   */
  async getAccount(id: number): Promise<Account | null> {
    const accounts = await this.listAccounts();

    return accounts.find((account) => account.id === id) ?? null;
  }

  /**
   * 新增或更新视频源，返回 id。凭据不入库，由调用方存进安全存储。
   */
  async saveAccount(input: Pick<Account, 'kind' | 'name' | 'baseUrl' | 'username' | 'roots'> & { id?: number }): Promise<number> {
    const roots = JSON.stringify(input.roots.length > 0 ? input.roots : ['/']);

    // 更新已有视频源
    if (input.id) {
      await this.db.run(`UPDATE account SET kind = ?, name = ?, base_url = ?, username = ?, roots_json = ? WHERE id = ?`, [
        input.kind,
        input.name,
        input.baseUrl,
        input.username,
        roots,
        input.id,
      ]);

      return input.id;
    }

    const result = await this.db.run(
      `INSERT INTO account (kind, name, base_url, username, roots_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      [input.kind, input.name, input.baseUrl, input.username, roots, Date.now()],
    );

    return result.lastId;
  }

  /**
   * 删除视频源及其媒体文件；只剩这个源的作品一并删除，但保留有其他源的作品。
   */
  async deleteAccount(id: number): Promise<void> {
    await this.db.transaction(async () => {
      await this.db.run(`DELETE FROM account WHERE id = ?`, [id]);
      await this.db.run(`DELETE FROM item WHERE NOT EXISTS (SELECT 1 FROM item_media im WHERE im.item_id = item.id)`);
    });
  }

  /**
   * 记录一次扫描的结果。
   */
  async markScanned(id: number, error: string | null): Promise<void> {
    await this.db.run(`UPDATE account SET last_scan_at = ?, last_error = ? WHERE id = ?`, [Date.now(), error, id]);
  }

  //endregion

  //region 扫描导入

  /**
   * 写入一个扫描到的媒体文件：建作品（按番号）、挂媒体、导入 NFO（只填空字段）。
   * 新作品的 created_at 用的是传入的 now。扫描器传的是扫描开始时间，所以同一次扫描入库的作品
   * created_at 完全相同——「最近新增」靠这个认批次，改时间来源前先看 setLastScan。
   */
  async importMedia(scanned: ScannedMedia, now = Date.now()): Promise<{ itemId: number; created: boolean }> {
    let itemId = 0;
    let created = false;

    await this.db.transaction(async () => {
      const existing = await this.db.get<{ id: number }>(`SELECT id FROM item WHERE code = ?`, [scanned.code]);

      // 新番号：建作品
      if (existing) {
        itemId = existing.id;
      } else {
        const result = await this.db.run(`INSERT INTO item (code, created_at, updated_at) VALUES (?, ?, ?)`, [scanned.code, now, now]);

        itemId = result.lastId;
        created = true;
      }

      await this.db.run(
        `INSERT INTO media (account_id, remote_path, size, etag, modified_at, part, mods_json, status, seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'ok', ?)
         ON CONFLICT (account_id, remote_path) DO UPDATE SET
           size = excluded.size, etag = excluded.etag, modified_at = excluded.modified_at,
           part = excluded.part, mods_json = excluded.mods_json, status = 'ok', seen_at = excluded.seen_at`,
        [scanned.accountId, scanned.remotePath, scanned.size, scanned.etag, scanned.modifiedAt, scanned.part, JSON.stringify(scanned.mods), now],
      );

      const media = await this.db.get<{ id: number }>(`SELECT id FROM media WHERE account_id = ? AND remote_path = ?`, [
        scanned.accountId,
        scanned.remotePath,
      ]);

      // 一个文件只属于一个作品：番号变了就改挂
      await this.db.run(`DELETE FROM item_media WHERE media_id = ? AND item_id <> ?`, [media!.id, itemId]);
      await this.db.run(`INSERT OR IGNORE INTO item_media (item_id, media_id) VALUES (?, ?)`, [itemId, media!.id]);

      await this.fillItem(itemId, scanned, now);
      await this.replaceImages(itemId, media!.id, scanned.extras);
    });

    return { itemId, created };
  }

  /**
   * 扫描结束后，把本次没见到的媒体标记为 missing（不删，收藏与进度保留）。
   */
  async markMissing(accountId: number, scanStartedAt: number): Promise<number> {
    const result = await this.db.run(`UPDATE media SET status = 'missing' WHERE account_id = ? AND seen_at < ? AND status = 'ok'`, [
      accountId,
      scanStartedAt,
    ]);

    return result.changes;
  }

  /**
   * 已知媒体的 etag 表，扫描器用来跳过没变的文件。
   */
  async listKnownMedia(accountId: number): Promise<Map<string, { etag: string | null; size: number; modifiedAt: number | null }>> {
    const rows = await this.db.all<{ remote_path: string; etag: string | null; size: number; modified_at: number | null }>(
      `SELECT m.remote_path, m.etag, m.size, m.modified_at FROM media m
       WHERE m.account_id = ? AND EXISTS (SELECT 1 FROM item_media im WHERE im.media_id = m.id)`,
      [accountId],
    );

    return new Map(rows.map((row) => [row.remote_path, { etag: row.etag, size: row.size, modifiedAt: row.modified_at }]));
  }

  /**
   * 文件没变时只刷新 seen_at，避免重读 NFO。
   */
  async touchMedia(accountId: number, remotePath: string, now = Date.now()): Promise<void> {
    await this.db.run(`UPDATE media SET seen_at = ?, status = 'ok' WHERE account_id = ? AND remote_path = ?`, [now, accountId, remotePath]);
  }

  /**
   * 按远端路径同步额外剧照。文件没变时扫描会跳过，但剧照可能新增，所以单独走这一条。
   */
  async syncExtras(accountId: number, remotePath: string, urls: string[]): Promise<void> {
    const row = await this.db.get<{ media_id: number; item_id: number }>(
      `SELECT m.id AS media_id, im.item_id AS item_id FROM media m
       JOIN item_media im ON im.media_id = m.id
       WHERE m.account_id = ? AND m.remote_path = ?`,
      [accountId, remotePath],
    );

    // 该文件还没建档
    if (!row) {
      return;
    }

    await this.replaceImages(row.item_id, row.media_id, urls);
  }

  /**
   * 写入额外剧照：整组替换，扫描后消失的图片不会残留。
   */
  private async replaceImages(itemId: number, mediaId: number, urls: string[]): Promise<void> {
    await this.db.run('DELETE FROM item_image WHERE item_id = ? AND media_id = ?', [itemId, mediaId]);

    for (const [index, url] of urls.entries()) {
      await this.db.run('INSERT OR IGNORE INTO item_image (item_id, media_id, url, ord) VALUES (?, ?, ?, ?)', [itemId, mediaId, url, index]);
    }
  }

  /**
   * 用 NFO 填作品字段：只填空值；演员、标签只增不删。
   */
  private async fillItem(itemId: number, scanned: ScannedMedia, now: number): Promise<void> {
    const nfo = scanned.nfo;

    await this.db.run(
      `UPDATE item SET
         title = COALESCE(title, ?), original_title = COALESCE(original_title, ?), plot = COALESCE(plot, ?),
         release_date = COALESCE(release_date, ?), duration_min = COALESCE(duration_min, ?), studio = COALESCE(studio, ?),
         rating = COALESCE(rating, ?), poster_url = COALESCE(poster_url, ?), fanart_url = COALESCE(fanart_url, ?),
         updated_at = ?
       WHERE id = ?`,
      [
        nfo?.title ?? null,
        nfo?.originalTitle ?? null,
        nfo?.plot ?? null,
        nfo?.releaseDate ?? null,
        nfo?.runtimeMin ?? null,
        nfo?.studio ?? null,
        nfo?.rating ?? null,
        scanned.posterUrl,
        scanned.fanartUrl,
        now,
        itemId,
      ],
    );

    // 没有 NFO 时只建档
    if (!nfo) {
      return;
    }

    await this.db.run(`INSERT INTO import_payload (item_id, origin, raw, imported_at) VALUES (?, 'nfo', ?, ?)`, [itemId, JSON.stringify(nfo), now]);

    for (const actor of nfo.actors) {
      const personId = await this.upsertNamed('person', actor.name);

      // 只在没有头像时补头像
      if (actor.thumb) {
        await this.db.run(`UPDATE person SET thumb = COALESCE(thumb, ?) WHERE id = ?`, [actor.thumb, personId]);
      }

      await this.db.run(`INSERT OR IGNORE INTO credit (item_id, person_id, role, ord) VALUES (?, ?, 'actor', ?)`, [itemId, personId, actor.order]);
    }

    for (const name of nfo.directors) {
      const personId = await this.upsertNamed('person', name);

      await this.db.run(`INSERT OR IGNORE INTO credit (item_id, person_id, role, ord) VALUES (?, ?, 'director', 0)`, [itemId, personId]);
    }

    for (const name of [...nfo.genres, ...nfo.tags]) {
      const tagId = await this.upsertNamed('tag', name);

      await this.db.run(`INSERT OR IGNORE INTO item_tag (item_id, tag_id) VALUES (?, ?)`, [itemId, tagId]);
    }
  }

  /**
   * 按名字取或建 person / tag。
   */
  private async upsertNamed(table: 'person' | 'tag', name: string): Promise<number> {
    await this.db.run(`INSERT OR IGNORE INTO ${table} (name) VALUES (?)`, [name]);
    const row = await this.db.get<{ id: number }>(`SELECT id FROM ${table} WHERE name = ?`, [name]);

    return row!.id;
  }

  //endregion

  //region 查询

  /**
   * 按维度分页列作品。抽样（sample）不分页，只取 limit 条。
   */
  async listItems(filter: ItemFilter, limit = 60, offset = 0): Promise<ItemCard[]> {
    const { visible, where, params, order, orderParams } = await buildFilter(this.db, filter);
    const rows = await this.db.all<ItemRow>(
      `SELECT ${CARD_COLUMNS} FROM item i LEFT JOIN user_state us ON us.item_id = i.id
       WHERE ${visible} AND ${where} ORDER BY ${order} LIMIT ? OFFSET ?`,
      [...params, ...orderParams, limit, offset],
    );

    return rows.map(toCard);
  }

  /**
   * 统计某维度下的作品数。
   */
  async countItems(filter: ItemFilter): Promise<number> {
    const { visible, where, params } = await buildFilter(this.db, filter);
    const row = await this.db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM item i LEFT JOIN user_state us ON us.item_id = i.id WHERE ${visible} AND ${where}`,
      params,
    );

    return row?.n ?? 0;
  }

  /**
   * 演员 / 标签 / 厂商的分面列表，按作品数降序，附一张代表海报。
   */
  async listFacets(kind: FacetKind, limit = 30, offset = 0): Promise<Facet[]> {
    // 厂商不是一张表，是作品表里的一列
    if (kind === 'studio') {
      return this.listStudioFacets(limit, offset);
    }

    const join = {
      person: { table: 'person', link: `credit l ON l.person_id = f.id AND l.role = 'actor'` },
      tag: { table: 'tag', link: 'item_tag l ON l.tag_id = f.id' },
    }[kind];
    const rows = await this.db.all<{ id: number; name: string; count: number; thumb: string | null }>(
      `SELECT f.id, f.name, COUNT(DISTINCT i.id) AS count, ${kind === 'person' ? 'f.thumb' : 'NULL'} AS thumb
       FROM ${join.table} f JOIN ${join.link} JOIN item i ON i.id = l.item_id
       WHERE ${ACTIVE}
       GROUP BY f.id ORDER BY count DESC, f.name LIMIT ? OFFSET ?`,
      [limit, offset],
    );
    const facets: Facet[] = [];

    for (const row of rows) {
      const cover = kind === 'person' ? null : await this.findFacetCover(kind, row.id);

      // 演员只用自己的头像；没有头像时不拿作品海报凑数（圆形裁切会切掉海报内容）
      const posterUrl = kind === 'person' ? row.thumb : (cover?.poster_url ?? null);

      facets.push({
        id: row.id,
        name: row.name,
        count: row.count,
        posterUrl,
        accountId: kind === 'person' ? null : (cover?.account_id ?? null),
      });
    }

    return facets;
  }

  /**
   * 厂商分面：按 item.studio 去重，拿最新一部有海报的作品当封面。
   */
  private async listStudioFacets(limit: number, offset: number): Promise<Facet[]> {
    const rows = await this.db.all<{ name: string; count: number }>(
      `SELECT i.studio AS name, COUNT(DISTINCT i.id) AS count FROM item i
       WHERE ${ACTIVE} AND i.studio IS NOT NULL AND i.studio <> ''
       GROUP BY i.studio ORDER BY count DESC, i.studio LIMIT ? OFFSET ?`,
      [limit, offset],
    );
    const facets: Facet[] = [];

    for (const row of rows) {
      const cover = await this.findStudioCover(row.name);

      facets.push({ id: row.name, name: row.name, count: row.count, posterUrl: cover?.poster_url ?? null, accountId: cover?.account_id ?? null });
    }

    return facets;
  }

  /**
   * 取分面里最新一部有海报的可见作品当封面（已归档、片源丢失的不算）。
   */
  private async findFacetCover(kind: 'person' | 'tag', id: number): Promise<{ poster_url: string; account_id: number | null } | null> {
    const link = {
      person: `credit l ON l.item_id = i.id AND l.role = 'actor' AND l.person_id = ?`,
      tag: 'item_tag l ON l.item_id = i.id AND l.tag_id = ?',
    }[kind];

    return this.db.get(
      `SELECT i.poster_url,
              (SELECT m.account_id FROM item_media im JOIN media m ON m.id = im.media_id WHERE im.item_id = i.id LIMIT 1) AS account_id
       FROM item i JOIN ${link} WHERE ${ACTIVE} AND i.poster_url IS NOT NULL ORDER BY i.release_date DESC LIMIT 1`,
      [id],
    );
  }

  /**
   * 厂商的封面：最新一部有海报、属于该厂商的可见作品。
   */
  private async findStudioCover(studio: string): Promise<{ poster_url: string; account_id: number | null } | null> {
    return this.db.get(
      `SELECT i.poster_url,
              (SELECT m.account_id FROM item_media im JOIN media m ON m.id = im.media_id WHERE im.item_id = i.id LIMIT 1) AS account_id
       FROM item i WHERE ${ACTIVE} AND i.studio = ? AND i.poster_url IS NOT NULL ORDER BY i.release_date DESC LIMIT 1`,
      [studio],
    );
  }

  /**
   * 统计分面数量。口径与 listFacets 一致：只算有片源且未归档的作品。
   */
  async countFacets(kind: FacetKind): Promise<number> {
    // 厂商是作品表里的一列
    if (kind === 'studio') {
      const row = await this.db.get<{ n: number }>(
        `SELECT COUNT(DISTINCT i.studio) AS n FROM item i WHERE ${ACTIVE} AND i.studio IS NOT NULL AND i.studio <> ''`,
      );

      return row?.n ?? 0;
    }

    const sql = {
      person: `SELECT COUNT(DISTINCT c.person_id) AS n FROM credit c JOIN item i ON i.id = c.item_id WHERE ${ACTIVE} AND c.role = 'actor'`,
      tag: `SELECT COUNT(DISTINCT t.tag_id) AS n FROM item_tag t JOIN item i ON i.id = t.item_id WHERE ${ACTIVE}`,
    }[kind];
    const row = await this.db.get<{ n: number }>(sql);

    return row?.n ?? 0;
  }

  /**
   * 分面名称（页面标题用）。
   */
  async getFacetName(kind: FacetKind, id: number | string): Promise<string | null> {
    // 厂商的 id 就是名字
    if (kind === 'studio') {
      return String(id);
    }

    const row = await this.db.get<{ name: string }>(`SELECT name FROM ${kind} WHERE id = ?`, [Number(id)]);

    return row?.name ?? null;
  }

  /**
   * 作品详情。
   */
  async getItem(id: number): Promise<ItemDetail | null> {
    const row = await this.db.get<Record<string, SqlValue>>(
      `SELECT ${CARD_COLUMNS}, i.original_title, i.plot, i.duration_min, i.studio, i.rating, i.fanart_url, us.last_media_id
       FROM item i LEFT JOIN user_state us ON us.item_id = i.id WHERE i.id = ?`,
      [id],
    );

    // 不存在
    if (!row) {
      return null;
    }

    const actors = await this.db.all<{ id: number; name: string; thumb: string | null }>(
      `SELECT p.id, p.name, p.thumb FROM credit c JOIN person p ON p.id = c.person_id WHERE c.item_id = ? AND c.role = 'actor' ORDER BY c.ord`,
      [id],
    );
    const tags = await this.db.all<{ id: number; name: string }>(
      `SELECT t.id, t.name FROM item_tag it JOIN tag t ON t.id = it.tag_id WHERE it.item_id = ? ORDER BY t.name`,
      [id],
    );
    const media = await this.db.all<Record<string, SqlValue>>(
      `SELECT m.*, a.name AS account_name, a.kind AS account_kind FROM item_media im
       JOIN media m ON m.id = im.media_id JOIN account a ON a.id = m.account_id
       WHERE im.item_id = ? ORDER BY m.status, COALESCE(m.part, 0), m.id`,
      [id],
    );
    // 额外剧照带所属视频源，界面据此决定直连还是走代理
    const images = await this.db.all<{ url: string; account_id: number | null }>(
      `SELECT i.url, m.account_id FROM item_image i LEFT JOIN media m ON m.id = i.media_id WHERE i.item_id = ? ORDER BY i.ord`,
      [id],
    );
    // 打点带上所属片源的状态，界面据此决定能不能重试取帧
    const bookmarks = await this.db.all<Record<string, SqlValue>>(
      `SELECT b.id, b.media_id, b.position_sec, b.thumb, b.created_at, m.status FROM bookmark b JOIN media m ON m.id = b.media_id
       WHERE b.item_id = ? ORDER BY b.position_sec, b.id`,
      [id],
    );

    return {
      ...toCard(row as unknown as ItemRow),
      originalTitle: row.original_title as string | null,
      plot: row.plot as string | null,
      durationMin: row.duration_min as number | null,
      studio: row.studio as string | null,
      rating: row.rating as number | null,
      fanartUrl: row.fanart_url as string | null,
      lastMediaId: row.last_media_id as number | null,
      actors,
      tags,
      media: media.map(toMedia),
      images: images.map((image) => image.url),
      bookmarks: bookmarks.map(toBookmark),
    };
  }

  /**
   * 单个媒体文件（播放页用）。
   */
  async getMedia(id: number): Promise<MediaFile | null> {
    const row = await this.db.get<Record<string, SqlValue>>(
      `SELECT m.*, a.name AS account_name, a.kind AS account_kind FROM media m JOIN account a ON a.id = m.account_id WHERE m.id = ?`,
      [id],
    );

    return row ? toMedia(row) : null;
  }

  //endregion

  //region 用户状态

  /**
   * 切换收藏，返回切换后的状态。
   */
  async toggleFavorite(itemId: number): Promise<boolean> {
    await this.ensureState(itemId);
    await this.db.run(`UPDATE user_state SET favorite = 1 - favorite, updated_at = ? WHERE item_id = ?`, [Date.now(), itemId]);
    const row = await this.db.get<{ favorite: number }>(`SELECT favorite FROM user_state WHERE item_id = ?`, [itemId]);

    return row?.favorite === 1;
  }

  /**
   * 记录播放进度。看到 90% 以上视为看完，进度清零，从继续观看里移除。
   */
  async saveProgress(itemId: number, mediaId: number, positionSec: number, durationSec: number): Promise<void> {
    const finished = durationSec > 0 && positionSec / durationSec >= 0.9;

    await this.ensureState(itemId);
    await this.db.run(
      `UPDATE user_state SET position_sec = ?, duration_sec = ?, last_media_id = ?, played = MAX(played, ?), updated_at = ? WHERE item_id = ?`,
      [finished ? 0 : positionSec, durationSec, mediaId, finished ? 1 : 0, Date.now(), itemId],
    );
  }

  /**
   * 确保有用户状态行。
   */
  private async ensureState(itemId: number): Promise<void> {
    await this.db.run(`INSERT OR IGNORE INTO user_state (item_id, updated_at) VALUES (?, ?)`, [itemId, Date.now()]);
  }

  //endregion

  //region 归档与扫描批次

  /**
   * 归档或取消归档。只是标记：不删数据、不动远端文件、不清进度与收藏。
   * 文件丢失后回来、或者出现在别的视频源，作品仍是归档——导入按番号找到同一个作品，不会碰这一列。
   */
  async setArchived(itemId: number, archived: boolean, now = Date.now()): Promise<void> {
    await this.db.run(`UPDATE item SET archived_at = ? WHERE id = ?`, [archived ? now : null, itemId]);
  }

  /**
   * 记录最近一次扫描，扫描结束时调用（成功、失败、取消都算）。
   */
  async setLastScan(scan: LastScan): Promise<void> {
    await this.setSetting(LAST_SCAN_KEY, JSON.stringify(scan));
  }

  /**
   * 最近一次扫描；从没扫描过返回 null。
   */
  async getLastScan(): Promise<LastScan | null> {
    const raw = await this.getSetting(LAST_SCAN_KEY);

    return raw ? parseLastScan(raw) : null;
  }

  //endregion

  //region 打点

  /**
   * 打点：记下片源上的一个时刻。同一片源上几秒内已有打点就复用那条，不新建。
   * positionSec 是实际生效那条的时间（复用时是旧打点的）。
   */
  async addBookmark(itemId: number, mediaId: number, positionSec: number, now = Date.now()): Promise<{ id: number; positionSec: number; created: boolean }> {
    let result = { id: 0, positionSec, created: false };

    await this.db.transaction(async () => {
      const near = await this.db.get<{ id: number; position_sec: number }>(
        `SELECT id, position_sec FROM bookmark WHERE media_id = ? AND ABS(position_sec - ?) <= ? ORDER BY ABS(position_sec - ?) LIMIT 1`,
        [mediaId, positionSec, BOOKMARK_DEDUPE_SEC, positionSec],
      );

      // 已有相近的打点
      if (near) {
        result = { id: near.id, positionSec: Number(near.position_sec), created: false };

        return;
      }

      const inserted = await this.db.run(`INSERT INTO bookmark (item_id, media_id, position_sec, created_at) VALUES (?, ?, ?, ?)`, [
        itemId,
        mediaId,
        positionSec,
        now,
      ]);

      result = { id: inserted.lastId, positionSec, created: true };
    });

    return result;
  }

  /**
   * 删除打点，返回它原来的截图文件名（没有图或已不存在就是 null），文件由调用方删。
   */
  async removeBookmark(id: number): Promise<string | null> {
    const row = await this.db.get<{ thumb: string | null }>(`SELECT thumb FROM bookmark WHERE id = ?`, [id]);

    // 已经不存在
    if (!row) {
      return null;
    }

    await this.db.run(`DELETE FROM bookmark WHERE id = ?`, [id]);

    return row.thumb;
  }

  /**
   * 回填打点的截图文件名；传 null 表示没有图。
   */
  async setBookmarkThumb(id: number, fileName: string | null): Promise<void> {
    await this.db.run(`UPDATE bookmark SET thumb = ? WHERE id = ?`, [fileName, id]);
  }

  /**
   * 所有打点截图的文件名，启动时清理孤儿文件用。
   */
  async listBookmarkThumbs(): Promise<string[]> {
    const rows = await this.db.all<{ thumb: string }>(`SELECT thumb FROM bookmark WHERE thumb IS NOT NULL`);

    return rows.map((row) => row.thumb);
  }

  //endregion

  //region 设置

  /**
   * 读取设置项。
   */
  async getSetting(key: string): Promise<string | null> {
    const row = await this.db.get<{ value: string }>(`SELECT value FROM setting WHERE key = ?`, [key]);

    return row?.value ?? null;
  }

  /**
   * 写入设置项。
   */
  async setSetting(key: string, value: string): Promise<void> {
    await this.db.run(`INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, [key, value]);
  }

  //endregion
}

type FilterSql = {
  /** 可见性条件，随维度而变：归档页用 ARCHIVED，其余用 ACTIVE */
  visible: string;
  where: string;
  params: SqlValue[];
  order: string;
  /** ORDER BY 里的参数（抽样用的乘数），绑定顺序排在 params 之后 */
  orderParams: SqlValue[];
};

/**
 * 把维度翻译成 WHERE / ORDER BY。
 */
async function buildFilter(db: SqlDriver, filter: ItemFilter): Promise<FilterSql> {
  const listed = (where: string, params: SqlValue[], order: string): FilterSql => ({ visible: ACTIVE, where, params, order: FAVORITES_FIRST + order, orderParams: [] });

  switch (filter.kind) {
    // 收藏：本来就是收藏，按最近操作在前
    case 'favorite':
      return { visible: ACTIVE, where: 'us.favorite = 1', params: [], order: 'us.updated_at DESC', orderParams: [] };

    // 继续观看：有进度且未看完，按最近观看在前
    case 'continue':
      return { visible: ACTIVE, where: 'us.position_sec > 0', params: [], order: 'us.updated_at DESC', orderParams: [] };

    // 某演员
    case 'person':
      return listed(`EXISTS (SELECT 1 FROM credit c WHERE c.item_id = i.id AND c.person_id = ?)`, [filter.id], 'i.release_date DESC, i.code');

    // 某标签
    case 'tag':
      return listed(`EXISTS (SELECT 1 FROM item_tag t WHERE t.item_id = i.id AND t.tag_id = ?)`, [filter.id], 'i.release_date DESC, i.code');

    // 某厂商：studio 是作品表的一列
    case 'studio':
      return listed('i.studio = ?', [filter.name], 'i.release_date DESC, i.code');

    // 搜索：番号 / 标题 / 演员名
    case 'search': {
      const like = `%${filter.text.trim().replace(/[\\%_]/g, (char) => `\\${char}`)}%`;

      return {
        where: `(i.code LIKE ? ESCAPE '\\' OR i.title LIKE ? ESCAPE '\\' OR i.original_title LIKE ? ESCAPE '\\'
                 OR EXISTS (SELECT 1 FROM credit c JOIN person p ON p.id = c.person_id WHERE c.item_id = i.id AND p.name LIKE ? ESCAPE '\\'))`,
        visible: ACTIVE,
        params: [like, like, like, like],
        order: FAVORITES_FIRST + 'i.code',
        orderParams: [],
      };
    }

    // 最近一次扫描新入库的作品：同一批的 created_at 全等于那次扫描的开始时间
    case 'lastScan': {
      const startedAt = await readLastScanStartedAt(db);

      // 从没扫描过
      if (startedAt === null) {
        return { visible: ACTIVE, where: '0 = 1', params: [], order: FAVORITES_FIRST + 'i.code', orderParams: [] };
      }

      return listed('i.created_at = ?', [startedAt], 'i.code');
    }

    // 归档页：按归档时间从新到旧，不要求有片源
    case 'archived':
      return { visible: ARCHIVED, where: '1 = 1', params: [], order: 'i.archived_at DESC, i.id DESC', orderParams: [] };

    // 随机抽样：乘数决定排列，同一个 seed 顺序固定
    case 'sample': {
      const orderParams = [sampleMultiplier(filter.seed)];

      // 全库里抽
      if (!filter.batch) {
        return { visible: ACTIVE, where: '1 = 1', params: [], order: SAMPLE_ORDER, orderParams };
      }

      const startedAt = await readLastScanStartedAt(db);

      // 从没扫描过
      if (startedAt === null) {
        return { visible: ACTIVE, where: '0 = 1', params: [], order: SAMPLE_ORDER, orderParams };
      }

      // 只在上次扫描那批里抽
      return { visible: ACTIVE, where: 'i.created_at = ?', params: [startedAt], order: SAMPLE_ORDER, orderParams };
    }

    // 全部
    default:
      return listed('1 = 1', [], 'i.code');
  }
}

/**
 * 抽样的排序式：id 乘以乘数，取低 32 位里的高 24 位。
 * 乘积先 CAST 成整数——node:sqlite 把 JS 数字绑成 REAL，不 CAST 就成了浮点运算，不同驱动的顺序会不一样。
 */
const SAMPLE_ORDER = `(CAST(i.id * ? AS INTEGER) % 4294967296) / 256, i.id`;

/**
 * 抽样用的乘数：由 seed 算出一个奇数。乘数决定排列——seed 只是加在结果上的话等于平移，顺序不会变。
 */
function sampleMultiplier(seed: number): number {
  return (((Math.imul(seed, 1103515245) + 12345) >>> 0) % 2147483648) | 1;
}

/**
 * 最近一次扫描的开始时间；没扫描过返回 null。
 */
async function readLastScanStartedAt(db: SqlDriver): Promise<number | null> {
  const row = await db.get<{ value: string }>(`SELECT value FROM setting WHERE key = ?`, [LAST_SCAN_KEY]);

  return row ? (parseLastScan(row.value)?.startedAt ?? null) : null;
}

/**
 * 解析 last_scan；内容不对当作没有。
 */
function parseLastScan(raw: string): LastScan | null {
  try {
    const scan = JSON.parse(raw) as Partial<LastScan>;

    return typeof scan.accountId === 'number' && typeof scan.startedAt === 'number' ? { accountId: scan.accountId, startedAt: scan.startedAt } : null;
  } catch {
    // 不是合法 JSON
    return null;
  }
}

function toAccount(row: Record<string, SqlValue>): Account {
  return {
    id: Number(row.id),
    kind: row.kind as Account['kind'],
    name: String(row.name),
    baseUrl: String(row.base_url),
    username: String(row.username ?? ''),
    roots: JSON.parse(String(row.roots_json ?? '["/"]')) as string[],
    createdAt: Number(row.created_at),
    lastScanAt: row.last_scan_at == null ? null : Number(row.last_scan_at),
    lastError: (row.last_error as string | null) ?? null,
    itemCount: Number(row.item_count ?? 0),
  };
}

function toCard(row: ItemRow): ItemCard {
  return {
    id: Number(row.id),
    code: row.code,
    title: row.title,
    posterUrl: row.poster_url,
    accountId: row.account_id == null ? null : Number(row.account_id),
    releaseDate: row.release_date,
    favorite: row.favorite === 1,
    archived: row.archived_at != null,
    available: row.available === 1,
    positionSec: Number(row.position_sec ?? 0),
    durationSec: row.duration_sec == null ? null : Number(row.duration_sec),
  };
}

function toMedia(row: Record<string, SqlValue>): MediaFile {
  return {
    id: Number(row.id),
    accountId: Number(row.account_id),
    accountName: String(row.account_name),
    accountKind: row.account_kind as MediaFile['accountKind'],
    remotePath: String(row.remote_path),
    size: Number(row.size ?? 0),
    part: row.part == null ? null : Number(row.part),
    mods: JSON.parse(String(row.mods_json ?? '[]')) as string[],
    status: row.status as MediaFile['status'],
  };
}

function toBookmark(row: Record<string, SqlValue>): Bookmark {
  return {
    id: Number(row.id),
    mediaId: Number(row.media_id),
    mediaStatus: row.status as Bookmark['mediaStatus'],
    positionSec: Number(row.position_sec),
    thumb: (row.thumb as string | null) ?? null,
    createdAt: Number(row.created_at),
  };
}
