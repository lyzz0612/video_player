/**
 * 播放器命令。expo-video 的 VideoPlayer 用属性赋值控制（currentTime / playbackRate / volume），
 * 集中在这里，页面组件只调用函数，不直接改 hook 返回的对象。
 */
import type { VideoPlayer } from 'expo-video';

/**
 * 跳到指定秒数，限制在 [0, 时长]。返回实际目标。
 */
export function seekPlayer(player: VideoPlayer, seconds: number): number {
  // 时长可能还没读到或为流式的 Infinity
  const duration = Number.isFinite(player.duration) && player.duration > 0 ? player.duration : Number.MAX_SAFE_INTEGER;
  // 非有限值（NaN / Infinity）直接忽略：Web 的 <video> 收到会抛 TypeError
  const target = Number.isFinite(seconds) ? Math.max(0, Math.min(duration, seconds)) : player.currentTime;

  // 目标与当前位置相差极小就不动，避免无谓的重新缓冲
  if (Math.abs(target - player.currentTime) < 0.05) {
    return player.currentTime;
  }

  player.currentTime = target;

  return target;
}

/**
 * 设置倍速（保持音调）。
 */
export function setPlayerRate(player: VideoPlayer, rate: number): void {
  player.preservesPitch = true;
  player.playbackRate = rate;
}

/**
 * 设置音量（0–1）。
 */
export function setPlayerVolume(player: VideoPlayer, volume: number): void {
  player.volume = Math.max(0, Math.min(1, volume));
}

/**
 * 有限的时长，未知时为 0。
 */
export function readDuration(player: VideoPlayer): number {
  return Number.isFinite(player.duration) ? player.duration : 0;
}
