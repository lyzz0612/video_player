import { beforeEach, describe, expect, it } from 'vitest';

import { openNodeDriver } from './db.node';
import { Library, type ScannedMedia } from './library';
import type { NfoData } from './nfo';

/**
 * 造一份扫描结果：一个文件对应一部作品，默认没有 NFO。
 */
function scanned(code: string, accountId: number, patch: Partial<ScannedMedia> = {}): ScannedMedia {
  return {
    accountId,
    remotePath: `/影片/${code}/${code}.mp4`,
    size: 1000,
    etag: null,
    modifiedAt: null,
    code,
    part: null,
    mods: [],
    nfo: null,
    posterUrl: null,
    fanartUrl: null,
    extras: [],
    ...patch,
  };
}

/**
 * 造一份 NFO：默认没有演员、标签，发行日期 2020。
 */
function nfo(code: string, patch: Partial<NfoData> = {}): NfoData {
  return {
    title: `${code} 标题`,
    originalTitle: null,
    code,
    plot: null,
    releaseDate: '2020-01-01',
    runtimeMin: null,
    studio: null,
    rating: null,
    actors: [],
    directors: [],
    genres: [],
    tags: [],
    sets: [],
    poster: null,
    fanart: null,
    ...patch,
  };
}

const actor = (name: string) => ({ name, role: null, thumb: null, order: 0 });
const codes = (items: { code: string }[]) => items.map((item) => item.code);

/** 加列之前的 item 表 */
const OLD_ITEM = `CREATE TABLE item (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  code            TEXT NOT NULL UNIQUE,
  title           TEXT,
  original_title  TEXT,
  plot            TEXT,
  release_date    TEXT,
  duration_min    REAL,
  studio          TEXT,
  rating          REAL,
  poster_url      TEXT,
  fanart_url      TEXT,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);`;

describe('Library.open 补列', () => {
  it('新库的 item 表带 archived_at', async () => {
    const driver = openNodeDriver();

    await Library.open(driver);

    const columns = (await driver.all<{ name: string }>(`PRAGMA table_info(item)`)).map((column) => column.name);

    expect(columns).toContain('archived_at');
  });

  it('旧库缺列时自动补上，重复打开不报错，版本号改成真实值', async () => {
    const driver = openNodeDriver();

    await driver.exec(`${OLD_ITEM}
      CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO setting (key, value) VALUES ('schema_version', '1');`);

    await Library.open(driver);
    await Library.open(driver);

    const columns = (await driver.all<{ name: string }>(`PRAGMA table_info(item)`)).map((column) => column.name);

    expect(columns).toContain('archived_at');
    expect(await driver.get<{ value: string }>(`SELECT value FROM setting WHERE key = 'schema_version'`)).toEqual({ value: '4' });

    // 补上的列要能用
    await driver.run(`INSERT INTO item (code, archived_at, created_at, updated_at) VALUES ('X-1', 5, 1, 1)`);
    expect(await driver.get<{ archived_at: number }>(`SELECT archived_at FROM item WHERE code = 'X-1'`)).toEqual({ archived_at: 5 });
  });
});

describe('Library 归档', () => {
  let library: Library;
  let driver: ReturnType<typeof openNodeDriver>;
  let accountId: number;

  beforeEach(async () => {
    driver = openNodeDriver();
    library = await Library.open(driver);
    accountId = await library.saveAccount({ kind: 'webdav', name: 'NAS', baseUrl: 'https://nas.local/dav', username: 'u', roots: ['/'] });
  });

  /**
   * 入库一部作品，返回它的 id。
   */
  async function add(code: string, patch: Partial<ScannedMedia> = {}, now = 1000): Promise<number> {
    return (await library.importMedia(scanned(code, accountId, patch), now)).itemId;
  }

  it('归档后浏览列表都不含它，归档列表包含它，详情仍能取到', async () => {
    await add('AAA-001');
    const b = await add('BBB-002');
    await add('CCC-003');
    await library.toggleFavorite(b);
    await library.saveProgress(b, (await library.getItem(b))!.media[0].id, 600, 7200);

    await library.setArchived(b, true, 5000);

    expect(codes(await library.listItems({ kind: 'all' }))).toEqual(['AAA-001', 'CCC-003']);
    expect(await library.countItems({ kind: 'favorite' })).toBe(0);
    expect(await library.countItems({ kind: 'continue' })).toBe(0);
    expect(await library.countItems({ kind: 'search', text: 'BBB' })).toBe(0);
    expect(await library.listItems({ kind: 'archived' })).toMatchObject([{ code: 'BBB-002', archived: true }]);
    expect(await library.getItem(b)).toMatchObject({ archived: true, favorite: true, positionSec: 600 });
  });

  it('归档只是标记：片源、进度、收藏都不动', async () => {
    await add('AAA-001');
    const b = await add('BBB-002');
    await library.toggleFavorite(b);

    await library.setArchived(b, true);

    expect(await driver.all(`SELECT status FROM media ORDER BY id`)).toEqual([{ status: 'ok' }, { status: 'ok' }]);
    expect(await driver.get(`SELECT favorite FROM user_state WHERE item_id = ?`, [b])).toEqual({ favorite: 1 });
    expect(await driver.get(`SELECT archived_at FROM item WHERE id = ?`, [b])).toMatchObject({ archived_at: expect.any(Number) });
  });

  it('取消归档后回到列表，收藏与进度和归档前一致', async () => {
    await add('AAA-001');
    const b = await add('BBB-002');
    await library.toggleFavorite(b);
    await library.saveProgress(b, (await library.getItem(b))!.media[0].id, 600, 7200);
    await library.setArchived(b, true);

    await library.setArchived(b, false);

    expect(await library.countItems({ kind: 'all' })).toBe(2);
    expect(await library.countItems({ kind: 'favorite' })).toBe(1);
    expect(await library.countItems({ kind: 'continue' })).toBe(1);
    expect(await library.countItems({ kind: 'archived' })).toBe(0);
    expect((await library.getItem(b))!.archived).toBe(false);
  });

  it('归档页按归档时间从新到旧，片源全丢的也留在里面', async () => {
    const a = await add('AAA-001');
    const b = await add('BBB-002');

    await library.setArchived(a, true, 1000);
    await library.setArchived(b, true, 2000);
    await library.markMissing(accountId, Date.now() + 1);

    const archived = await library.listItems({ kind: 'archived' });

    expect(codes(archived)).toEqual(['BBB-002', 'AAA-001']);
    expect(archived.every((item) => !item.available)).toBe(true);
  });

  it('文件没变重新扫描，仍是归档', async () => {
    const b = await add('BBB-002');

    await library.setArchived(b, true);
    await library.importMedia(scanned('BBB-002', accountId), 9000);

    expect((await library.getItem(b))!.archived).toBe(true);
  });

  it('文件丢失后重新出现，仍是归档且片源恢复可用', async () => {
    const b = await add('BBB-002');

    await library.setArchived(b, true);
    await library.markMissing(accountId, Date.now() + 1);
    expect((await library.getItem(b))!.available).toBe(false);

    await library.importMedia(scanned('BBB-002', accountId), 9000);

    expect(await library.getItem(b)).toMatchObject({ archived: true, available: true });
  });

  it('出现在另一个视频源，仍是归档并关联新片源', async () => {
    const b = await add('BBB-002');
    const other = await library.saveAccount({ kind: 'webdav', name: 'NAS 2', baseUrl: 'https://nas2.local/dav', username: 'u', roots: ['/'] });

    await library.setArchived(b, true);
    await library.importMedia(scanned('BBB-002', other, { remotePath: '/别处/bbb.mp4' }), 9000);

    expect(await library.getItem(b)).toMatchObject({ archived: true, available: true, media: [{ accountId }, { accountId: other }] });
  });

  it('删除视频源时，只属于它的归档作品一并移除', async () => {
    const b = await add('BBB-002');

    await library.setArchived(b, true);
    await library.deleteAccount(accountId);

    expect(await library.countItems({ kind: 'archived' })).toBe(0);
  });
});

describe('Library 分面口径', () => {
  let library: Library;
  let accountId: number;

  beforeEach(async () => {
    library = await Library.open(openNodeDriver());
    accountId = await library.saveAccount({ kind: 'webdav', name: 'NAS', baseUrl: 'https://nas.local/dav', username: 'u', roots: ['/'] });
  });

  /**
   * 入库一部作品。
   */
  function add(code: string, patch: Partial<ScannedMedia> = {}): ReturnType<Library['importMedia']> {
    return library.importMedia(scanned(code, accountId, patch), 1000);
  }

  it('演员的作品全部归档后，演员从列表和总数里一起消失', async () => {
    const a = await add('AAA-001', { nfo: nfo('AAA-001', { actors: [actor('甲'), actor('乙')] }) });
    const b = await add('BBB-002', { nfo: nfo('BBB-002', { actors: [actor('甲'), actor('丙')] }) });
    const c = await add('CCC-003', { nfo: nfo('CCC-003', { actors: [actor('丁')] }) });

    expect(await library.countFacets('person')).toBe(4);

    // 丙只出现在 B 里；甲还有 A
    await library.setArchived(b.itemId, true);

    expect((await library.listFacets('person')).map((facet) => facet.name).sort()).toEqual(['丁', '乙', '甲']);
    expect(await library.countFacets('person')).toBe(3);

    // 全部归档后一个不剩
    await library.setArchived(a.itemId, true);
    await library.setArchived(c.itemId, true);

    expect(await library.listFacets('person')).toEqual([]);
    expect(await library.countFacets('person')).toBe(0);
  });

  it('片源全部丢失的作品不计入分面总数', async () => {
    await add('AAA-001', { nfo: nfo('AAA-001', { actors: [actor('甲')] }) });
    await add('BBB-002', { nfo: nfo('BBB-002', { actors: [actor('乙')] }) });
    await library.markMissing(accountId, Date.now() + 1);

    expect(await library.countFacets('person')).toBe(0);
    expect(await library.listFacets('person')).toEqual([]);
    expect(await library.countFacets('studio')).toBe(0);
  });

  it('标签封面不取已归档的作品', async () => {
    await add('AAA-001', { nfo: nfo('AAA-001', { tags: ['剧情'], releaseDate: '2020-01-01' }), posterUrl: 'https://nas.local/a.jpg' });
    const b = await add('BBB-002', { nfo: nfo('BBB-002', { tags: ['剧情'], releaseDate: '2022-01-01' }), posterUrl: 'https://nas.local/b.jpg' });

    expect((await library.listFacets('tag'))[0].posterUrl).toBe('https://nas.local/b.jpg');

    await library.setArchived(b.itemId, true);

    expect(await library.listFacets('tag')).toMatchObject([{ name: '剧情', count: 1, posterUrl: 'https://nas.local/a.jpg' }]);
    expect(await library.countFacets('tag')).toBe(1);
  });

  it('视频源的作品数不计已归档', async () => {
    const b = (await add('BBB-002')) as { itemId: number };
    await add('AAA-001');

    await library.setArchived(b.itemId, true);

    expect((await library.listAccounts())[0].itemCount).toBe(1);
  });
});

describe('Library 列表排序', () => {
  let library: Library;
  let accountId: number;
  const ids = new Map<string, number>();

  beforeEach(async () => {
    library = await Library.open(openNodeDriver());
    accountId = await library.saveAccount({ kind: 'webdav', name: 'NAS', baseUrl: 'https://nas.local/dav', username: 'u', roots: ['/'] });
    ids.clear();

    // 入库顺序故意和番号顺序不一样
    for (const [code, date] of [
      ['CCC-003', '2021-01-01'],
      ['AAA-001', '2020-01-01'],
      ['BBB-002', '2022-01-01'],
    ] as const) {
      ids.set(code, (await library.importMedia(scanned(code, accountId, { nfo: nfo(code, { releaseDate: date, actors: [actor('甲')] }) }), 1000)).itemId);
    }
  });

  it('全部列表收藏在前，组内按番号', async () => {
    await library.toggleFavorite(ids.get('CCC-003')!);
    await library.toggleFavorite(ids.get('AAA-001')!);

    expect(codes(await library.listItems({ kind: 'all' }))).toEqual(['AAA-001', 'CCC-003', 'BBB-002']);
  });

  it('演员列表收藏在前，组内按发行日期从新到旧', async () => {
    await library.toggleFavorite(ids.get('AAA-001')!);

    expect(codes(await library.listItems({ kind: 'person', id: Number((await library.listFacets('person'))[0].id) }))).toEqual(['AAA-001', 'BBB-002', 'CCC-003']);
  });

  it('继续观看按最近观看，不按收藏分组', async () => {
    const a = ids.get('AAA-001')!;
    const b = ids.get('BBB-002')!;

    await library.toggleFavorite(a);
    await library.saveProgress(a, (await library.getItem(a))!.media[0].id, 600, 7200);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await library.saveProgress(b, (await library.getItem(b))!.media[0].id, 600, 7200);

    expect(codes(await library.listItems({ kind: 'continue' }))).toEqual(['BBB-002', 'AAA-001']);
  });

  it('翻页不重不漏', async () => {
    const first = await library.listItems({ kind: 'all' }, 2, 0);
    const second = await library.listItems({ kind: 'all' }, 2, 2);

    expect([...first, ...second]).toHaveLength(3);
    expect(new Set(codes([...first, ...second])).size).toBe(3);
  });

  it('数据没变时两次打开顺序相同，收藏后重新排列', async () => {
    const before = codes(await library.listItems({ kind: 'all' }));

    expect(codes(await library.listItems({ kind: 'all' }))).toEqual(before);

    await library.toggleFavorite(ids.get('BBB-002')!);

    expect(codes(await library.listItems({ kind: 'all' }))).toEqual(['BBB-002', ...before.filter((code) => code !== 'BBB-002')]);
  });
});

describe('Library 随机抽样与最近新增', () => {
  let library: Library;
  let accountId: number;

  beforeEach(async () => {
    library = await Library.open(openNodeDriver());
    accountId = await library.saveAccount({ kind: 'webdav', name: 'NAS', baseUrl: 'https://nas.local/dav', username: 'u', roots: ['/'] });

    for (let index = 1; index <= 12; index += 1) {
      await library.importMedia(scanned(`X-${String(index).padStart(3, '0')}`, accountId), 1000);
    }
  });

  it('同一个 seed 顺序相同，换 seed 顺序不同', async () => {
    const first = codes(await library.listItems({ kind: 'sample', seed: 1 }, 12));

    expect(first).toHaveLength(12);
    expect(codes(await library.listItems({ kind: 'sample', seed: 1 }, 12))).toEqual(first);
    expect(new Set(first).size).toBe(12);

    const distinct = new Set<string>();

    for (let seed = 1; seed <= 5; seed += 1) {
      distinct.add(codes(await library.listItems({ kind: 'sample', seed }, 12)).join(','));
    }

    expect(distinct.size).toBeGreaterThan(1);
  });

  it('最近新增恰好是上次扫描那批，之前的不算', async () => {
    await library.setLastScan({ accountId, startedAt: 1000 });

    expect(await library.countItems({ kind: 'lastScan' })).toBe(12);

    const fresh = (await library.importMedia(scanned('NEW-001', accountId), 2000)).itemId;

    await library.setLastScan({ accountId, startedAt: 2000 });

    expect(await library.countItems({ kind: 'lastScan' })).toBe(1);
    expect(codes(await library.listItems({ kind: 'lastScan' }))).toEqual(['NEW-001']);
    expect(await library.countItems({ kind: 'all' })).toBe(13);

    // 归档的作品不算在最近新增里
    await library.setArchived(fresh, true);

    expect(await library.countItems({ kind: 'lastScan' })).toBe(0);
  });

  it('batch 抽样只在上次扫描那批里抽', async () => {
    await library.importMedia(scanned('NEW-001', accountId), 2000);
    await library.setLastScan({ accountId, startedAt: 2000 });

    expect(codes(await library.listItems({ kind: 'sample', seed: 7, batch: true }, 12))).toEqual(['NEW-001']);
  });

  it('从没扫描过：没有最近新增，batch 抽样为空', async () => {
    expect(await library.getLastScan()).toBeNull();
    expect(await library.countItems({ kind: 'lastScan' })).toBe(0);
    expect(await library.listItems({ kind: 'sample', seed: 7, batch: true }, 12)).toEqual([]);
  });

  it('上次扫描记录写入后读回一致，写坏了当作没有', async () => {
    await library.setLastScan({ accountId, startedAt: 123 });

    expect(await library.getLastScan()).toEqual({ accountId, startedAt: 123 });

    await library.setSetting('last_scan', '{oops');

    expect(await library.getLastScan()).toBeNull();
  });
});
