/**
 * 设置首页：只放入口，具体配置进二级页。
 */
import { router, type Href } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Display, Icon, Label } from '@/components/ui';
import { usePlayerSettings } from '@/services/settings';
import { getCurrentVersionName } from '@/services/updater';
import { colors, radius, space } from '@/theme';

export default function SettingsScreen() {
  const player = usePlayerSettings();

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={styles.body}>
        <Display size={28}>设置</Display>
        <View style={styles.group}>
          <Entry
            icon="play_arrow"
            title="播放"
            hint={`横滑 ${Math.round(player.swipeFullWidthSec / 60)} 分钟 · 默认 ${player.defaultRate}x · 长按 ${player.holdRate}x`}
            href="/settings/player"
          />
          <Entry icon="cloud" title="刮削" hint="二期接入" disabled />
          <Entry icon="system_update" title="关于" hint={`版本 ${getCurrentVersionName()} · 检查更新`} href="/settings/about" last />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * 设置入口行。
 */
function Entry({ icon, title, hint, href, disabled, last }: { icon: string; title: string; hint: string; href?: Href; disabled?: boolean; last?: boolean }) {
  return (
    <Pressable
      disabled={disabled || !href}
      onPress={() => href && router.push(href)}
      style={({ pressed }) => [styles.entry, !last && styles.entryLine, pressed && { backgroundColor: colors.surfaceRaised }, disabled && { opacity: 0.45 }]}>
      <Icon name={icon} size={22} color={colors.accent} />
      <View style={{ flex: 1, gap: 2 }}>
        <Label size={15} weight="600">
          {title}
        </Label>
        <Label size={12} tone="faint" numberOfLines={1}>
          {hint}
        </Label>
      </View>
      {disabled ? null : <Icon name="chevron_right" color={colors.textFaint} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  body: { padding: space.lg, gap: space.lg, paddingBottom: 120, maxWidth: 720, width: '100%', alignSelf: 'center' },
  group: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, overflow: 'hidden' },
  entry: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 64 },
  entryLine: { borderBottomWidth: 1, borderBottomColor: colors.line },
});
