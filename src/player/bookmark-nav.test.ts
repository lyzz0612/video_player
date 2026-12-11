import { describe, expect, it } from 'vitest';

import { nextMark, PREVIOUS_SLACK_SEC, previousMark } from './bookmark-nav';

// 乱序给，函数不应依赖顺序
const marks = [600, 100, 300];

describe('nextMark', () => {
  it('取当前之后最近的那个', () => {
    expect(nextMark(marks, 150)).toBe(300);
  });

  it('正好停在打点上时去下一个', () => {
    expect(nextMark(marks, 300)).toBe(600);
  });

  it('后面没有了返回 null', () => {
    expect(nextMark(marks, 600)).toBeNull();
    expect(nextMark([], 0)).toBeNull();
  });
});

describe('previousMark', () => {
  it('取当前之前最近的那个', () => {
    expect(previousMark(marks, 450)).toBe(300);
  });

  it('刚跳到打点、又播了一会儿，仍然去更早那个', () => {
    expect(previousMark(marks, 300 + PREVIOUS_SLACK_SEC - 0.5)).toBe(100);
  });

  it('离开打点超过余量后，上一个就是它', () => {
    expect(previousMark(marks, 300 + PREVIOUS_SLACK_SEC + 0.5)).toBe(300);
  });

  it('前面没有了返回 null', () => {
    expect(previousMark(marks, 101)).toBeNull();
    expect(previousMark([], 1000)).toBeNull();
  });
});
