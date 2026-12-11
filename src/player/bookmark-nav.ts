/**
 * 播放页在打点之间跳转：找当前位置的上一个 / 下一个打点。纯函数，不依赖播放器。
 */

/**
 * 「上一个」的余量（秒）。刚跳到某个打点、又往下播了一两秒时，再按「上一个」应该去更早那个，
 * 不能一直跳回原地。
 */
export const PREVIOUS_SLACK_SEC = 2;

/** 「下一个」的余量（秒）。正好停在打点上时，下一个是后面那个，不是它自己 */
const NEXT_SLACK_SEC = 0.5;

/**
 * 当前位置之前最近的打点时间；没有返回 null。
 */
export function previousMark(positions: number[], current: number): number | null {
  let best: number | null = null;

  for (const position of positions) {
    // 只看足够靠前的，取其中最晚的
    if (position < current - PREVIOUS_SLACK_SEC && (best == null || position > best)) {
      best = position;
    }
  }

  return best;
}

/**
 * 当前位置之后最近的打点时间；没有返回 null。
 */
export function nextMark(positions: number[], current: number): number | null {
  let best: number | null = null;

  for (const position of positions) {
    // 只看在后面的，取其中最早的
    if (position > current + NEXT_SLACK_SEC && (best == null || position < best)) {
      best = position;
    }
  }

  return best;
}
