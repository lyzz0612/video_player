/**
 * 视觉基调：放映厅。暖炭黑底、放映灯琥珀色点缀，番号用窄体大写字当作场记板标签。
 */
import { Platform } from 'react-native';

export const colors = {
  bg: '#0E0D0B',
  surface: '#17150F',
  surfaceRaised: '#211E17',
  line: '#2E2A20',
  text: '#F2ECDF',
  textDim: '#A39B8A',
  textFaint: '#6B6455',
  accent: '#F2A33A',
  accentDeep: '#B8701A',
  accentInk: '#1A1206',
  danger: '#E5675A',
  ok: '#8FBF7A',
  scrim: 'rgba(8, 7, 5, 0.72)',
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const radius = { sm: 4, md: 8, lg: 14 } as const;

/** 窄体展示字：番号、分区标题、数字 */
export const fonts = {
  display: 'BarlowCondensed_700Bold',
  displayMedium: 'BarlowCondensed_500Medium',
  body: Platform.select({ web: 'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif', default: undefined }),
} as const;

/** 海报比例：番号封面多为横版剧照裁成的竖版，统一 2:3 */
export const POSTER_RATIO = 1.5;
