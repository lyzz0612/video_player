import { describe, expect, it } from 'vitest';

import { formatBytes, hasNewerVersion, parseManifest, toVersionCode } from './update';

const valid = {
  versionName: '1.2.4',
  versionCode: 10204,
  url: 'https://r2.skyup.top/video-player/android/v1.2.4/video-player-1.2.4-arm64.apk',
  sha256: 'A'.repeat(64),
  size: 31234567,
  notes: 'fix',
};

describe('update manifest', () => {
  it('解析合法清单并小写 sha256', () => {
    expect(parseManifest(valid).sha256).toBe('a'.repeat(64));
  });

  it('拒绝缺字段、非 https、坏 sha256', () => {
    expect(() => parseManifest({ ...valid, versionCode: '10204' })).toThrow();
    expect(() => parseManifest({ ...valid, url: 'http://x/a.apk' })).toThrow();
    expect(() => parseManifest({ ...valid, sha256: 'abc' })).toThrow();
    expect(() => parseManifest(null)).toThrow();
  });

  it('versionCode 与 CI 算法一致，只升不降', () => {
    expect(toVersionCode('1.2.4')).toBe(10204);
    expect(toVersionCode('0.1.0')).toBe(100);
    expect(hasNewerVersion(parseManifest(valid), 10203)).toBe(true);
    expect(hasNewerVersion(parseManifest(valid), 10204)).toBe(false);
    expect(hasNewerVersion(parseManifest(valid), 10300)).toBe(false);
  });

  it('formatBytes', () => {
    expect(formatBytes(31234567)).toBe('29.8 MB');
    expect(formatBytes(0)).toBe('未知大小');
  });
});
