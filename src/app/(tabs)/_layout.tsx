import { Tabs } from 'expo-router/js-tabs';

import { Icon } from '@/components/ui';
import { colors, fonts } from '@/theme';

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textFaint,
        tabBarStyle: { backgroundColor: colors.bg, borderTopColor: colors.line, minHeight: 60, paddingTop: 6, paddingBottom: 6 },
        tabBarLabelStyle: { fontFamily: fonts.body, fontSize: 12, fontWeight: '600' },
        sceneStyle: { backgroundColor: colors.bg },
      }}>
      <Tabs.Screen name="index" options={{ title: '视频', tabBarIcon: ({ color }) => <Icon name="movie" color={String(color)} /> }} />
      <Tabs.Screen name="sources" options={{ title: '视频源', tabBarIcon: ({ color }) => <Icon name="dns" color={String(color)} /> }} />
      <Tabs.Screen name="settings" options={{ title: '设置', tabBarIcon: ({ color }) => <Icon name="settings" color={String(color)} /> }} />
    </Tabs>
  );
}
