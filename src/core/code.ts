/**
 * 番号识别：从文件名、目录名或 NFO 字段里提取作品番号。
 *
 * 归一化只影响 key；修饰词（中字 / 无码 / 4K …）和分段号单独返回，
 * 由调用方挂到媒体文件上，不参与作品身份。
 */

export type CodeMatch = {
  /** 归一化后的番号，例如 SSIS-001、FC2-PPV-1234567、010120-001 */
  code: string;
  /** 文件名里识别到的修饰词，例如 ["中字", "4K"] */
  mods: string[];
  /** 分段号（CD1 / PART2），没有时为 null */
  part: number | null;
  /** high：形态明确；low：只有无分隔的字母数字串，可能误判 */
  confidence: 'high' | 'low';
};

// 形似番号、实际是编码或画质标记的字母前缀
const NOISE_PREFIXES = new Set([
  'FHD', 'HD', 'SD', 'UHD', 'QHD', 'MP', 'AVC', 'HEVC', 'AAC', 'AC', 'DTS', 'WEB', 'BD', 'DVD',
  'HDR', 'SDR', 'PART', 'CD', 'DISC', 'DISK', 'REMUX', 'BLURAY', 'DL', 'RIP', 'FPS', 'KBPS',
  'MBPS', 'BIT', 'CH', 'PPV', 'TS', 'MKV', 'AVI', 'WMV', 'MOV', 'FLV', 'RMVB', 'VOL', 'EP',
  'SE', 'NO', 'AV', 'JAV', 'XXX', 'COM', 'NET', 'WWW',
]);

const DOMAIN_PATTERN = /[A-Z0-9-]+\.(?:COM|NET|CC|TV|XYZ|ME|ORG|TOP|INFO|VIP|CLUB|LA|CN|IO|SITE|LIVE|FUN)\b@?/g;
const EXTENSION_PATTERN = /\.(?:MP4|MKV|AVI|WMV|MOV|M4V|TS|M2TS|WEBM|FLV|RMVB|ISO|NFO|JPG|JPEG|PNG|WEBP)$/;

/**
 * 统一全角半角、大小写，并去掉扩展名与站点水印，供后续正则匹配。
 */
export function normalizeName(raw: string): string {
  let text = raw.normalize('NFKC').toUpperCase().trim();
  text = text.replace(EXTENSION_PATTERN, '');
  text = text.replace(DOMAIN_PATTERN, ' ');

  return text;
}

/**
 * 从任意名字里识别番号；识别不到返回 null。
 */
export function parseCode(raw: string): CodeMatch | null {
  const text = normalizeName(raw);
  const found = findCode(text);

  // 没有任何候选
  if (!found) {
    return null;
  }

  const tail = text.slice(found.end);

  return {
    code: found.code,
    mods: detectMods(text, tail),
    part: detectPart(tail),
    confidence: found.confidence,
  };
}

type FoundCode = { code: string; end: number; confidence: 'high' | 'low' };

/**
 * 按特殊形态优先、通用字母数字形态兜底的顺序找第一个番号。
 */
function findCode(text: string): FoundCode | null {
  const fc2 = /FC2[-_ ]*(?:PPV[-_ ]*)?(\d{5,8})(?!\d)/.exec(text);

  // FC2 系：统一写成 FC2-PPV-数字
  if (fc2) {
    return { code: `FC2-PPV-${fc2[1]}`, end: fc2.index + fc2[0].length, confidence: 'high' };
  }

  const heyzo = /HEYZO[-_ ]*(\d{4})(?!\d)/.exec(text);

  // HEYZO 系
  if (heyzo) {
    return { code: `HEYZO-${heyzo[1]}`, end: heyzo.index + heyzo[0].length, confidence: 'high' };
  }

  const dated = /(?<![\dA-Z])(\d{6})([-_])(\d{2,3})(?!\d)/.exec(text);

  // 日期码（加勒比、一本道等），保留原分隔符：两家站点的分隔符各自固定
  if (dated) {
    return { code: `${dated[1]}${dated[2]}${dated[3]}`, end: dated.index + dated[0].length, confidence: 'high' };
  }

  const general = /(?<![A-Z0-9])(\d{2,4})?([A-Z]{2,8})([-_ ]?)(\d{2,6})(?![\dA-Z])/g;

  for (const match of text.matchAll(general)) {
    const [whole, digitPrefix = '', letters, separator, digits] = match;

    // 画质、编码一类的噪声前缀
    if (NOISE_PREFIXES.has(letters)) {
      continue;
    }

    // 1080 / 2160 这类分辨率数字不算番号
    if (!separator && /^(?:720|1080|1440|2160|4320)$/.test(digits)) {
      continue;
    }

    return {
      code: `${digitPrefix}${letters}-${normalizeDigits(digits)}`,
      end: (match.index ?? 0) + whole.length,
      confidence: separator || letters.length >= 3 ? 'high' : 'low',
    };
  }

  return null;
}

/**
 * DMM 内容 ID 的五位补零写法（ssis00123）还原成 123；不足三位补到三位。
 */
function normalizeDigits(digits: string): string {
  let value = digits;

  // ssis00123 → 123
  if (value.length >= 5 && value.startsWith('00')) {
    value = value.replace(/^0+/, '');
  }

  return value.padStart(3, '0');
}

/**
 * 识别修饰词：番号紧跟的 -C / -UC / -U 后缀，以及全名里的关键字。
 */
function detectMods(text: string, tail: string): string[] {
  const mods = new Set<string>();
  const suffix = /^[-_ ]?(UC|CH|C|U)(?![A-Z0-9])/.exec(tail);

  // 紧跟番号的后缀
  if (suffix) {
    const flag = suffix[1];

    // UC = 无码 + 中字
    if (flag === 'UC') {
      mods.add('无码');
      mods.add('中字');
    } else if (flag === 'U') {
      mods.add('无码');
    } else {
      mods.add('中字');
    }
  }

  // 中文字幕关键字
  if (/中文字幕|中字|字幕|CHINESE/.test(text)) {
    mods.add('中字');
  }

  // 无码 / 破解关键字
  if (/无码|無碼|破解|UNCENSORED/.test(text)) {
    mods.add('无码');
  }

  // 流出版
  if (/流出|LEAK/.test(text)) {
    mods.add('流出');
  }

  // 4K 分辨率
  if (/(?<![A-Z0-9])(?:4K|2160P|UHD)(?![A-Z0-9])/.test(text)) {
    mods.add('4K');
  }

  return [...mods];
}

/**
 * 识别分段号：CD1、PART2、DISC-3，以及番号后紧跟的 -A / -B。
 */
function detectPart(tail: string): number | null {
  const numbered = /(?:CD|PART|DISC|PT)[-_ ]?(\d{1,2})(?!\d)/.exec(tail);

  // 带关键字的分段
  if (numbered) {
    return Number(numbered[1]);
  }

  const lettered = /^[-_]([ABDE])(?![A-Z0-9])/.exec(tail);

  // SSIS-001-A 这类字母分段；-C 约定表示中字，不当作第三段
  if (lettered) {
    return lettered[1].charCodeAt(0) - 64;
  }

  return null;
}
