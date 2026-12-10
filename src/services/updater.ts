/**
 * Android 自更新：拉 R2 上的 latest.json → 比较 versionCode → 下载 APK → 校验 sha256 → 拉起系统安装器。
 * iOS 与 Web 不提供应用内更新。
 */
import * as Application from 'expo-application';
import { Directory, File, Paths } from 'expo-file-system';
import { startActivityAsync } from 'expo-intent-launcher';
import { Platform } from 'react-native';

import { hasNewerVersion, parseManifest, UPDATE_MANIFEST_URL, type UpdateManifest } from '@/backend/update';

export const UPDATE_SUPPORTED = Platform.OS === 'android';

// FLAG_GRANT_READ_URI_PERMISSION | FLAG_ACTIVITY_NEW_TASK
const INSTALL_FLAGS = 0x00000001 | 0x10000000;

/**
 * 当前安装包的 versionCode；开发环境读不到时为 0。
 */
export function getCurrentVersionCode(): number {
  return Number.parseInt(Application.nativeBuildVersion ?? '0', 10) || 0;
}

/**
 * 当前版本名。
 */
export function getCurrentVersionName(): string {
  return Application.nativeApplicationVersion ?? '开发版';
}

/**
 * 查询更新；没有新版本返回 null。
 */
export async function checkForUpdate(): Promise<UpdateManifest | null> {
  const response = await fetch(`${UPDATE_MANIFEST_URL}?t=${Date.now()}`, { headers: { 'Cache-Control': 'no-cache' } });

  // 还没发过版
  if (response.status === 404) {
    return null;
  }

  // 其他失败
  if (!response.ok) {
    throw new Error(`检查更新失败：HTTP ${response.status}`);
  }

  const manifest = parseManifest(await response.json());

  return hasNewerVersion(manifest, getCurrentVersionCode()) ? manifest : null;
}

/**
 * 下载并校验安装包，返回本地文件。
 */
export async function downloadUpdate(manifest: UpdateManifest, onProgress: (ratio: number) => void, signal?: AbortSignal): Promise<File> {
  const directory = new Directory(Paths.cache, 'updates');

  directory.create({ idempotent: true, intermediates: true });

  const target = new File(directory, `video-player-${manifest.versionName}.apk`);

  // 清掉上次没下完的残留
  if (target.exists) {
    target.delete();
  }

  const task = File.createDownloadTask(manifest.url, target, {
    signal,
    onProgress: ({ bytesWritten, totalBytes }) => {
      const total = totalBytes > 0 ? totalBytes : manifest.size;

      onProgress(total > 0 ? Math.min(1, bytesWritten / total) : 0);
    },
  });
  const file = await task.downloadAsync();

  // 下载中途暂停或取消
  if (!file) {
    throw new Error('下载已中断');
  }

  const digest = await file.digest('SHA-256');

  // 校验失败：CDN 半截响应或被篡改
  if (digest.toLowerCase() !== manifest.sha256) {
    file.delete();
    throw new Error('安装包校验失败，已删除，请重试');
  }

  return file;
}

/**
 * 拉起系统安装器。首次需要用户在系统设置里允许“安装未知应用”。
 */
export async function installUpdate(file: File): Promise<void> {
  await startActivityAsync('android.intent.action.VIEW', {
    data: file.contentUri,
    type: 'application/vnd.android.package-archive',
    flags: INSTALL_FLAGS,
  });
}
