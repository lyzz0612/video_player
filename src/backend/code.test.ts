import { describe, expect, it } from 'vitest';

import { parseCode } from './code';

describe('parseCode', () => {
  const cases: [string, string, string[]?, (number | null)?][] = [
    ['SSIS-001.mp4', 'SSIS-001'],
    ['ssis001.mkv', 'SSIS-001'],
    ['ssis00123.mp4', 'SSIS-123'],
    ['[ThZu.Cc]ssis-001.mp4', 'SSIS-001'],
    ['hhd800.com@SSIS-001-C.mp4', 'SSIS-001', ['中字']],
    ['SSIS-001-UC.mp4', 'SSIS-001', ['无码', '中字']],
    ['SSIS-001 中文字幕 4K.mp4', 'SSIS-001', ['中字', '4K']],
    ['ＳＳＩＳ－００１.mp4', 'SSIS-001'],
    ['FHD-SSIS-001.mp4', 'SSIS-001'],
    ['SSIS-001 1080p.mkv', 'SSIS-001'],
    ['300MIUM-123.mp4', '300MIUM-123'],
    ['FC2-PPV-1234567.mp4', 'FC2-PPV-1234567'],
    ['fc2ppv_1234567.mp4', 'FC2-PPV-1234567'],
    ['FC2 1234567.mp4', 'FC2-PPV-1234567'],
    ['HEYZO-1234.mp4', 'HEYZO-1234'],
    ['heyzo_1234.mp4', 'HEYZO-1234'],
    ['Carib 010120-001.mp4', '010120-001'],
    ['1pon_010120_001.mp4', '010120_001'],
    ['SSIS-001-cd2.mp4', 'SSIS-001', [], 2],
    ['SSIS-001-A.mp4', 'SSIS-001', [], 1],
    ['ABP-12.mp4', 'ABP-012'],
  ];

  for (const [input, code, mods = [], part = null] of cases) {
    it(input, () => {
      const result = parseCode(input);

      expect(result?.code).toBe(code);
      expect(result?.mods.sort()).toEqual([...mods].sort());
      expect(result?.part ?? null).toBe(part);
    });
  }

  it('识别不到时返回 null', () => {
    expect(parseCode('家庭录像 2020.mp4')).toBeNull();
    expect(parseCode('movie.mkv')).toBeNull();
  });

  it('无分隔的两位字母前缀为低置信', () => {
    expect(parseCode('ab123.mp4')?.confidence).toBe('low');
    expect(parseCode('AB-123.mp4')?.confidence).toBe('high');
  });
});
