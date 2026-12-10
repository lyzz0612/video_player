# 片库

直接读 WebDAV 的 Android 影视库播放器。扫描远端目录里的视频、Kodi NFO 与封面，按番号建立本地媒体库；元数据以本地库为准，播放时直连 WebDAV。

技术栈：Expo SDK 58 / React Native 0.88 / expo-router / expo-sqlite / expo-video（Android 底层 Media3 ExoPlayer）。数据层、扫描、数据库全部是 TypeScript。

设计文档见 [docs/tech-plan.md](docs/tech-plan.md) 与 [docs/ui-spec.md](docs/ui-spec.md)。

## 目录

```
src/
├─ core/        纯逻辑，不依赖 React Native，可在 Node 里单测
│  ├─ code.ts       番号识别与修饰词（中字 / 无码 / 4K / 分段）
│  ├─ nfo.ts        Kodi NFO 解析
│  ├─ webdav.ts     PROPFIND / GET / 鉴权头
│  ├─ scanner.ts    增量扫描（etag 跳过未变文件，消失的文件标 missing）
│  ├─ library.ts    本地库读写与查询（导入只填空字段）
│  └─ update.ts     自更新清单解析与版本比较
├─ db/          SQL 驱动接口 + expo-sqlite / node:sqlite 两个实现 + 表结构
├─ services/    App 侧：库单例、凭据（系统安全存储）、扫描任务、设置、自更新
├─ player/      播放器命令封装
├─ components/  界面组件
└─ app/         expo-router 页面
scripts/
├─ dev-webdav.mjs            本地调试用 WebDAV（带样例片库）
└─ patch-android-signing.mjs CI 里给 prebuild 产物注入发布签名
```

## 开发

```bash
pnpm install
pnpm test          # core 单测（vitest + node:sqlite）
pnpm typecheck
pnpm lint
```

### 在浏览器里跑界面

```bash
pnpm dev:webdav    # 另开一个终端：http://localhost:8090/dav  用户 dev  密码 dev
pnpm web           # http://localhost:8081
```

进「视频源 → 添加」，地址填 `http://localhost:8090/dav`，扫描根填 `/dav/影片`，保存后会扫出约 40 部样例。

浏览器里的限制（App 内都没有）：

- WebDAV 服务器要允许跨域（CORS），调试服务器已经放开。
- `<video>` 和 `<img>` 不能带 Basic 鉴权头，调试服务器对 GET 放行匿名读取。
- 密码在网页版里存在 localStorage，只用于本机调试。
- 播放视频：调试服务器默认 302 到公开测试片；网络访问不了时设环境变量 `DEV_VIDEO=<本地 mp4/webm 路径>`。

### 真机 / 模拟器

```bash
pnpm android       # expo run:android，需要 Android SDK 与 JDK 17
```

Windows 本机构建 release 包时，SDK 自带的 CMake 3.22 在 React Native 原生模块的深目录上会报 `ninja: error: mkdir(...): No such file or directory`。解决办法：

1. 装新版 CMake：`sdkmanager "cmake;4.1.2"`
2. prebuild 之后在 `android/local.properties` 加一行 `cmake.dir=D\:\\Android\\sdk\\cmake\\4.1.2`
3. 构建时带上 `-Pandroid.cmake.version=4.1.2`

CI（Linux）没有这个问题。本机实测：arm64 release 包 36.6 MB。

### 用真实视频测试

见 [e2e/README.md](e2e/README.md)：下载公开测试视频，生成带 NFO 与海报的片库，用 dufs 当 WebDAV 服务器，Chrome 跑扫描、播放、横滑 seek、进度保存等 14 项检查。

## 发版

push 到 `master` 自动发版（`.github/workflows/release.yml`）：

1. 版本号取最新 `v*` tag 的补丁号 +1，versionCode = major×10000 + minor×100 + patch。
2. 用 [fetch-secrets](https://github.com/lyzz0612/shared-workflows) 按仓库 OIDC 身份从 Secret Gate 取 `android/jks`（签名）与 `cf/r2`（上传）两组密钥。
3. `expo prebuild` → 注入签名 → `assembleRelease`（只出 arm64）。
4. 先传 APK，再传 `latest.json` 到 R2，最后打 tag。

更新地址：`https://r2.skyup.top/video-player/android/latest.json`。App 在「设置 → 检查更新」里比较 versionCode，下载后校验 sha256 再拉起系统安装器。

首次接入：仓库身份会被 Secret Gate 自动登记为 guest，第一次运行会在拉密钥那步失败。到后台把 `lyzz0612/video_player` 提级为 normal、授权 `android/jks` 与 `cf/r2` 两个组后重跑。

**签名 keystore 不能更换。** 换了之后新包无法覆盖安装，只能卸载重装，本地库、收藏与进度都会丢失。
