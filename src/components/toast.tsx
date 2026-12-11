/**
 * 底部提示条：全局单槽位，可带一个动作（如「撤销」）。
 * 写法与扫描进度一样——模块级 store + useSyncExternalStore，宿主挂在根布局。
 */
import { useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, radius, space } from '@/theme';

import { Label } from './ui';

/** 底部 tab 栏的高度，见 (tabs)/_layout.tsx 的 minHeight */
const TAB_BAR_HEIGHT = 60;

/** 默认停留时长 */
const DEFAULT_DURATION_MS = 5000;

export type ToastInput = {
  message: string;
  /** 动作文案，如「撤销」；不传就没有动作 */
  actionLabel?: string;
  onAction?: () => void;
  /** 停留毫秒数，缺省 5 秒 */
  durationMs?: number;
};

type Toast = { id: number; message: string; actionLabel?: string; onAction?: () => void };

let current: Toast | null = null;
let nextId = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

/**
 * 换成下一条（或收起）并通知订阅者。
 */
function emit(toast: Toast | null): void {
  current = toast;

  for (const listener of listeners) {
    listener();
  }
}

/**
 * 显示一条提示。后一条替换前一条并重新计时。
 */
export function showToast(input: ToastInput): void {
  if (timer) {
    clearTimeout(timer);
  }

  const id = ++nextId;

  emit({ id, message: input.message, actionLabel: input.actionLabel, onAction: input.onAction });
  timer = setTimeout(
    () => {
      timer = null;

      // 期间已经被别的提示替换就不动它
      if (current?.id === id) {
        emit(null);
      }
    },
    input.durationMs ?? DEFAULT_DURATION_MS,
  );
}

/**
 * 收起当前提示（点了动作之后）。
 */
export function hideToast(): void {
  if (timer) {
    clearTimeout(timer);
  }

  timer = null;
  emit(null);
}

/**
 * 订阅当前提示。
 */
function useToast(): Toast | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    () => current,
  );
}

/**
 * 宿主：挂在根布局，位于底部 tab 栏之上。后渲染的兄弟节点盖在页面上面。
 */
export function ToastHost() {
  const toast = useToast();
  const insets = useSafeAreaInsets();

  // 没有提示
  if (!toast) {
    return null;
  }

  return (
    <View pointerEvents="box-none" style={[styles.host, { bottom: TAB_BAR_HEIGHT + insets.bottom + space.md }]}>
      <View style={styles.bar}>
        <Label size={13} numberOfLines={1} style={{ flex: 1 }}>
          {toast.message}
        </Label>
        {toast.actionLabel ? (
          <Pressable
            hitSlop={10}
            onPress={() => {
              hideToast();
              toast.onAction?.();
            }}>
            <Label size={13} weight="700" tone="accent">
              {toast.actionLabel}
            </Label>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: { position: 'absolute', left: 0, right: 0, paddingHorizontal: space.lg },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 44,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.line,
  },
});
