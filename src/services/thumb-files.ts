/**
 * 打点截图的文件约定。不依赖任何 Expo 模块：取帧的一端、接口层和单元测试都要用。
 */

/** 截图目录，在应用的持久目录下 */
export const MARKS_DIR = 'marks';

/** 截图宽度上限（像素）。详情页的卡只有一百多 dp 宽，480 足够清晰 */
export const THUMB_MAX_WIDTH = 480;

/** 截图压缩质量（0–1） */
export const THUMB_QUALITY = 0.8;

/**
 * 截图文件名。用打点编号，天然唯一。
 */
export function thumbFileName(bookmarkId: number): string {
  return `${bookmarkId}.jpg`;
}

/**
 * 算出该删的孤儿截图：目录里有、库里已经没有打点引用的文件。
 */
export function orphanThumbs(existing: string[], referenced: string[]): string[] {
  const keep = new Set(referenced);

  return existing.filter((name) => !keep.has(name));
}
