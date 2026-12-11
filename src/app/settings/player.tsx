/**
 * 设置 → 播放：默认倍速、长按倍速、横滑灵敏度。
 * 进度只靠左右滑（没有点击加减秒数的按钮），所以这里不提供步长选项。
 */
import { Stack } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Card, Chip, Label } from '@/components/ui';
import { HOLD_RATE_OPTIONS, RATE_OPTIONS, SWIPE_OPTIONS, updatePlayerSettings, usePlayerSettings, type PlayerSettings } from '@/services/settings';
import { colors, space } from '@/theme';

export default function PlayerSettingsScreen() {
  const settings = usePlayerSettings();
  const set = (patch: Partial<PlayerSettings>) => updatePlayerSettings(patch);

  return (
    <>
      <Stack.Screen options={{ title: '播放' }} />
      <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.body}>
        <Card>
          <Options
            title="横滑一整屏跳过"
            hint="左右滑动调整进度的灵敏度（拖动只改时间，抬手才跳）"
            values={SWIPE_OPTIONS}
            current={settings.swipeFullWidthSec}
            format={(value) => `${value / 60} 分钟`}
            onPick={(swipeFullWidthSec) => set({ swipeFullWidthSec })}
          />
        </Card>
        <Card>
          <Options
            title="默认倍速"
            hint="打开视频时使用的播放速度"
            values={RATE_OPTIONS}
            current={settings.defaultRate}
            format={(value) => `${value}x`}
            onPick={(defaultRate) => set({ defaultRate })}
          />
          <Options
            title="长按倍速"
            hint="长按画面临时加速，松手恢复"
            values={HOLD_RATE_OPTIONS}
            current={settings.holdRate}
            format={(value) => `${value}x`}
            onPick={(holdRate) => set({ holdRate })}
          />
        </Card>
        <Label tone="faint" size={12} style={{ lineHeight: 18, paddingHorizontal: space.sm }}>
          播放页手势：左半屏上下滑调亮度，右半屏上下滑调音量，左右滑调进度（松手才跳转），单击显隐控制栏，双击中间暂停。
        </Label>
      </ScrollView>
    </>
  );
}

function Options({
  title,
  hint,
  values,
  current,
  format,
  onPick,
}: {
  title: string;
  hint: string;
  values: number[];
  current: number;
  format: (value: number) => string;
  onPick: (value: number) => void;
}) {
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ gap: 2 }}>
        <Label size={15} weight="600">
          {title}
        </Label>
        <Label tone="faint" size={12}>
          {hint}
        </Label>
      </View>
      <View style={styles.chips}>
        {values.map((value) => (
          <Chip key={value} label={format(value)} active={value === current} onPress={() => onPick(value)} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: space.lg, gap: space.lg, paddingBottom: 64, maxWidth: 720, width: '100%', alignSelf: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});