import { describe, expect, it } from 'vitest';

import { buildUrl, createAuthHeader, DavClient, parsePropfind } from './webdav';

const MULTISTATUS = `<?xml version="1.0" encoding="utf-8"?>
<D:multistatus xmlns:D="DAV:">
  <D:response>
    <D:href>/dav/%E5%BD%B1%E7%89%87/</D:href>
    <D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat>
  </D:response>
  <D:response>
    <D:href>/dav/%E5%BD%B1%E7%89%87/SSIS-001/</D:href>
    <D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype><D:getlastmodified>Fri, 19 Feb 2021 10:00:00 GMT</D:getlastmodified></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat>
  </D:response>
  <D:response>
    <D:href>https://nas.local/dav/%E5%BD%B1%E7%89%87/SSIS-002%20%E4%B8%AD%E5%AD%97.mp4</D:href>
    <D:propstat><D:prop><D:resourcetype/><D:getcontentlength>1048576</D:getcontentlength><D:getetag>W/"abc"</D:getetag></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat>
  </D:response>
</D:multistatus>`;

describe('parsePropfind', () => {
  it('解析目录与文件、解码中文路径、去掉弱 etag 前缀', () => {
    const entries = parsePropfind(MULTISTATUS);

    expect(entries).toHaveLength(3);
    expect(entries[1]).toMatchObject({ path: '/dav/影片/SSIS-001', name: 'SSIS-001', isDir: true });
    expect(entries[2]).toMatchObject({
      path: '/dav/影片/SSIS-002 中字.mp4',
      name: 'SSIS-002 中字.mp4',
      isDir: false,
      size: 1048576,
      etag: 'abc',
    });
  });
});

describe('DavClient.listDir', () => {
  it('发送 PROPFIND Depth:1 并去掉目录自身', async () => {
    let captured: { url: string; init?: RequestInit } | null = null;
    const fakeFetch = (async (url: string, init?: RequestInit) => {
      captured = { url, init };

      return new Response(MULTISTATUS, { status: 207 });
    }) as unknown as typeof fetch;

    const client = new DavClient('https://nas.local/dav', { username: '用户', password: 'p' }, fakeFetch);
    const entries = await client.listDir('/dav/影片');

    expect(captured!.url).toBe('https://nas.local/dav/%E5%BD%B1%E7%89%87/');
    expect(captured!.init?.method).toBe('PROPFIND');
    expect((captured!.init?.headers as Record<string, string>).Depth).toBe('1');
    expect(entries.map((entry) => entry.name)).toEqual(['SSIS-001', 'SSIS-002 中字.mp4']);
  });
});

describe('helpers', () => {
  it('buildUrl 不重复拼接根路径', () => {
    expect(buildUrl('https://h/dav/', '/dav/a b.mp4')).toBe('https://h/dav/a%20b.mp4');
    expect(buildUrl('https://h/dav', '/a.mp4')).toBe('https://h/dav/a.mp4');
  });

  it('Basic 认证支持中文用户名', () => {
    expect(createAuthHeader({ username: '用户', password: 'p' }).Authorization).toBe(
      `Basic ${Buffer.from('用户:p').toString('base64')}`,
    );
    expect(createAuthHeader(null)).toEqual({});
  });
});
