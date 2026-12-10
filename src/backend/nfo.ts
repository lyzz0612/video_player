/**
 * Kodi NFO 解析：只取本地库需要的字段，字段名照 Kodi movie NFO 规范。
 * https://kodi.wiki/view/NFO_files/Movies
 */
import { XMLParser } from 'fast-xml-parser';

export type NfoActor = { name: string; role: string | null; thumb: string | null; order: number };

export type NfoData = {
  title: string | null;
  originalTitle: string | null;
  /** NFO 自带的番号（num / uniqueid / id），优先于文件名识别 */
  code: string | null;
  plot: string | null;
  releaseDate: string | null;
  runtimeMin: number | null;
  studio: string | null;
  rating: number | null;
  actors: NfoActor[];
  directors: string[];
  genres: string[];
  tags: string[];
  /** 合集：Kodi 的 <set><name>…</name></set>，旧格式是 <set>文本</set> */
  sets: string[];
  poster: string | null;
  fanart: string | null;
};

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  textNodeName: '#text',
  trimValues: true,
  parseTagValue: false,
  isArray: (name) => ['actor', 'genre', 'tag', 'director', 'set', 'uniqueid', 'thumb', 'studio'].includes(name),
});

/**
 * 解析 NFO 文本；根节点不是 movie / episodedetails / video 时返回 null。
 */
export function parseNfo(xml: string): NfoData | null {
  let doc: Record<string, unknown>;

  try {
    doc = parser.parse(xml);
  } catch {
    // XML 损坏
    return null;
  }

  const root = (doc.movie ?? doc.episodedetails ?? doc.video) as Record<string, unknown> | undefined;

  // 不是影片类 NFO
  if (!root || typeof root !== 'object') {
    return null;
  }

  return {
    title: readText(root.title),
    originalTitle: readText(root.originaltitle),
    code: readCode(root),
    plot: readText(root.plot) ?? readText(root.outline),
    releaseDate: readDate(root),
    runtimeMin: readNumber(root.runtime),
    studio: readList(root.studio)[0] ?? readText(root.maker),
    rating: readNumber(root.rating),
    actors: readActors(root.actor),
    directors: readList(root.director),
    genres: readList(root.genre),
    tags: readList(root.tag),
    sets: readSets(root.set),
    poster: readArt(root, 'poster'),
    fanart: readArt(root, 'fanart'),
  };
}

/**
 * 取节点的文本；对象节点取 #text。空串视为缺失。
 */
function readText(node: unknown): string | null {
  // 数组取第一个
  if (Array.isArray(node)) {
    return readText(node[0]);
  }

  // 带属性的节点
  if (node && typeof node === 'object') {
    return readText((node as Record<string, unknown>)['#text']);
  }

  // 文本或数字
  if (typeof node === 'string' || typeof node === 'number') {
    const text = String(node).trim();

    return text === '' ? null : text;
  }

  return null;
}

/**
 * 取一组文本，去空去重。
 */
function readList(node: unknown): string[] {
  const items = Array.isArray(node) ? node : node == null ? [] : [node];
  const values = items.map(readText).filter((value): value is string => value !== null);

  return [...new Set(values)];
}

/**
 * 取数字，非法值返回 null。
 */
function readNumber(node: unknown): number | null {
  const text = readText(node);
  const value = text === null ? Number.NaN : Number.parseFloat(text);

  return Number.isFinite(value) ? value : null;
}

/**
 * 番号来源顺序：<num>（刮削器常用）→ type=num 的 uniqueid → <id>。
 */
function readCode(root: Record<string, unknown>): string | null {
  const num = readText(root.num);

  // 显式番号字段
  if (num) {
    return num;
  }

  const ids = Array.isArray(root.uniqueid) ? (root.uniqueid as Record<string, unknown>[]) : [];
  const typed = ids.find((id) => typeof id === 'object' && ['num', 'javdb', 'dmm'].includes(String(id['@type'])));

  // uniqueid 里的番号
  if (typed) {
    return readText(typed);
  }

  return readText(root.id);
}

/**
 * 发行日期：premiered → releasedate → release → year。
 */
function readDate(root: Record<string, unknown>): string | null {
  const date = readText(root.premiered) ?? readText(root.releasedate) ?? readText(root.release);

  // 有完整日期
  if (date) {
    return date;
  }

  const year = readText(root.year);

  return year ? `${year}-01-01` : null;
}

/**
 * 演员列表，保留 NFO 里的顺序。
 */
function readActors(node: unknown): NfoActor[] {
  const items = Array.isArray(node) ? node : [];
  const actors: NfoActor[] = [];

  for (const [index, item] of items.entries()) {
    const actor = item as Record<string, unknown>;
    const name = readText(actor?.name) ?? readText(actor);

    // 没名字的演员节点
    if (!name) {
      continue;
    }

    actors.push({
      name,
      role: readText(actor?.role),
      thumb: readText(actor?.thumb),
      order: readNumber(actor?.order) ?? index,
    });
  }

  return actors;
}

/**
 * 合集：新格式 <set><name/></set>，旧格式 <set>文本</set>。
 */
function readSets(node: unknown): string[] {
  const items = Array.isArray(node) ? node : [];
  const names = items.map((item) => {
    // 新格式
    if (item && typeof item === 'object' && 'name' in item) {
      return readText((item as Record<string, unknown>).name);
    }

    return readText(item);
  });

  return [...new Set(names.filter((name): name is string => name !== null))];
}

/**
 * 图片：<thumb aspect="poster"> / <fanart><thumb/></fanart> / <cover>。
 */
function readArt(root: Record<string, unknown>, kind: 'poster' | 'fanart'): string | null {
  // 背景图
  if (kind === 'fanart') {
    const fanart = root.fanart as Record<string, unknown> | undefined;

    return readText(fanart?.thumb) ?? readText(root.fanart);
  }

  const thumbs = Array.isArray(root.thumb) ? (root.thumb as unknown[]) : [];
  const poster = thumbs.find((thumb) => typeof thumb === 'object' && (thumb as Record<string, unknown>)['@aspect'] === 'poster');

  return readText(poster) ?? readText(thumbs[0]) ?? readText(root.cover);
}
