/**
 * 取帧落盘：从片源的指定时刻取一帧，写成 JPEG 存进应用的持久目录，再把文件名回填给打点。
 *
 * 两条入口共用一条落盘路径：
 *   - 播放页：拿正在播放的播放器取帧
 *   - 详情页重试：建一个不挂画面的临时播放器，取完就释放
 *
 * 同一时间只允许一个取帧。它另开一路网络连接，会和播放抢 NAS 带宽，并行没有好处。
 * 浏览器没有取帧能力：入口不显示，调到也只返回「未取」，不算失败。
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Directory, File, Paths } from 'expo-file-system';
import { createVideoPlayer, type VideoPlayer } from 'expo-video';
import { Platform } from 'react-native';

import { api, notifyLibraryChanged } from '@/api/client';
import type { Bookmark } from '@/api/library-api';
import { MARKS_DIR, THUMB_MAX_WIDTH, THUMB_QUALITY, thumbFileName } from '@/services/thumb-files';

/** 点打点卡起播时往回退的秒数：留出反应时间，也让人看清是怎么走到这一刻的 */
export const MARK_LEAD_IN_SEC = 10;

/** 取帧结果。skipped 是平台不支持、没取；failed 带上原因，界面直接拿去提示 */
export type CaptureOutcome = { status: 'ok' } | { status: 'skipped' } | { status: 'busy' } | { status: 'failed'; reason: string };

/** 取帧只需要打点的这三项 */
type Target = Pick<Bookmark, 'id' | 'mediaId' | 'positionSec'>;

/** 正在进行的那次取帧，null 表示空闲 */
let inflight: Promise<void> | null = null;

/**
 * 播放页用：从正在播放的播放器取帧。取帧另开一路连接，不打断播放。
 */
export function captureWithPlayer(player: VideoPlayer, target: Target): Promise<CaptureOutcome> {
  // 浏览器没有取帧能力：当成没取到图，不报失败
  if (Platform.OS === 'web') {
    return Promise.resolve({ status: 'skipped' });
  }

  return exclusively(() => storeFrame(player, target));
}

/**
 * 详情页重试用：没有播放器就建一个临时的，取完释放。
 */
export function recapture(target: Target): Promise<CaptureOutcome> {
  // 浏览器没有取帧能力
  if (Platform.OS === 'web') {
    return Promise.resolve({ status: 'skipped' });
  }

  return exclusively(async () => {
    const source = await api.resolveMedia(target.mediaId);

    // 片源或视频源已不存在
    if (!source) {
      throw new Error('片源已不存在');
    }

    // 不挂画面也能取帧：取帧只读播放器持有的片源，不依赖播放状态
    const player = createVideoPlayer({ uri: source.uri, headers: source.headers });

    try {
      await storeFrame(player, target);
    } finally {
      // 临时播放器用完必须释放
      player.release();
    }
  });
}

/**
 * 截图的可渲染地址。没有截图、或平台不支持取帧时为 null。
 */
export function thumbUri(fileName: string | null): string | null {
  // 没有截图，或者浏览器（永远不会有截图文件）
  if (!fileName || Platform.OS === 'web') {
    return null;
  }

  return new File(Paths.document, MARKS_DIR, fileName).uri;
}

/**
 * 同一时间只跑一个取帧。失败不往外抛，换成带原因的结果交给界面提示。
 */
async function exclusively(job: () => Promise<void>): Promise<CaptureOutcome> {
  // 已有一个取帧在进行
  if (inflight) {
    return { status: 'busy' };
  }

  inflight = job();

  try {
    await inflight;

    return { status: 'ok' };
  } catch (error) {
    return { status: 'failed', reason: error instanceof Error ? error.message : String(error) };
  } finally {
    inflight = null;
  }
}

/**
 * 取一帧 → 写成 JPEG → 挪进持久目录 → 回填文件名。
 */
async function storeFrame(player: VideoPlayer, target: Target): Promise<void> {
  const [frame] = await player.generateThumbnailsAsync([target.positionSec], { maxWidth: THUMB_MAX_WIDTH });
  const rendered = await ImageManipulator.manipulate(frame).renderAsync();
  // saveAsync 写的是 cache 目录，系统可以清，必须再挪一步
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: THUMB_QUALITY });
  const dir = new Directory(Paths.document, MARKS_DIR);

  // 第一次打点时目录还不存在
  if (!dir.exists) {
    dir.create({ idempotent: true });
  }

  const file = new File(dir, thumbFileName(target.id));

  // 上一次失败留下的半截文件
  if (file.exists) {
    file.delete();
  }

  await new File(saved.uri).move(file);
  await api.setBookmarkThumb(target.id, file.name);
  notifyLibraryChanged();
}
