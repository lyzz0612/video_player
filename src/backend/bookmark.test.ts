import { beforeEach, describe, expect, it } from 'vitest';

import type { SqlDriver } from './db';
import { openNodeDriver } from './db.node';
import { Library } from './library';
import { SCHEMA_SQL } from './schema';

/** 旧版本（没有打点表）建出来的库：现建表语句里打点之前的部分 */
const LEGACY_SCHEMA = SCHEMA_SQL.slice(0, SCHEMA_SQL.indexOf('-- 打点'));

/**
 * 建一个作品带一个片源，返回 itemId 与 mediaId。
 */
async function seed(library: Library, accountId: number, code: string, file = `${code}.mp4`) {
  const { itemId } = await library.importMedia({
    accountId,
    remotePath: `/影片/${code}/${file}`,
    size: 1000,
    etag: 'e1',
    modifiedAt: null,
    code,
    part: null,
    mods: [],
    nfo: null,
    posterUrl: null,
    fanartUrl: null,
    extras: [],
  });
  const detail = (await library.getItem(itemId))!;

  return { itemId, mediaId: detail.media.find((media) => media.remotePath.endsWith(file))!.id };
}

describe('打点表', () => {
  it('旧库再次打开后自动建出 bookmark 表', async () => {
    expect(LEGACY_SCHEMA).not.toContain('bookmark');

    const driver = openNodeDriver();

    await driver.exec(LEGACY_SCHEMA);
    await driver.run(`INSERT INTO setting (key, value) VALUES ('schema_version', '3')`);
    await Library.open(driver);

    const tables = await driver.all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'bookmark'`);

    expect(tables.map((table) => table.name)).toEqual(['bookmark']);
  });
});

describe('打点', () => {
  let driver: SqlDriver;
  let library: Library;
  let accountId: number;

  beforeEach(async () => {
    driver = openNodeDriver();
    library = await Library.open(driver);
    accountId = await library.saveAccount({ kind: 'webdav', name: 'NAS', baseUrl: 'https://nas.local/dav', username: 'u', roots: ['/影片'] });
  });

  it('新建打点，详情里带上片源状态', async () => {
    const { itemId, mediaId } = await seed(library, accountId, 'SSIS-001');

    const added = await library.addBookmark(itemId, mediaId, 1421);

    expect(added).toMatchObject({ created: true, positionSec: 1421 });
    expect((await library.getItem(itemId))!.bookmarks).toMatchObject([{ id: added.id, mediaId, positionSec: 1421, thumb: null, mediaStatus: 'ok' }]);
  });

  it('同一片源 3 秒内重复打点复用已有那条', async () => {
    const { itemId, mediaId } = await seed(library, accountId, 'SSIS-001');
    const first = await library.addBookmark(itemId, mediaId, 1421);

    const again = await library.addBookmark(itemId, mediaId, 1423.5);
    const edge = await library.addBookmark(itemId, mediaId, 1418);

    expect(again).toEqual({ id: first.id, positionSec: 1421, created: false });
    expect(edge.created).toBe(false);
    expect((await library.getItem(itemId))!.bookmarks).toHaveLength(1);
  });

  it('相隔较远正常新建，不同片源之间互不去重', async () => {
    const { itemId, mediaId } = await seed(library, accountId, 'SSIS-001');
    const { mediaId: otherMediaId } = await seed(library, accountId, 'SSIS-001', 'SSIS-001-C.mp4');

    await library.addBookmark(itemId, mediaId, 1421);
    const far = await library.addBookmark(itemId, mediaId, 1500);
    const other = await library.addBookmark(itemId, otherMediaId, 1421);

    expect(far.created).toBe(true);
    expect(other.created).toBe(true);
    expect((await library.getItem(itemId))!.bookmarks.map((bookmark) => bookmark.positionSec)).toEqual([1421, 1421, 1500]);
  });

  it('多片源的打点合并后按时间升序', async () => {
    const { itemId, mediaId } = await seed(library, accountId, 'SSIS-001');
    const { mediaId: otherMediaId } = await seed(library, accountId, 'SSIS-001', 'SSIS-001-C.mp4');

    await library.addBookmark(itemId, mediaId, 3300);
    await library.addBookmark(itemId, otherMediaId, 600);
    await library.addBookmark(itemId, mediaId, 1500);

    const detail = (await library.getItem(itemId))!;

    expect(detail.bookmarks.map((bookmark) => bookmark.positionSec)).toEqual([600, 1500, 3300]);
    expect(detail.bookmarks[0].mediaId).toBe(otherMediaId);
  });

  it('回填截图文件名，并列出全部文件名', async () => {
    const { itemId, mediaId } = await seed(library, accountId, 'SSIS-001');
    const { id } = await library.addBookmark(itemId, mediaId, 1421);

    await library.setBookmarkThumb(id, '7.jpg');

    expect((await library.getItem(itemId))!.bookmarks[0].thumb).toBe('7.jpg');
    expect(await library.listBookmarkThumbs()).toEqual(['7.jpg']);
  });

  it('删除返回原来的截图文件名，再删返回 null', async () => {
    const { itemId, mediaId } = await seed(library, accountId, 'SSIS-001');
    const { id } = await library.addBookmark(itemId, mediaId, 1421);

    await library.setBookmarkThumb(id, '7.jpg');

    expect(await library.removeBookmark(id)).toBe('7.jpg');
    expect(await library.removeBookmark(id)).toBeNull();
    expect((await library.getItem(itemId))!.bookmarks).toEqual([]);
    expect(await library.listBookmarkThumbs()).toEqual([]);
  });

  it('删视频源后打点随作品级联消失', async () => {
    const { itemId, mediaId } = await seed(library, accountId, 'SSIS-001');

    await library.addBookmark(itemId, mediaId, 1421);
    await library.deleteAccount(accountId);

    expect(await library.getItem(itemId)).toBeNull();
    expect(await library.listBookmarkThumbs()).toEqual([]);
    expect(await driver.all(`SELECT id FROM bookmark`)).toEqual([]);
  });

  it('片源缺失时打点保留，状态标成 missing', async () => {
    const { itemId, mediaId } = await seed(library, accountId, 'SSIS-001');

    await library.addBookmark(itemId, mediaId, 1421);
    await library.markMissing(accountId, Date.now() + 1000);

    const detail = (await library.getItem(itemId))!;

    expect(detail.bookmarks).toHaveLength(1);
    expect(detail.bookmarks[0].mediaStatus).toBe('missing');
  });
});
