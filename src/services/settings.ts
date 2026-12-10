/**
 * 播放与更新相关的用户设置，存在库的 setting 表里。
 */
import { useEffect, useState } from 'react';

import { getLibrary, useLibraryVersion, notifyLibraryChanged } from './library-store';

export type PlayerSettings = {
  /** OSD 快进 / 快退步长（秒） */
  seekStepSec: number;
  /** 打开时的默认倍速 */
  defaultRate: number;
  /** 长按临时倍速 */
  holdRate: number;
  /** 横滑一整屏对应的秒数 */
  swipeFullWidthSec: number;
};

export const DEFAULT_PLAYER_SETTINGS: PlayerSettings = {
  seekStepSec: 10,
  defaultRate: 1,
  holdRate: 2,
  swipeFullWidthSec: 180,
};

export const SEEK_STEP_OPTIONS = [5, 10, 15, 30, 60];
export const RATE_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
export const HOLD_RATE_OPTIONS = [1.5, 2, 3];
export const SWIPE_OPTIONS = [60, 180, 300, 600];

const KEY = 'player_settings';

/**
 * 读取播放设置，缺省项用默认值补齐。
 */
export async function loadPlayerSettings(): Promise<PlayerSettings> {
  const library = await getLibrary();
  const raw = await library.getSetting(KEY);

  try {
    return { ...DEFAULT_PLAYER_SETTINGS, ...(raw ? (JSON.parse(raw) as Partial<PlayerSettings>) : {}) };
  } catch {
    // 设置损坏时回到默认
    return DEFAULT_PLAYER_SETTINGS;
  }
}

/**
 * 修改部分播放设置。
 */
export async function updatePlayerSettings(patch: Partial<PlayerSettings>): Promise<void> {
  const library = await getLibrary();
  const next = { ...(await loadPlayerSettings()), ...patch };

  await library.setSetting(KEY, JSON.stringify(next));
  notifyLibraryChanged();
}

/**
 * 页面里读播放设置。
 */
export function usePlayerSettings(): PlayerSettings {
  const version = useLibraryVersion();
  const [settings, setSettings] = useState(DEFAULT_PLAYER_SETTINGS);

  useEffect(() => {
    loadPlayerSettings().then(setSettings);
  }, [version]);

  return settings;
}
