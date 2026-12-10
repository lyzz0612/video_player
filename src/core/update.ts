/**
 * 自更新清单（R2 上的 latest.json）的解析与版本比较。纯逻辑，不碰平台 API。
 */
export const UPDATE_MANIFEST_URL = 'https://r2.skyup.top/video-player/android/latest.json';

export type UpdateManifest = {
  versionName: string;
  versionCode: number;
  url: string;
  sha256: string;
  size: number;
  notes: string;
};

/**
 * 校验并规整清单；字段缺失或类型不对时抛错。
 */
export function parseManifest(raw: unknown): UpdateManifest {
  const data = raw as Record<string, unknown>;

  // 必填字段校验
  if (
    typeof data?.versionName !== 'string' ||
    typeof data.versionCode !== 'number' ||
    typeof data.url !== 'string' ||
    typeof data.sha256 !== 'string' ||
    !/^[0-9a-f]{64}$/i.test(data.sha256) ||
    !/^https:\/\//.test(data.url)
  ) {
    throw new Error('更新清单格式不正确');
  }

  return {
    versionName: data.versionName,
    versionCode: data.versionCode,
    url: data.url,
    sha256: data.sha256.toLowerCase(),
    size: typeof data.size === 'number' ? data.size : 0,
    notes: typeof data.notes === 'string' ? data.notes : '',
  };
}

/**
 * 版本号 → versionCode：major*10000 + minor*100 + patch。与 CI 的算法一致。
 */
export function toVersionCode(versionName: string): number {
  const [major = 0, minor = 0, patch = 0] = versionName.split('.').map((part) => Number.parseInt(part, 10) || 0);

  return major * 10000 + minor * 100 + patch;
}

/**
 * 只升不降：清单版本严格大于当前版本才算有更新。
 */
export function hasNewerVersion(manifest: UpdateManifest, currentVersionCode: number): boolean {
  return manifest.versionCode > currentVersionCode;
}

/**
 * 字节数转人类可读。
 */
export function formatBytes(bytes: number): string {
  // 未知大小
  if (!bytes) {
    return '未知大小';
  }

  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;

  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }

  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}
