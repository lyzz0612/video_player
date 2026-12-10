/**
 * WebDAV 最小客户端：PROPFIND Depth:1 列目录、GET 读文本、拼带鉴权的播放地址。
 * 只用 fetch，React Native 与 Node 都能直接跑。
 */
import { XMLParser } from 'fast-xml-parser';

export type DavEntry = {
  /** 解码后的绝对路径（以 / 开头，不含主机） */
  path: string;
  name: string;
  isDir: boolean;
  size: number;
  etag: string | null;
  modifiedAt: number | null;
};

export type DavAuth = { username: string; password: string };

const PROPFIND_BODY = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:"><d:prop>
<d:resourcetype/><d:getcontentlength/><d:getetag/><d:getlastmodified/>
</d:prop></d:propfind>`;

const parser = new XMLParser({
  ignoreAttributes: true,
  removeNSPrefix: true,
  parseTagValue: false,
  isArray: (name) => name === 'response' || name === 'propstat',
});

/**
 * 组 Basic 认证头。btoa 只认 Latin-1，先转 UTF-8 字节。
 */
export function createAuthHeader(auth: DavAuth | null): Record<string, string> {
  // 匿名访问
  if (!auth || (!auth.username && !auth.password)) {
    return {};
  }

  const bytes = new TextEncoder().encode(`${auth.username}:${auth.password}`);
  let binary = '';

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return { Authorization: `Basic ${btoa(binary)}` };
}

/**
 * 把站点根地址与路径拼成完整 URL，逐段编码路径（保留 /）。
 */
export function buildUrl(baseUrl: string, path: string): string {
  const base = new URL(baseUrl);
  const basePath = base.pathname.replace(/\/+$/, '');
  const relative = path.startsWith(basePath) && basePath !== '' ? path.slice(basePath.length) : path;
  const encoded = relative
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');

  return `${base.origin}${basePath}${encoded.startsWith('/') ? '' : '/'}${encoded}`;
}

/**
 * 解析 PROPFIND multistatus 响应。第一个条目是被列的目录自己，由调用方按路径过滤。
 */
export function parsePropfind(xml: string): DavEntry[] {
  const doc = parser.parse(xml) as { multistatus?: { response?: unknown[] } };
  const responses = doc.multistatus?.response ?? [];
  const entries: DavEntry[] = [];

  for (const raw of responses) {
    const response = raw as { href?: string; propstat?: { prop?: Record<string, unknown>; status?: string }[] };
    const okStat = response.propstat?.find((stat) => !stat.status || stat.status.includes(' 200')) ?? response.propstat?.[0];
    const prop = okStat?.prop ?? {};
    const href = String(response.href ?? '');

    // 没有 href 的异常条目
    if (!href) {
      continue;
    }

    const path = decodeHref(href);
    const isDir = prop.resourcetype != null && typeof prop.resourcetype === 'object' && 'collection' in (prop.resourcetype as object);
    const modified = prop.getlastmodified ? Date.parse(String(prop.getlastmodified)) : Number.NaN;

    entries.push({
      path: isDir ? path.replace(/\/+$/, '') || '/' : path,
      name: decodeURIComponent(path.replace(/\/+$/, '').split('/').pop() ?? ''),
      isDir,
      size: Number(prop.getcontentlength ?? 0) || 0,
      etag: prop.getetag ? String(prop.getetag).replace(/^W\//, '').replace(/"/g, '') : null,
      modifiedAt: Number.isFinite(modified) ? modified : null,
    });
  }

  return entries;
}

/**
 * href 可能是完整 URL 或绝对路径；统一成解码后的路径。
 */
function decodeHref(href: string): string {
  let pathname = href;

  // 完整 URL
  if (/^https?:\/\//i.test(href)) {
    pathname = new URL(href).pathname;
  }

  try {
    return pathname
      .split('/')
      .map((segment) => decodeURIComponent(segment))
      .join('/');
  } catch {
    // 非法转义，原样返回
    return pathname;
  }
}

export class DavClient {
  private readonly fetcher: typeof fetch;

  constructor(
    private readonly baseUrl: string,
    private readonly auth: DavAuth | null,
    fetcher?: typeof fetch,
  ) {
    // 浏览器里 fetch 脱离 globalThis 调用会报 Illegal invocation，这里包一层
    this.fetcher = fetcher ?? ((input, init) => globalThis.fetch(input, init));
  }

  /**
   * 列出目录的直接子项（不含目录自身）。
   */
  async listDir(path: string): Promise<DavEntry[]> {
    const url = buildUrl(this.baseUrl, path.endsWith('/') ? path : `${path}/`);
    const response = await this.fetcher(url, {
      method: 'PROPFIND',
      headers: { ...createAuthHeader(this.auth), Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
      body: PROPFIND_BODY,
    });

    // 207 Multi-Status 是正常响应
    if (response.status !== 207 && !response.ok) {
      throw new DavError(response.status, `PROPFIND ${path} 失败：HTTP ${response.status}`);
    }

    const self = normalizeDirPath(new URL(url).pathname);
    const entries = parsePropfind(await response.text());

    return entries.filter((entry) => normalizeDirPath(encodePath(entry.path)) !== self && entry.path !== decodeHref(self));
  }

  /**
   * 读取文本文件（NFO）。
   */
  async readText(path: string): Promise<string> {
    const response = await this.fetcher(buildUrl(this.baseUrl, path), { headers: createAuthHeader(this.auth) });

    // 读取失败
    if (!response.ok) {
      throw new DavError(response.status, `GET ${path} 失败：HTTP ${response.status}`);
    }

    return response.text();
  }

  /**
   * 测试连接：列一次根目录。
   */
  async testConnection(path = '/'): Promise<number> {
    const entries = await this.listDir(path);

    return entries.length;
  }

  /**
   * 生成媒体地址与请求头，交给播放器或图片组件。
   */
  createSource(path: string): { uri: string; headers: Record<string, string> } {
    return { uri: buildUrl(this.baseUrl, path), headers: createAuthHeader(this.auth) };
  }
}

export class DavError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * 目录路径统一去掉结尾斜杠，用于比较。
 */
function normalizeDirPath(path: string): string {
  return path.replace(/\/+$/, '') || '/';
}

/**
 * 逐段编码路径，用于与原始 URL 路径比较。
 */
function encodePath(path: string): string {
  return path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}
