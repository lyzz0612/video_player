/**
 * 起一次扫描并把进度广播给订阅者。APK 内是本进程扫描，浏览器版是服务端扫描 + 轮询。
 */
import { api, notifyLibraryChanged, publishScanState } from './client';

const EMPTY = { dirs: 0, files: 0, added: 0, updated: 0, skipped: 0, unmatched: [] as string[], currentDir: '' };

/**
 * 跑一次扫描；失败时错误已经写进视频源的 lastError。
 */
export async function runScan(accountId: number): Promise<void> {
  publishScanState({ accountId, progress: { ...EMPTY } });

  try {
    await api.scan(accountId, (progress) => publishScanState({ accountId, progress }));
  } catch {
    // 失败原因记在视频源上，列表刷新后可见
  } finally {
    publishScanState(null);
    notifyLibraryChanged();
  }
}