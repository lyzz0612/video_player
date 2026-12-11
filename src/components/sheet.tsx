/**
 * 底部操作菜单：全局单例。用 Modal 实现——浏览器里没有 ActionSheetIOS，
 * 而界面逻辑要在网页上测。写法与提示条一样：模块级 store + useSyncExternalStore，宿主挂在根布局。
 */
import { useState, useSyncExternalStore } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, radius, space } from '@/theme';

import { Display, Icon, Label } from './ui';

export type SheetAction = {
  label: string;
  icon?: string;
  /** 危险动作用红色字 */
  danger?: boolean;
  onSelect: () => void;
};

export type Sheet = { title: string; actions: SheetAction[] };

let current: Sheet | null = null;
const listeners = new Set<() => void>();

/**
 * 换成下一张菜单（或收起）并通知订阅者。
 */
function emit(sheet: Sheet | null): void {
  current = sheet;

  for (const listener of listeners) {
    listener();
  }
}

/**
 * 弹出菜单，替换当前这张。
 */
export function openSheet(sheet: Sheet): void {
  emit(sheet);
}

/**
 * 收起菜单，不触发任何动作。
 */
export function closeSheet(): void {
  emit(null);
}

/**
 * 订阅当前菜单。
 */
function useSheet(): Sheet | null {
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
 * 宿主：挂在根布局。
 */
export function SheetHost() {
  const sheet = useSheet();
  const insets = useSafeAreaInsets();
  // 收起动画期间还要有内容可画，所以留住最后一张
  const [last, setLast] = useState<Sheet | null>(null);

  if (sheet && sheet !== last) {
    setLast(sheet);
  }

  const shown = last;

  return (
    <Modal visible={sheet != null} transparent animationType="fade" onRequestClose={closeSheet}>
      <Pressable style={styles.backdrop} onPress={closeSheet} accessibilityLabel="关闭菜单" />
      <View style={[styles.panel, { paddingBottom: Math.max(insets.bottom, space.md) }]}>
        {shown ? (
          <>
            <Display size={16} numberOfLines={1}>
              {shown.title}
            </Display>
            {shown.actions.map((action) => (
              <Pressable
                key={action.label}
                accessibilityRole="button"
                onPress={() => {
                  closeSheet();
                  action.onSelect();
                }}
                style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
                {action.icon ? <Icon name={action.icon} size={20} color={action.danger ? colors.danger : colors.text} /> : null}
                <Label size={15} weight="500" tone={action.danger ? 'danger' : 'default'}>
                  {action.label}
                </Label>
              </Pressable>
            ))}
          </>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.scrim },
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    gap: space.xs,
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.line,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 48,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
  },
  rowPressed: { backgroundColor: colors.surfaceRaised },
});
