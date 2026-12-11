# 技术方案

> 标注约定：**已定** = 你明确拍板过（附原话）；**建议** = 我提出、你未否定，可随时推翻；**未定** = 还没结论。
> 本文只记录已发生的事，不把建议升格成方案。

---

## 1. 已定决策

| # | 决策 | 原话 |
|---|---|---|
| 1 | 番号作为作品唯一键 | 「番号应该作为唯一key」 |
| 2 | 同一部片允许有多个来源，播放时选源 | 「jellyfin和webdav可能有同一部，可以播放时选择源」 |
| 3 | 元数据以本地库为准，媒体直连源 | 「其他元数据都应该以本地数据库为准，因为以后可能用户可以手动修改元数据呢」 |
| 4 | 参考 Kodi 的实现 | 「最好可以直接参考Kodi的实现」 |
| 5 | 播放器要有常见手势、变速、前进后退 | 「播放器我需要常见的手势操作，变速、前进后退这些」 |
| 6 | 跳转用左右滑，不要双击左右、不要画面缩放 | 「双击左/右 应该改成左右滑，不需要画面缩放」 |
| 7 | 交互细节可自行发挥或做成可配置 | 「这些细节后面你自己发挥或者改成可设置项」 |
| 8 | 界面逻辑要能在网页里测试迭代 | 「整个界面逻辑我是想在网页上测试和看到效果的」 |
| 9 | app 不依赖单独服务器；网页版可以有服务器 | 「app版本我不要单独的服务器，网页版可以有」 |
| 10 | 数据层 / 逻辑层 / 数据库用 TS，播放器可用原生但越少越好 | 「数据层/逻辑层/数据库这些都用ts写，播放器这种表现层可以用kotlin，就是越少越好」 |
| 11 | 不用 Kotlin 写业务 | 「我就是不喜欢kotlin这门语言」 |
| 12 | 技术栈定为 React Native | 「那就定RN了」 |
| 13 | 自更新走 R2 分发 | 「自更新是发布到R2的啊」 |
| 14 | 界面三层：视频 / 视频源 / 设置 | 「底部分标签页，视频/视频源/设置」 |
| 15 | 视频页顶部再分段：全部 / 最近新增 / 收藏 + 搜索 | 同上 |
| 16 | 全部页按分类行展示，点「查看全部」进全量列表 | 「按文件夹、集合、演员等分类去显示不同的列表(不全，可以再点击显示全部)」 |
| 17 | 不做文件夹维度 | 「文件夹不好区分可以先不要」 |
| 18 | 要集合维度（已被 23 取代） | 「集合我是看jellyfin啥的都有」 |
| 19 | 要继续观看 | 「要继续观看」 |
| 20 | 标签也做成维度 | 「标签可以加啊」 |
| 21 | 不做刮削 | 「算了，不做刮削了，我自己另建一个mdcz处理吧」 |
| 22 | 暂不接 Jellyfin | 「jellyfin也暂时不接了」 |
| 23 | 集合维度换成厂商 | 「集合现在看起来没啥作用，换成厂商」 |
| 24 | 最近新增放到底部，不做顶部标签页 | 「最近新增还是要的，只是放到全部的底下，不要放到顶部标签页」 |
| 25 | 归档按整部作品、不分来源；只是标记，不删数据、不动远端文件 | 「整部作品不分来源都不想要了」「不要出现在普通列表中，可以加一个归档列表」 |
| 26 | 归档跨扫描保留：片源丢失后回来、或别的视频源加回来，仍是归档 | 「后面某个源再加回来还是归档的，可以留」 |
| 27 | 归档入口两处都要：详情页、长按海报 | 「最后交付是详情和长按都要」 |
| 28 | 首页第一行是全部作品，货架每次随机 | 「全部作品放最前面」「全部那里顺序可以随机，这样每次看到都不一样」 |
| 29 | 只有货架随机；点开「查看全部」固定排序，收藏在前 | 「列表随机是只在外面显示三四条的那几个」「点开查看全部还是固定排序，收藏的排前面」 |
| 30 | 最近新增只显示上次扫描加进来的 | 「最近添加应该只显示上次扫描加进来的」 |

---

## 2. 架构

一份业务代码（`src/backend`），两种宿主，由 Metro 按平台选文件：

```
src/backend/          纯 TS：扫描、NFO、番号、库、SQL
src/api/client.{native,web}.ts
   ├─ native（APK）：同进程调用 backend + expo-sqlite，零网络
   └─ web（浏览器）：POST /api/rpc → dev-server（Node + node:sqlite）
dev-server.ts         仅开发用的本地服务器，不打包
```

- **App**：core、SQLite、扫描全在进程内；网络只用于访问 WebDAV 本身。
- **网页版（开发）**：core 跑在 dev-server，浏览器只有界面。因此 WebDAV 不需要开 CORS，密码也不进浏览器；视频与图片经 `/api/media/:accountId` 代理（补鉴权头、透传 Range）。
- **打包**：`client.web.ts` 不进 APK。实测 android 包内搜不到 `/api/rpc`。

播放器始终是原生：`expo-video`（Android 走 ExoPlayer，iOS 走 AVPlayer），OSD 与手势用 RN 组件画在上面。

---

## 3. 技术选型

| 项 | 选择 | 状态 |
|---|---|---|
| 移动端框架 | React Native | 已定 |
| 工程形态 | Expo SDK 58（prebuild，`android/` 不入库） | 已实现（建议项） |
| 数据库 | `expo-sqlite`（原生 SQLite，Web 走 wasm） | 已实现，替换了原建议的 `op-sqlite`：网页调试也能用同一个库 |
| 播放器 | `expo-video`（Android 底层 Media3 ExoPlayer） | 已实现，替换了原建议的 `react-native-video`：随 SDK 版本对齐 |
| 手势 | `react-native-gesture-handler` v3 hooks | 已实现（建议项） |
| 网页版 | 同一套 RN 代码编成 web（react-native-web） | 已实现，当前只用于开发调试 |
| 服务端 | dev-server.ts（Node 22+，tsx 运行） | 已实现，仅开发用 |
| 分发 | R2（`https://r2.skyup.top`） | 已定 |
| 密钥 | Secret Gate（组 `android/jks`、`cf/r2`） | 已定 |
| 包体积 | arm64 单架构 | 建议；本机 release 实测 36.6 MB |

---

## 4. 数据模型

命名上区分两个「源」（**建议**，避免 API 里一路歧义）：

```
Account   视频源 —— 一个 WebDAV 配置（地址 + 凭据 + 扫描根）
Media     媒体文件 —— 一个物理文件（路径、大小、etag、分辨率、音轨、字幕）
Item      作品 —— 番号为准
```

```sql
account(id, kind{webdav}, name, base_url, secret_ref, roots_json, last_scan_at, status)

item(id, code UNIQUE, title, original_title, plot, release_date, duration_min,
     studio, archived_at, created_at, updated_at)   -- archived_at：归档时间，NULL = 未归档

media(id, account_id, remote_path, size, etag, duration_sec,
      width, height, video_codec, audio_codec, audio_ch, subtitle_langs,
      mods_json,                  -- 中字 / 无码 / 4K ……
      probed_at, status)

item_media(item_id, media_id)     -- 普通 1:1；合集文件 1:N

person(id, name)
person_alias(person_id, alias)    -- 艺名
credit(item_id, person_id, role, ord)

tag(id, name) / tag_alias(tag_id, alias) / item_tag(item_id, tag_id)

art(id, item_id, type{poster|fanart|thumb|logo}, remote_url, local_path, width, height)

user_state(item_id, favorite, played, position_ms, updated_at)

bookmark(item_id, media_id, position_sec, thumb, created_at)   -- 打点；thumb 是截图文件名，图存文件

import_payload(id, item_id, origin{nfo}, raw_json, imported_at)
```

规则：

- 导入**只填空字段**，手工改过的自然不被覆盖（已定：元数据以本地库为准）。
- 文件消失标 `missing`，删条目不删收藏与进度（建议）。
- 打点挂作品 + 片源；截图存应用持久目录 `marks/<id>.jpg`，库里只记文件名；同一片源 3 秒内去重（建议）。
- 搜索先 `LIKE` 一列拼接字段，不上 FTS（建议）。
- **厂商**不是独立表，就是 `item.studio` 一列（NFO 的 `<studio>` / `<maker>`），分面按这列去重；NFO 的 `<set>` 仍解析但不入库。
- **归档**只是 `item.archived_at` 一个标记（已定 25、26）。浏览查询统一用「有可用片源且未归档」，只有归档页用「已归档、不要求有片源」；详情与扫描不过滤（建议）。
- **给已有表加列不走版本号**：`setting.schema_version` 只作记录（旧库里记的值曾经落后于实际结构），`Library.open` 按列名探测、缺了才 `ALTER`（建议）。
- **同一次扫描入库的作品 `created_at` 相同**，都等于那次扫描的开始时间；「最近新增」据此认批次，扫描结束时把 `{ accountId, startedAt }` 写进 `setting.last_scan`，成败与取消都写（建议）。

### 番号归一化（建议）

```
文件名/目录名
  → 全角转半角、大写、剥离 [站点水印]
  → 候选正则族：字母-数字 / 日期码 / FC2-PPV / 数字串
  → 评分：前缀白名单、位置、后缀修饰词可分离
  → 归一：统一分隔符、补零
  → 高置信入 item.code；低置信进待确认队列
```

**修饰词不丢**：`中字 / 无码 / 4K / 修复` 落进 `media.mods_json`，不进 key。

---

## 5. 播放器

已定：手势 + 变速 + 前进后退，细节可配。默认值（**建议**）：

| 手势 | 行为 |
|---|---|
| 左半屏上下滑 | 亮度 |
| 右半屏上下滑 | 音量 |
| 左右横滑 | 连续 scrub，拖动只改 HUD，抬手才 seek |
| 单击 | 显隐 OSD |
| 双击中间 | 暂停 / 继续 |
| 长按 500ms | 2x 临时加速，松手复原 |
| 边缘 28dp | 让给系统返回手势 |

OSD：`⏪` `⏩`（步长可配）、倍速、音轨、字幕、比例。

技术点：`seekTo` 抬手才发；已缓存区间 seek 瞬时；远程源高倍速受带宽限制。

---

## 6. 打包与分发

```
push main
  → 算版本：最新 tag patch +1；versionCode = major*10000 + minor*100 + patch
  → fetch-secrets ×2（android/jks、cf/r2）
  → 解码 keystore → expo prebuild → 注入 signingConfig
  → ./gradlew assembleRelease（arm64）
  → 传 APK → 传 latest.json（顺序不能反）
  → 打 tag
```

Secret Gate 组与 key：

| 组 | key | 环境变量 |
|---|---|---|
| `android/jks` | `base64` / `alias` / `password` / `key_password` | `ANDROID_JKS_BASE64` 等 |
| `cf/r2` | `access_key_id` / `account_id` / `bucket` / `public_base_url` / `secret_access_key` | `CF_R2_*` |

R2 布局：

```
https://r2.skyup.top/video-player/android/latest.json
https://r2.skyup.top/video-player/android/v1.2.4/video-player-1.2.4-arm64.apk
```

**红线：签名 keystore 永不更换。** 换了就是 `INSTALL_FAILED_UPDATE_INCOMPATIBLE`，本地库与手工元数据全丢。

---

## 7. 自更新

```json
{
  "versionName": "1.2.4",
  "versionCode": 10204,
  "url": "https://r2.skyup.top/video-player/android/v1.2.4/video-player-1.2.4-arm64.apk",
  "sha256": "…",
  "size": 31234567,
  "notes": "…"
}
```

流程：启动（每日最多一次）→ 比对 versionCode → 弹窗 → 下载到 cache → 校验 sha256 → `getContentUriAsync` + `IntentLauncher` 拉起系统安装器。

- 需要 `REQUEST_INSTALL_PACKAGES`，用户首次要在系统里放行。
- 只升不降。
- iOS 隐藏入口。

---

## 8. 目录

```
repo/
├─ src/
│  ├─ app/             expo-router 页面
│  ├─ core/            纯 TS 逻辑：code / nfo / webdav / scanner / library / update
│  ├─ db/              驱动接口 + expo-sqlite / node:sqlite 两个实现 + 表结构
│  ├─ services/        库单例、凭据、扫描任务、设置、自更新
│  ├─ player/          播放器命令
│  └─ components/      界面组件
├─ scripts/            dev-webdav.mjs（调试用 WebDAV）、patch-android-signing.mjs
├─ .github/workflows/release.yml
├─ docs/
└─ app.config.js
```

---

## 9. 里程碑

| 阶段 | 内容 | 验收 |
|---|---|---|
| M0 | 脚手架 + 三 tab 空壳 + 浏览器可跑 | `pnpm start` 能在浏览器看到界面 |
| M1 | 视频源增删改 + 连接测试 | 能配一个 WebDAV 并连通 |
| M2 | 扫描 + 番号 + SQLite + 网格 | 1000 条能扫完、能翻 |
| M3 | 详情 + 播放 + 手势 + 进度 | 能播、能续播 |
| M4 | 演员 / 厂商 / 标签 / 收藏 / 搜索 | 五个维度可用 |
| M5 | 打包流水线 + 自更新 | 手机能收到并安装新版本 |
| M6 | ~~Jellyfin 导入 + 刮削插件~~ | 已取消（决策 21、22） |

---

## 10. 实现进度（2026-12-10）

| 里程碑 | 状态 | 说明 |
|---|---|---|
| M0 脚手架 | 完成 | Expo SDK 58，三个底部 tab，浏览器可跑 |
| M1 视频源 | 完成（WebDAV） | 增删改、测试连接、密码进系统安全存储；只支持 WebDAV |
| M2 扫描 + 库 | 完成 | 番号识别、NFO、海报配对、增量扫描、missing 标记 |
| 架构分层 | 完成 | backend 纯 TS + src/api/client.{native,web}.ts 平台分离；android 包实测不含 HTTP 客户端 |
| M3 详情 + 播放 | 完成，未上真机 | 片源选择、手势、倍速、进度、续播；浏览器验证过 |
| M4 浏览维度 | 完成 | 继续观看 / 厂商 / 演员 / 标签 / 收藏 / 搜索 |
| M5 打包 + 自更新 | 代码完成，未跑 CI | 本机 release 构建通过（arm64 36.6 MB）；workflow 还没在 GitHub 上跑过 |
| M6 Jellyfin + 刮削 | 已取消 | 刮削交给独立的 mdcz 处理；Jellyfin 暂不接入 |
| 归档 + 首页重排 | 完成，未上真机 | 长按与详情页归档、可撤销、归档页；全部作品置顶随机货架；查看全部收藏在前；最近新增只算上次扫描 |

验证方式：

- `pnpm test`：79 个单测（番号 23 例、NFO、PROPFIND、扫描端到端、库查询、更新清单、归档与排序 26 例、打点与截图文件 13 例）。
- `e2e/`：dufs 托管的真实视频片库，Chrome 跑 28 项检查（含打点 7 项、归档往返 6 项），全部通过。
- 归档与首页另有一段 30 项的浏览器检查（行的顺序、货架随机与稳定、撤销、归档页、收藏在前、空库），对着开发库的副本跑，全部通过。
- 真机：还没装过 APK，手势手感、ExoPlayer 编码兼容、亮度调节、自更新安装、长按菜单、归档后覆盖安装都要在设备上验。

## 11. 未定 / 风险

| 项 | 状态 | 说明 |
|---|---|---|
| 网页版成品形态 | 未定 | Expo web 够不够，还是另写 DOM 版 |
| iOS | 未定 | AVPlayer 不支持 MKV，需外部 VLC 或 VLCKit |
| Windows | 未定 | 先不做，网页版替代；真要做用 Tauri 包 DOM 版 |
| 扫描线程 | 风险 | RN 单 JS 线程，全量扫描会卡交互，需分批让出 |
| 后台扫描 | 限制 | WebView/Hermes 进后台都可能被挂起，定为启动时增量扫描 |
| MKV 编码 | 风险 | ExoPlayer 播不了的（DTS/TrueHD）走外部播放器兜底 |
