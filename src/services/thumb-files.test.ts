import { describe, expect, it } from 'vitest';

import { orphanThumbs, thumbFileName } from './thumb-files';

describe('thumbFileName', () => {
  it('用打点编号命名', () => {
    expect(thumbFileName(12)).toBe('12.jpg');
  });
});

describe('orphanThumbs', () => {
  it('留下库里引用的，列出没人引用的', () => {
    expect(orphanThumbs(['1.jpg', '2.jpg', '3.jpg'], ['1.jpg', '3.jpg'])).toEqual(['2.jpg']);
  });

  it('库里引用的文件不在目录里时不出错', () => {
    expect(orphanThumbs([], ['9.jpg'])).toEqual([]);
  });

  it('全部没人引用时全部列出', () => {
    expect(orphanThumbs(['1.jpg', '2.jpg'], [])).toEqual(['1.jpg', '2.jpg']);
  });
});
