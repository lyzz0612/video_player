// 应用配置。版本号由 CI 通过环境变量注入：
//   APP_VERSION       → version（如 1.2.4）
//   APP_VERSION_CODE  → android.versionCode（major*10000 + minor*100 + patch）
// 本地开发不设时用 0.1.0 / 100。
const version = process.env.APP_VERSION || '0.1.0';
const versionCode = Number(process.env.APP_VERSION_CODE || 100);

module.exports = {
  expo: {
    name: '片库',
    slug: 'video-player',
    version,
    orientation: 'portrait',
    icon: './assets/images/icon.png',
    scheme: 'videoplayer',
    userInterfaceStyle: 'dark',
    backgroundColor: '#0E0D0B',
    ios: {
      icon: './assets/expo.icon',
      bundleIdentifier: 'top.skyup.videoplayer',
      buildNumber: String(versionCode),
    },
    android: {
      package: 'top.skyup.videoplayer',
      versionCode,
      // 库与打点截图都是私密内容，不进系统云备份（不写就是开）
      allowBackup: false,
      adaptiveIcon: {
        backgroundColor: '#0E0D0B',
        foregroundImage: './assets/images/android-icon-foreground.png',
        backgroundImage: './assets/images/android-icon-background.png',
        monochromeImage: './assets/images/android-icon-monochrome.png',
      },
      predictiveBackGestureEnabled: false,
      // 自更新需要拉起系统安装器
      permissions: ['android.permission.REQUEST_INSTALL_PACKAGES'],
    },
    web: {
      output: 'single',
      favicon: './assets/images/favicon.png',
    },
    plugins: [
      'expo-router',
      [
        'expo-splash-screen',
        {
          backgroundColor: '#0E0D0B',
          image: './assets/images/splash-icon.png',
          imageWidth: 76,
        },
      ],
      'expo-sqlite',
      'expo-secure-store',
      'expo-video',
      'expo-screen-orientation',
      [
        'expo-build-properties',
        {
          android: {
            // 家用 NAS 常见 http 直连 WebDAV
            usesCleartextTraffic: true,
          },
        },
      ],
    ],
    experiments: {
      typedRoutes: true,
      reactCompiler: true,
    },
  },
};
