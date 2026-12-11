/**
 * WebDAV 扫描器：逐层列目录，找视频文件，按 Kodi 命名约定配对 NFO 与海报，写进本地库。
 *
 * 增量：etag（或大小 + 修改时间）没变的文件只刷新 seen_at，不重读 NFO。
 * 每处理一个目录让出一次事件循环，避免长时间占住 JS 线程。
 */
import { parseCode } from './code';
import type { Library } from './library';
import { parseNfo, type NfoData } from './nfo';
import type { DavClient, DavEntry } from './webdav';

export const VIDEO_EXTENSIONS = ['mp4', 'mkv', 'avi', 'wmv', 'mov', 'm4v', 'ts', 'm2ts', 'webm', 'flv', 'rmvb', 'iso'];
const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'];

export type ScanProgress = {
  dirs: number;
  files: number;
  added: number;
  updated: number;
  skipped: number;
  unmatched: string[];
  currentDir: string;
};

export type ScanResult = ScanProgress & { missing: number; errors: string[] };

export type ScanOptions = {
  accountId: number;
  roots: string[];
  client: DavClient;
  library: Library;
  /** 每处理完一个目录回调一次 */
  onProgress?: (progress: ScanProgress) => void;
  signal?: AbortSignal;
  /** 生成图片完整地址（含主机），扫描器只知道远端路径 */
  resolveUrl: (path: string) => string;
  /** 扫描开始时间，缺省取当前时间。调用方记下它，扫描结束后就能认出这一批新入库的作品 */
  startedAt?: number;
};

/**
 * 扫描一个视频源的全部根目录。
 */
export async function scanAccount(options: ScanOptions): Promise<ScanResult> {
  // 这一批新作品的 created_at 都会是它：「最近新增」靠这个认批次
  const startedAt = options.startedAt ?? Date.now();
  const known = await options.library.listKnownMedia(options.accountId);
  const progress: ScanProgress = { dirs: 0, files: 0, added: 0, updated: 0, skipped: 0, unmatched: [], currentDir: '' };
  const errors: string[] = [];
  const queue = options.roots.map((root) => normalizeRoot(root));
  const visited = new Set<string>();

  while (queue.length > 0) {
    const dir = queue.shift()!;

    // 用户取消
    if (options.signal?.aborted) {
      throw new DOMException('扫描已取消', 'AbortError');
    }

    // 根目录互相包含时避免重复
    if (visited.has(dir)) {
      continue;
    }

    visited.add(dir);
    progress.currentDir = dir;

    let entries: DavEntry[];

    try {
      entries = await options.client.listDir(dir);
    } catch (error) {
      // 单个目录失败不中断整次扫描
      errors.push(`${dir}: ${(error as Error).message}`);
      continue;
    }

    progress.dirs += 1;

    for (const entry of entries) {
      // 子目录入队；跳过隐藏目录与 Kodi 的 extrafanart 等附属目录
      if (entry.isDir) {
        if (!entry.name.startsWith('.') && !/^(extrafanart|extrathumbs|\.actors|@eaDir|#recycle)$/i.test(entry.name)) {
          queue.push(entry.path);
        }

        continue;
      }
    }

    await importDirectory(entries, options, known, progress, errors, startedAt);
    options.onProgress?.({ ...progress, unmatched: [...progress.unmatched] });
    await yieldToEventLoop();
  }

  const missing = errors.length === 0 ? await options.library.markMissing(options.accountId, startedAt) : 0;

  return { ...progress, missing, errors };
}

/**
 * 处理一个目录里的视频文件。
 */
async function importDirectory(
  entries: DavEntry[],
  options: ScanOptions,
  known: Map<string, { etag: string | null; size: number; modifiedAt: number | null }>,
  progress: ScanProgress,
  errors: string[],
  now: number,
): Promise<void> {
  const files = entries.filter((entry) => !entry.isDir);
  const videos = files.filter((entry) => VIDEO_EXTENSIONS.includes(extensionOf(entry.name)));
  const byName = new Map(files.map((entry) => [entry.name.toLowerCase(), entry]));
  // 目录里只有一部片时，movie.nfo / poster.jpg 这类通用名字归它
  const single = new Set(videos.map((video) => stemOf(video.name).replace(/[-_. ]?(cd|part|disc|pt)\d+$/i, ''))).size === 1;
  const dirName = entries[0]?.path.split('/').slice(-2, -1)[0] ?? '';
  // 额外剧照目录（片商发布包里常见），列一次给本目录所有视频复用
  const extras = await readExtrafanart(entries, options);

  for (const video of videos) {
    progress.files += 1;

    // 跳过样片
    if (/(^|[-_. ])sample([-_. ]|$)/i.test(stemOf(video.name))) {
      continue;
    }

    const previous = known.get(video.path);

    // 没变的文件只刷新时间戳，但剧照可能新增，仍要同步
    if (previous && isUnchanged(previous, video)) {
      await options.library.touchMedia(options.accountId, video.path, now);
      await options.library.syncExtras(
        options.accountId,
        video.path,
        extras.map((path) => options.resolveUrl(path)),
      );
      progress.skipped += 1;
      continue;
    }

    try {
      const nfoEntry = findCompanion(byName, video, ['nfo'], single ? ['movie'] : []);
      const nfo = nfoEntry ? await readNfo(options.client, nfoEntry.path) : null;
      const match = parseCode(nfo?.code ?? '') ?? parseCode(video.name) ?? (single ? parseCode(dirName) : null);

      // 识别不到番号：本期不建档，留给待确认
      if (!match) {
        progress.unmatched.push(video.path);
        continue;
      }

      const fileMatch = parseCode(video.name);
      const poster = findImage(byName, video, nfo?.poster ?? null, ['poster', 'cover', 'thumb'], single ? ['poster', 'folder', 'cover'] : []);
      const fanart = findImage(byName, video, nfo?.fanart ?? null, ['fanart', 'backdrop'], single ? ['fanart', 'backdrop'] : []);
      const result = await options.library.importMedia(
        {
          accountId: options.accountId,
          remotePath: video.path,
          size: video.size,
          etag: video.etag,
          modifiedAt: video.modifiedAt,
          code: match.code,
          part: fileMatch?.part ?? null,
          mods: fileMatch?.mods ?? match.mods,
          nfo,
          posterUrl: poster ? options.resolveUrl(poster) : null,
          fanartUrl: fanart ? options.resolveUrl(fanart) : null,
          extras: extras.map((path) => options.resolveUrl(path)),
        },
        now,
      );

      // 计数
      if (result.created) {
        progress.added += 1;
      } else {
        progress.updated += 1;
      }
    } catch (error) {
      errors.push(`${video.path}: ${(error as Error).message}`);
    }
  }
}

/**
 * 读 extrafanart/ 下的图片（按文件名排序）。没有这个目录就返回空数组。
 */
async function readExtrafanart(entries: DavEntry[], options: ScanOptions): Promise<string[]> {
  const folder = entries.find((entry) => entry.isDir && entry.name.toLowerCase() === 'extrafanart');

  // 没有该目录
  if (!folder) {
    return [];
  }

  try {
    const files = await options.client.listDir(folder.path);
    const images = files.filter((file) => !file.isDir && IMAGE_EXTENSIONS.includes(extensionOf(file.name)));

    return images.map((file) => file.path).sort();
  } catch {
    // 目录读不了不影响建档
    return [];
  }
}

/**
 * 比对 etag；服务器不给 etag 时退化成大小 + 修改时间。
 */
function isUnchanged(previous: { etag: string | null; size: number; modifiedAt: number | null }, entry: DavEntry): boolean {
  // 有 etag 就只认 etag
  if (previous.etag && entry.etag) {
    return previous.etag === entry.etag;
  }

  return previous.size === entry.size && previous.modifiedAt === entry.modifiedAt;
}

/**
 * 找同名附属文件：<视频名>.<ext>，单片目录再试通用名。
 */
function findCompanion(byName: Map<string, DavEntry>, video: DavEntry, extensions: string[], genericStems: string[]): DavEntry | null {
  const stem = stemOf(video.name).toLowerCase();
  const stems = [stem, stem.replace(/[-_. ]?(cd|part|disc|pt)\d+$/i, ''), ...genericStems];

  for (const candidate of stems) {
    for (const extension of extensions) {
      const hit = byName.get(`${candidate}.${extension}`);

      // 命中
      if (hit) {
        return hit;
      }
    }
  }

  return null;
}

/**
 * 找图片：NFO 指定的相对路径 → <视频名>-poster.jpg → 单片目录的 poster.jpg。
 * 返回远端路径，或 NFO 里的完整 http 地址。
 */
function findImage(
  byName: Map<string, DavEntry>,
  video: DavEntry,
  fromNfo: string | null,
  suffixes: string[],
  genericStems: string[],
): string | null {
  // NFO 里是完整地址
  if (fromNfo && /^https?:\/\//i.test(fromNfo)) {
    return fromNfo;
  }

  // NFO 里是同目录的相对文件名
  if (fromNfo) {
    const hit = byName.get(fromNfo.split(/[\\/]/).pop()!.toLowerCase());

    if (hit) {
      return hit.path;
    }
  }

  const stem = stemOf(video.name).toLowerCase();
  const base = stem.replace(/[-_. ]?(cd|part|disc|pt)\d+$/i, '');
  const stems = [...new Set([stem, base])].flatMap((name) => suffixes.map((suffix) => `${name}-${suffix}`));

  for (const candidate of [...stems, ...genericStems]) {
    for (const extension of IMAGE_EXTENSIONS) {
      const hit = byName.get(`${candidate}.${extension}`);

      // 命中
      if (hit) {
        return hit.path;
      }
    }
  }

  return null;
}

/**
 * 读 NFO；读失败或解析失败都当作没有 NFO。
 */
async function readNfo(client: DavClient, path: string): Promise<NfoData | null> {
  try {
    return parseNfo(await client.readText(path));
  } catch {
    // NFO 读不到不影响建档
    return null;
  }
}

function extensionOf(name: string): string {
  const index = name.lastIndexOf('.');

  return index < 0 ? '' : name.slice(index + 1).toLowerCase();
}

function stemOf(name: string): string {
  const index = name.lastIndexOf('.');

  return index < 0 ? name : name.slice(0, index);
}

function normalizeRoot(root: string): string {
  const trimmed = root.trim() || '/';
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;

  return withSlash.replace(/\/+$/, '') || '/';
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
