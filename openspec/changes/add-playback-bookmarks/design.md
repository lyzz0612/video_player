# Design

> 动机见 `proposal.md` 的 Why，行为约束见 `specs/`，这里只写怎么做。标注约定同 proposal：**已定** / **建议**。

## Context

- 一份业务代码两种宿主：`src/backend`（纯 TS，同时跑在 APK 与 Node）+ `src/api/client.{native,web}.ts`（Metro 按平台选一个）。`src/backend` 因此不能 import 任何 Expo 模块。
- 播放页是 `expo-video` 的 `useVideoPlayer` + `VideoView`，OSD 与手势用 RN 画在上面（`react-native-gesture-handler` v3 的 hooks）。手势已占满：单击、双击中间、长按、横滑、竖滑。
- 库是幂等建表（`Library.open()` 每次启动执行 `SCHEMA_SQL`），没有迁移框架。
- 原生工程是 CNG：CI 每次 `expo prebuild --clean`，`android/` 不入库。
- 取证得到的事实（SDK 58，读的是装在仓库里的版本的源码与[官方文档](https://docs.expo.dev/versions/v58.0.0/sdk/video/)）：
  - `player.generateThumbnailsAsync(times, { maxWidth })` 仅 Android / iOS，返回的是**内存里的原生图片引用**，不是文件。
  - Android 实现是另建 `MediaMetadataRetriever`，`setDataSource(uri, headers)` **带了播放源的鉴权头**，但**另开一路网络连接**，不复用播放缓冲，也不碰 ExoPlayer，所以不打断播放。
  - 播放器一构造 `uncommittedSource` 就是传入的源，取帧只读这个字段，**不依赖播放状态**。所以 `createVideoPlayer(source)` 建一个不挂画面的临时播放器就能取帧。
  - `expo-image-manipulator` 的 `manipulate()` 接受 `SharedRef<'image'>`，`ImageRef.saveAsync()` 写出 JPEG，但落在 **cache 目录**（系统可清）。
  - `expo-file-system` 的 `Paths.document` 是不会被系统清理的持久目录，`File.move()` 可用。
- 备份：Expo 默认插件链里的 `withAllowBackup` 在配置没写时写 `true`；本地 `android/` 不是 prebuild 产物，不能用来判断发布包的行为。

## Goals / Non-Goals

**Goals:**

- 播放页取帧与详情页重试共用一个模块，两条路径的行为一致。
- `src/backend` 保持纯 TS；文件读写只存在于 APK 这一端。
- 覆盖安装即升级：只加表、不改旧表，旧版本的数据一行不动。
- 取帧任何一步失败都不影响「打点」本身。

**Non-Goals:**

- 进度条上画打点刻度、修改打点时间、打点的云同步。
- Web 端截图（Web 只用于开发调试）。
- 自写原生模块（用户明确不喜欢 Kotlin，且要原生代码越少越好）。
- 抽象出可替换的「文件存储」接口。

## Decisions

### 1. 截图存文件，库只存文件名（已定）

`<Paths.document>/marks/<bookmarkId>.jpg`，`bookmark.thumb` 存文件名。

- 备选「base64 存进 SQLite」被否：用户讨厌资源入库；而且 `getItem` 会随打点数变重。
- 用编号做文件名：天然唯一，不用处理重名与非法字符。

### 2. 文件归 `client.native.ts`，后端只认字符串（建议）

- `Library` / `service` 只有纯数据方法：增、删、回填文件名、列出全部文件名。`removeBookmark` 把被删行的 `thumb` 返回给调用方。
- `client.native.ts` 是 APK 的组装点（凭据的 SecureStore 实现也在这里接入），由它负责：删行之后删文件、启动时清孤儿。
- 备选「往 service 注入一个文件存储接口」被否：只有一个实现，属于过早抽象。
- 备选「让界面自己删文件」被否：级联删除发生在库里，界面不知道，孤儿没人管。
- Web 端永不产生文件，`client.web.ts` 只是把新方法转发成 RPC。

### 3. 表结构（建议）

```sql
CREATE TABLE IF NOT EXISTS bookmark (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id      INTEGER NOT NULL REFERENCES item(id)  ON DELETE CASCADE,
  media_id     INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  position_sec REAL NOT NULL,
  thumb        TEXT,          -- 文件名 <id>.jpg；NULL = 没图
  created_at   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bookmark_item ON bookmark(item_id, position_sec);
```

- 挂片源：时间戳只对同一个文件有意义，同一作品的多个片源、分段能差好几分钟。
- 两个外键都级联：作品或片源没了，打点没有意义；片源只是 `missing` 时行还在。
- 不存失败原因：矮卡上放不下，失败当时用 HUD 提示即可。

### 4. 取帧落盘模块 `src/services/frame-capture.ts`（建议）

两个入口，一条落盘路径：

```
captureWithPlayer(player, bookmark)      播放页用，拿现成的播放器
recapture(bookmark)                      详情页用，建临时播放器
        │                                   │
        │                                   └─ resolveMedia → createVideoPlayer(source) → 取完 release()
        ▼
player.generateThumbnailsAsync([positionSec], { maxWidth: 480 })
        ▼
ImageManipulator.manipulate(图片引用).renderAsync().saveAsync({ format: JPEG, compress: 0.8 })
        ▼                                         落在 cache
File.move → <Paths.document>/marks/<id>.jpg
        ▼
api.setBookmarkThumb(id, '<id>.jpg') → notifyLibraryChanged
```

- 模块级只允许一个取帧在进行：取帧会和播放抢 NAS 带宽，并行没有好处。
- 详情页的临时播放器取完必须 `release()`，放在 `finally` 里；不带缓存，避免白占视频缓存。
- 同模块导出 `thumbUri(fileName)`：原生返回 `file://` 地址，Web 返回 `null`。两个页面都用它渲染。
- 不把播放器实例塞进 `LibraryApi`：接口层只传纯数据，`expo-video` 的类型不出 `src/services` 与页面。
- `startAt` 作为播放页的路由参数：传了就用它（最小 0），没传走原有的续播逻辑。打点起播因此会覆盖续播位置，这是预期行为。

### 5. 常驻按钮怎么和手势共存（建议）

- 按钮是普通 `Pressable`，在手势层**之后**渲染（压在上面），自己吃掉触摸。实现最简单，不碰现有手势树。
- 代价：从按钮身上起手的滑动不触发亮度 / 进度，留一个 44dp 的盲区，已接受。
- 离左边缘留一点距离，不进系统返回手势区。
- 真机上若发现点按钮会连带触发全屏的单击 / 双击，退路是把按钮做成一个 tap 手势，并进现有的 `useSimultaneousGestures` / `useExclusiveGestures` 组合，与滑动同时、与单击双击互斥。

### 6. 播放页的打点流程（建议）

```
点按钮
  ├─ 取帧进行中 → 忽略（按钮本来就是转圈）
  └─ api.addBookmark(itemId, media.id, player.currentTime)
        ├─ 3 秒内已有 → 返回已有那条 → HUD「已有打点 23:41」，不取帧
        └─ 新建 → HUD「已标记 23:41」→ captureWithPlayer
              ├─ 成功 → notifyLibraryChanged
              └─ 失败 → HUD「已标记 23:41，截图失败，可在详情页重试」
```

- 去重放在库方法里（`WHERE media_id = ? AND ABS(position_sec - ?) <= 3`），读和写在同一个事务里。
- 用户在取帧完成前退出播放页：播放器被释放，取帧会失败，走失败分支，打点留在详情页等重试。

### 7. 详情页的打点条（建议）

- 放在播放 / 收藏按钮下面、片源上面——它是第二种「开始播放」的入口。
- 一个横向 `ScrollView`，卡 16:9、高 64dp，时间徽标压在左下角。
- 动作放角落，主体只管播：右上角 `×` 常驻半透明；左上角 `↻` 只在没图时出现，命中区域只有图标附近。
- 卡片状态由数据推出来，不需要额外的状态列：有 `thumb` → 显示图；没 `thumb` 且片源 `ok` → `↻`；没 `thumb` 且片源 `missing` →「片源已失效」；正在重试的那张 → 转圈。
- 删除、重试完成后调 `notifyLibraryChanged()`，页面靠现有的 `useLibraryQuery` 重查。

### 8. 关闭 Android 自动备份（已定）

`app.config.js` 的 `android` 里加 `allowBackup: false`。CI 每次 prebuild 都会带上；要本地包一致，需要重新 prebuild 本地的 `android/`。

## Risks / Trade-offs

- [ImageManipulator 不接受 expo-video 的图片引用] → 文档写支持、类型也吻合，但没实跑过。**实施时第一件事就是在真机上验这一步**。不行的话退路依次是：用 expo-image 自带的写缓存接口再挪文件；再不行才谈原生模块（用户不喜欢 Kotlin，尽量避免）。
- [点按钮连带触发全屏单击 / 双击] → 决策 5 的退路。
- [临时播放器泄漏或残留] → `finally` 里 `release()`；模块级单飞；详情页同一时间只允许一个重试。
- [取帧慢或失败] → `MediaMetadataRetriever` 对 moov 在文件尾部的封装可能要多读一些数据。失败不影响打点，详情页可重试。
- [取帧与播放抢带宽] → 弱网下可能顿一下；单飞 + 480 像素上限把影响压到最小。
- [级联删除留下孤儿文件] → 启动时列目录，删掉库里没有引用的文件。
- [关闭备份后换机不恢复] → 已知并接受；覆盖升级不受影响。
- [本地 `android/` 与发布包不一致] → 本地那份不是 prebuild 产物（包名还是模板的 `com.app`）。本功能不处理这件事，但真机验收要知道：本地包和 CI 包是两个应用身份。

## Migration Plan

- 只加一张表和一个新目录，旧版本升级后由幂等建表自动补上；旧数据一行不改。
- 回滚到旧版本：旧版本不认识新表与 `marks/` 目录，会原样留着，不报错。
- 随下一次合入 master 的常规发版带出。

## Open Questions

- 卡片与时间徽标的具体配色、圆角，实施时按 `docs/ui-spec.md` 的现有风格微调，不影响规格。
- 「回跳 10 秒」以后要不要做成设置项：现在写死，等用下来再说。
