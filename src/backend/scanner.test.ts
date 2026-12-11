import { beforeEach, describe, expect, it } from 'vitest';

import { openNodeDriver } from './db.node';
import { Library } from './library';
import { scanAccount } from './scanner';
import { createService } from './service';
import { buildUrl, DavClient } from './webdav';

type FakeFile = { content?: string; size?: number; etag?: string };

/**
 * 内存里的 WebDAV 服务器：key 是 /dav 下的路径，以 / 结尾的是目录。
 */
function createFakeDav(files: Record<string, FakeFile>) {
  const calls: string[] = [];
  const fetcher = (async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const path = decodeURIComponent(url.pathname);

    calls.push(`${init?.method ?? 'GET'} ${path}`);

    // 读文件
    if ((init?.method ?? 'GET') === 'GET') {
      const file = files[path];

      return file ? new Response(file.content ?? '', { status: 200 }) : new Response('', { status: 404 });
    }

    const dir = path.endsWith('/') ? path : `${path}/`;
    const children = new Set<string>();

    for (const key of Object.keys(files)) {
      // 只取直接子项
      if (key.startsWith(dir) && key !== dir) {
        const rest = key.slice(dir.length);
        const head = rest.split('/')[0];

        children.add(rest.includes('/') ? `${head}/` : head);
      }
    }

    const responses = [dir, ...[...children].map((child) => `${dir}${child}`)].map((href) => {
      const isDir = href.endsWith('/');
      const file = files[href] ?? {};
      const encoded = href.split('/').map(encodeURIComponent).join('/');

      return `<d:response><d:href>${encoded}</d:href><d:propstat><d:prop>
        ${isDir ? '<d:resourcetype><d:collection/></d:resourcetype>' : `<d:resourcetype/><d:getcontentlength>${file.size ?? 100}</d:getcontentlength><d:getetag>"${file.etag ?? 'e1'}"</d:getetag>`}
        </d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`;
    });

    return new Response(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${responses.join('')}</d:multistatus>`, { status: 207 });
  }) as unknown as typeof fetch;

  return { fetcher, calls };
}

const nfo = (code: string, title: string, actors: string[], genres: string[], studio?: string) => `<movie>
  <title>${title}</title><num>${code}</num><premiered>2021-01-0${actors.length}</premiered>
  ${actors.map((name) => `<actor><name>${name}</name></actor>`).join('')}
  ${genres.map((genre) => `<genre>${genre}</genre>`).join('')}
  ${studio ? `<studio>${studio}</studio>` : ''}
</movie>`;

describe('scanAccount', () => {
  let library: Library;
  let accountId: number;

  beforeEach(async () => {
    library = await Library.open(openNodeDriver());
    accountId = await library.saveAccount({ kind: 'webdav', name: 'NAS', baseUrl: 'https://nas.local/dav', username: 'u', roots: ['/影片'] });
  });

  /**
   * 扫一遍。startedAt 不传就取当前时间。
   */
  async function scan(files: Record<string, FakeFile>, startedAt?: number) {
    const dav = createFakeDav(files);
    const client = new DavClient('https://nas.local/dav', { username: 'u', password: 'p' }, dav.fetcher);
    const result = await scanAccount({
      accountId,
      roots: ['/影片'],
      client,
      library,
      startedAt,
      resolveUrl: (path) => (path.startsWith('http') ? path : buildUrl('https://nas.local/dav', path)),
    });

    return { result, calls: dav.calls };
  }

  const tree: Record<string, FakeFile> = {
    '/dav/影片/SSIS-001/SSIS-001-C.mp4': { size: 1000 },
    '/dav/影片/SSIS-001/SSIS-001-C.nfo': { content: nfo('SSIS-001', '标题一', ['演员甲', '演员乙'], ['剧情'], '厂商A') },
    '/dav/影片/SSIS-001/SSIS-001-C-poster.jpg': {},
    '/dav/影片/ABP-123/movie.nfo': { content: nfo('ABP-123', '标题二', ['演员甲'], ['剧情', '单体'], '厂商A') },
    '/dav/影片/ABP-123/abp123.mkv': {},
    '/dav/影片/ABP-123/poster.jpg': {},
    '/dav/影片/散片/FC2-PPV-1234567.mp4': {},
    '/dav/影片/散片/家庭录像.mp4': {},
    '/dav/影片/散片/SSIS-001-sample.mp4': {},
    '/dav/影片/ABP-123/extrafanart/fanart1.jpg': {},
  };

  it('建档、配对 NFO 与海报、记录修饰词', async () => {
    const { result } = await scan(tree);

    expect(result.added).toBe(3);
    expect(result.unmatched).toEqual(['/dav/影片/散片/家庭录像.mp4']);
    expect(result.errors).toEqual([]);

    const all = await library.listItems({ kind: 'all' });

    expect(all.map((item) => item.code)).toEqual(['ABP-123', 'FC2-PPV-1234567', 'SSIS-001']);

    const ssis = await library.getItem(all[2].id);

    expect(ssis?.title).toBe('标题一');
    expect(ssis?.posterUrl).toBe('https://nas.local/dav/%E5%BD%B1%E7%89%87/SSIS-001/SSIS-001-C-poster.jpg');
    expect(ssis?.actors.map((actor) => actor.name)).toEqual(['演员甲', '演员乙']);
    expect(ssis?.media[0].mods).toEqual(['中字']);

    const abp = await library.getItem(all[0].id);

    expect(abp?.posterUrl).toContain('/ABP-123/poster.jpg');
  });

  it('演员 / 标签 / 厂商分面按作品数排序', async () => {
    await scan(tree);

    const people = await library.listFacets('person');
    const tags = await library.listFacets('tag');
    const studios = await library.listFacets('studio');

    expect(people.map((facet) => [facet.name, facet.count])).toEqual([
      ['演员甲', 2],
      ['演员乙', 1],
    ]);
    expect(tags[0]).toMatchObject({ name: '剧情', count: 2 });
    expect(studios[0]).toMatchObject({ name: '厂商A', count: 2 });
    expect(studios[0].posterUrl).not.toBeNull();

    const byActor = await library.listItems({ kind: 'person', id: Number(people[0].id) });

    expect(byActor.map((item) => item.code).sort()).toEqual(['ABP-123', 'SSIS-001']);

    const byStudio = await library.listItems({ kind: 'studio', name: '厂商A' });

    expect(byStudio.map((item) => item.code).sort()).toEqual(['ABP-123', 'SSIS-001']);
    expect(await library.countFacets('studio')).toBe(1);
  });

  it('增量扫描跳过未变文件，消失的文件标记 missing 但保留收藏', async () => {
    await scan(tree);
    const [abp] = await library.listItems({ kind: 'search', text: 'abp' });

    await library.toggleFavorite(abp.id);

    const { result, calls } = await scan(tree);

    expect(result.added).toBe(0);
    expect(result.skipped).toBe(3);
    expect(calls.filter((call) => call.startsWith('GET'))).toEqual([]);

    const { '/dav/影片/ABP-123/abp123.mkv': _removed, ...rest } = tree;
    const second = await scan(rest);

    expect(second.result.missing).toBe(1);
    expect(await library.countItems({ kind: 'favorite' })).toBe(0);

    await scan(tree);

    expect(await library.countItems({ kind: 'favorite' })).toBe(1);
  });

  it('导入只填空字段，不覆盖已有值', async () => {
    await scan(tree);
    const changed: Record<string, FakeFile> = { ...tree, '/dav/影片/SSIS-001/SSIS-001-C.mp4': { size: 1000, etag: 'e2' } };

    changed['/dav/影片/SSIS-001/SSIS-001-C.nfo'] = { content: nfo('SSIS-001', '新标题', ['演员丙'], []) };
    await scan(changed);

    const [item] = await library.listItems({ kind: 'search', text: 'SSIS' });
    const detail = await library.getItem(item.id);

    expect(detail?.title).toBe('标题一');
    expect(detail?.actors.map((actor) => actor.name)).toContain('演员丙');
  });

  it('继续观看：有进度出现，看完消失', async () => {
    await scan(tree);
    const [item] = await library.listItems({ kind: 'search', text: 'SSIS' });
    const detail = await library.getItem(item.id);

    await library.saveProgress(item.id, detail!.media[0].id, 600, 7200);
    expect((await library.listItems({ kind: 'continue' })).map((card) => card.code)).toEqual(['SSIS-001']);

    await library.saveProgress(item.id, detail!.media[0].id, 7000, 7200);
    expect(await library.countItems({ kind: 'continue' })).toBe(0);
  });

  it('删除视频源清掉只属于它的作品', async () => {
    await scan(tree);
    await library.deleteAccount(accountId);

    expect(await library.countItems({ kind: 'all' })).toBe(0);
    expect(await library.listAccounts()).toEqual([]);
  });

  it('最近新增只包含本次扫描新增的作品', async () => {
    const first = await scan(tree, 1000);
    await library.setLastScan({ accountId, startedAt: 1000 });

    expect(first.result.added).toBe(3);
    expect(await library.countItems({ kind: 'lastScan' })).toBe(3);

    // 新来一部再扫：只有它算最近新增
    const bigger: Record<string, FakeFile> = { ...tree, '/dav/影片/NEW-001/NEW-001.mp4': {} };
    const second = await scan(bigger, 2000);
    await library.setLastScan({ accountId, startedAt: 2000 });

    expect(second.result.added).toBe(1);
    expect((await library.listItems({ kind: 'lastScan' })).map((item) => item.code)).toEqual(['NEW-001']);

    // 没有新增的一次扫描之后为空
    await scan(bigger, 3000);
    await library.setLastScan({ accountId, startedAt: 3000 });

    expect(await library.countItems({ kind: 'lastScan' })).toBe(0);
  });

  it('扫描结束时会记下这次扫描，中途取消也记', async () => {
    const dav = createFakeDav(tree);
    // 每个请求慢一点，才有机会扫到一半取消
    const slow = (async (input: string, init?: RequestInit) => {
      await new Promise((resolve) => setTimeout(resolve, 10));

      return dav.fetcher(input, init);
    }) as unknown as typeof fetch;
    const service = createService({ driver: openNodeDriver(), credentials: { load: async () => 'p', save: async () => undefined }, fetcher: slow });
    const id = await service.saveAccount({ kind: 'webdav', name: 'NAS', baseUrl: 'https://nas.local/dav', username: 'u', roots: ['/影片'] });

    // 完整扫一次
    await service.scanStart(id);
    await until(async () => (await service.scanPoll()).done);

    expect((await service.getLastScan())?.accountId).toBe(id);
    expect(await service.countItems({ kind: 'lastScan' })).toBe(3);

    // 扫到一半取消
    await service.scanStart(id);
    await until(async () => ((await service.scanPoll()).progress?.dirs ?? 0) >= 1);
    await service.scanCancel();
    await until(async () => (await service.scanPoll()).done);

    expect((await service.scanPoll()).error).toBe('扫描已取消');
    expect((await service.getLastScan())?.startedAt).toEqual(expect.any(Number));
  });
});

/**
 * 轮询直到条件成立，超时抛错。
 */
async function until(condition: () => Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    if (await condition()) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  throw new Error('等待超时');
}
