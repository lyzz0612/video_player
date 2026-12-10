/**
 * 基础界面组件：文字、图标、按钮、空状态、分区标题。
 */
import { SymbolView } from 'expo-symbols';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type TextProps, type ViewStyle } from 'react-native';

import { colors, fonts, radius, space } from '@/theme';

type Tone = 'default' | 'dim' | 'faint' | 'accent' | 'danger';

const toneColor: Record<Tone, string> = {
  default: colors.text,
  dim: colors.textDim,
  faint: colors.textFaint,
  accent: colors.accent,
  danger: colors.danger,
};

/**
 * 正文文字。
 */
export function Label({ tone = 'default', size = 14, weight, style, ...props }: TextProps & { tone?: Tone; size?: number; weight?: '400' | '500' | '600' | '700' }) {
  return <Text {...props} style={[{ color: toneColor[tone], fontSize: size, fontWeight: weight, fontFamily: fonts.body }, style]} />;
}

/**
 * 窄体大写展示字：番号、分区标题、数字。
 */
export function Display({ tone = 'default', size = 18, medium, style, ...props }: TextProps & { tone?: Tone; size?: number; medium?: boolean }) {
  return (
    <Text
      {...props}
      style={[{ color: toneColor[tone], fontSize: size, fontFamily: medium ? fonts.displayMedium : fonts.display, letterSpacing: 0.4 }, style]}
    />
  );
}

/**
 * Material Symbols 图标（Android / Web），iOS 走 SF Symbols 同名回退。
 */
export function Icon({ name, size = 22, color = colors.text }: { name: string; size?: number; color?: string }) {
  return <SymbolView name={{ android: name as never, web: name as never, ios: 'circle' }} size={size} tintColor={color} />;
}

/**
 * 按钮：primary 琥珀实心，ghost 描边，plain 纯文字。
 */
export function Button({
  label,
  icon,
  onPress,
  variant = 'primary',
  disabled,
  busy,
  style,
}: {
  label: string;
  icon?: string;
  onPress?: () => void;
  variant?: 'primary' | 'ghost' | 'plain' | 'danger';
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const ink = variant === 'primary' ? colors.accentInk : variant === 'danger' ? colors.danger : colors.text;

  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        variant === 'primary' && styles.buttonPrimary,
        (variant === 'ghost' || variant === 'danger') && styles.buttonGhost,
        variant === 'danger' && { borderColor: colors.danger },
        (disabled || busy) && { opacity: 0.45 },
        pressed && { opacity: 0.75 },
        style,
      ]}>
      {busy ? <ActivityIndicator size="small" color={ink} /> : icon ? <Icon name={icon} size={18} color={ink} /> : null}
      <Label size={14} weight="600" style={{ color: ink }}>
        {label}
      </Label>
    </Pressable>
  );
}

/**
 * 空状态：图标 + 标题 + 说明 + 可选操作。
 */
export function EmptyState({ icon, title, hint, action }: { icon: string; title: string; hint?: string; action?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyMark}>
        <Icon name={icon} size={30} color={colors.accent} />
      </View>
      <Display size={22} style={{ textAlign: 'center' }}>
        {title}
      </Display>
      {hint ? (
        <Label tone="dim" style={{ textAlign: 'center', lineHeight: 20 }}>
          {hint}
        </Label>
      ) : null}
      {action}
    </View>
  );
}

/**
 * 分区标题：左侧琥珀短竖条 + 窄体大写 + 右侧操作。
 */
export function SectionHeader({ title, count, actionLabel, onAction }: { title: string; count?: number; actionLabel?: string; onAction?: () => void }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionTick} />
      <Display size={20}>{title}</Display>
      {count != null ? (
        <Display size={15} tone="faint" medium>
          {count}
        </Display>
      ) : null}
      <View style={{ flex: 1 }} />
      {onAction ? (
        <Pressable onPress={onAction} hitSlop={10} style={styles.sectionAction}>
          <Label tone="accent" size={13} weight="600">
            {actionLabel ?? '查看全部'}
          </Label>
          <Icon name="chevron_right" size={16} color={colors.accent} />
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * 小标签片。
 */
export function Chip({ label, onPress, active }: { label: string; onPress?: () => void; active?: boolean }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && { opacity: 0.7 }]}>
      <Label size={13} weight="500" style={{ color: active ? colors.accentInk : colors.text }}>
        {label}
      </Label>
    </Pressable>
  );
}

/**
 * 卡片容器。
 */
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  button: {
    minHeight: 44,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
  },
  buttonPrimary: { backgroundColor: colors.accent },
  buttonGhost: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  empty: { alignItems: 'center', justifyContent: 'center', gap: space.md, paddingHorizontal: space.xxl, paddingVertical: 64 },
  emptyMark: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    borderColor: colors.accentDeep,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.sm,
  },
  section: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, marginBottom: space.md },
  sectionTick: { width: 3, height: 16, backgroundColor: colors.accent, borderRadius: 2 },
  sectionAction: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  chip: {
    paddingHorizontal: space.md,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  chipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space.lg, gap: space.md },
});
