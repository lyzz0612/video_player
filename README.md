# 片库

直接读 WebDAV 的 Android 影视库播放器。扫描远端目录里的视频、Kodi NFO 与封面，按番号建立本地媒体库；元数据以本地库为准，播放时直连 WebDAV。

技术栈：Expo SDK 58 / React Native 0.88 / expo-router / expo-sqlite / expo-video（Android 底层 Media3 ExoPlayer）。业务、解析、数据库全是 TypeScript，一份代码两种宿主。

设计文档：[docs/tech-plan.md](docs/tech-plan.md)、[docs/ui-spec.md](docs/ui-spec.md)。

## 结构

```
src/backend/            纯 TS，不 import React / RN / Expo
├─ service.ts           业务入口：组装库 + 扫描 + 凭据 + 远端访问
├─ library.ts           本地库读写与查询（导入只填空字段）
├─ scanner.ts           增量扫描（etag 跳过、消失标 missing）
├─ code.ts              番号识别与修饰词（中字 / 无码 / 4K / 分段）
├─ nfo.ts               Kodi NFO 解析
├─ webdav.ts            PROPFIND / GET / 鉴权头
├─ db.ts                数据库接口 + 表结构
├─ db.native.ts         expo-sqlite 驱动（APK）
└─ db.node.ts           node:sqlite 驱动（开发服务器 / 单测）

src/api/                通信适配层，UI 只 import 这一个口
├─ client.ts            兜底转发（给 tsc 与测试）
├─ client.native.ts     APK：直接调用 backend/service，同进程，零网络
├─ client.web.ts        浏览器：POST /api/rpc 到本地测试服务器
├─ hooks.ts             库版本通知、查询 hook、扫描进度、图片地址解析
└─ scan.ts              起一次扫描并广播进度

src/app/                页面（expo-router）
dev-server.ts           仅开发用的本地测试服务器，不打包进 APK
```

**关键点**：`client.web.ts` 只用相对路径 `/api/*`，由 Metro 开发服务器转发到 `dev-server.ts`。
所以浏览器里没有库、没有密码，WebDAV 请求由 Node 发出——对方不需要允许跨域。
打 APK 时 Metro 只挑 `client.native.ts`，HTTP 客户端不在包里（可用下方命令验证）。

## 开发

```powershell
pnpm install
.\dev.bat          # 双击也行：起 dev-server + 网页界面 + 打开浏览器
                  # 已在跑则复用，不会报端口占用
```

或手动两个终端：

```powershell
pnpm dev:server    # http://localhost:8099，core + node:sqlite，数据在 data/
pnpm web           # http://localhost:8081，/api 转发到 8099
```

`pnpm test` / `pnpm typecheck` / `pnpm lint`。

### 用真实视频测试

见 [e2e/README.md](e2e/README.md)：下载公开测试视频、生成带 NFO 与海报的片库、用 dufs 当 WebDAV、Chrome 跑 14 项检查（识别、分段、修饰词、四种格式播放、横滑 seek、进度保存、设置二级页）。

### 真机 / 模拟器

```powershell
pnpm android       # 需要 Android SDK 与 JDK 17
```

Windows 上 release 构建要换 CMake（SDK 自带 3.22 在 RN 原生模块上报 `ninja: error: mkdir ...`）：

1. `sdkmanager "cmake;4.1.2"`
2. prebuild 后往 `android/local.properties` 加 `cmake.dir=D\:\\Android\\sdk\\cmake\\4.1.2`
3. 构建时带 `-Pandroid.cmake.version=4.1.2`

实测 arm64 release 包 36.6 MB。

## 验证「HTTP 客户端没有进包」

```powershell
npx expo export:embed --platform android --dev false --entry-file node_modules/expo-router/entry.js --bundle-output $env:TEMP\a.js
npx expo export:embed --platform web    --dev false --entry-file node_modules/expo-router/entry.js --bundle-output $env:TEMP\w.js
```

android 包里搜不到 `/api/rpc` 与 `/api/media/`、能搜到 `openExpoDriver`；
web 包里正好相反。

## 发版

push 到 `master` 自动发版（`.github/workflows/release.yml`）：

1. 版本号取最新 `v*` tag 的补丁号 +1，versionCode = major×10000 + minor×100 + patch。
2. 用 [fetch-secrets](https://github.com/lyzz0612/shared-workflows) 按仓库 OIDC 身份从 Secret Gate 取 `android/jks`（签名）与 `cf/r2`（上传）两组密钥。
3. `expo prebuild` → 注入签名 → `assembleRelease`（只出 arm64）。
4. 先传 APK，再传 `latest.json` 到 R2，最后打 tag。

更新地址：`https://r2.skyup.top/video-player/android/latest.json`。App 在「设置 → 关于」里比较 versionCode，下载后校验 sha256 再拉起系统安装器。

首次接入：仓库身份会被 Secret Gate 自动登记为 guest，第一次运行会在拉密钥那步失败。到后台把 `lyzz0612/video_player` 提级为 normal、授权 `android/jks` 与 `cf/r2` 后重跑。

**签名 keystore 不能更换。** 换了之后新包无法覆盖安装，只能卸载重装，本地库、收藏与进度都会丢失。