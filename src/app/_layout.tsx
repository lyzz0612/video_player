import { BarlowCondensed_500Medium, BarlowCondensed_700Bold, useFonts } from '@expo-google-fonts/barlow-condensed';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { SheetHost } from '@/components/sheet';
import { ToastHost } from '@/components/toast';
import { colors, fonts } from '@/theme';

SplashScreen.preventAutoHideAsync();

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: colors.bg, card: colors.bg, text: colors.text, border: colors.line, primary: colors.accent },
};

export default function RootLayout() {
  const [loaded, error] = useFonts({ BarlowCondensed_500Medium, BarlowCondensed_700Bold });

  useEffect(() => {
    // 字体加载完（或失败）再收起启动页
    if (loaded || error) {
      SplashScreen.hideAsync();
    }
  }, [loaded, error]);

  // 字体没好之前不渲染，避免标题闪字体
  if (!loaded && !error) {
    return null;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <ThemeProvider value={theme}>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: colors.bg },
            headerTintColor: colors.text,
            headerTitleStyle: { fontFamily: fonts.display, fontSize: 20 },
            headerShadowVisible: false,
            contentStyle: { backgroundColor: colors.bg },
          }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="search" options={{ headerShown: false, animation: 'fade' }} />
          <Stack.Screen name="item/[id]" options={{ title: '', headerTransparent: true, headerStyle: { backgroundColor: 'transparent' } }} />
          <Stack.Screen name="player/[mediaId]" options={{ headerShown: false, animation: 'fade', orientation: 'landscape' }} />
          <Stack.Screen name="source/[id]" options={{ title: '视频源', presentation: 'modal' }} />
        </Stack>
        {/* 全局的底部菜单与提示条：后渲染的兄弟节点盖在页面上面 */}
        <SheetHost />
        <ToastHost />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
