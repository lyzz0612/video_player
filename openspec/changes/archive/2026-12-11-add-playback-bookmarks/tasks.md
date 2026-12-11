# Tasks

> 标注约定同 proposal。每条任务后面写的是怎么验证。命令按仓库现状：包管理用 pnpm，装 Expo 依赖一律走 `npx expo install`。

## 1. 依赖与配置

- [x] 1.1 用 `npx expo install expo-image-manipulator` 装依赖，验证 `package.json` 里出现该包且 `pnpm typecheck` 通过
- [x] 1.2 在 `app.config.js` 的 `android` 里加 `allowBackup: false`（已定），验证 `npx expo config --json` 输出里该值为 false

## 2. 数据层：表与库方法

- [x] 2.1 在 `src/backend/schema.ts` 加 `bookmark` 表与索引（不升 `SCHEMA_VERSION`：那行是 `INSERT OR IGNORE`，写了也没人读），新增 `src/backend/bookmark.test.ts`，验证「按旧表结构建好的库再次打开后自动出现 `bookmark` 表」
- [x] 2.2 在 `src/backend/library.ts` 实现 `addBookmark`（事务内按同片源 ±3 秒去重，返回 `{ id, created }`），单测覆盖新建、3 秒内去重返回已有那条、相隔较远正常新建
- [x] 2.3 实现 `removeBookmark`（返回被删行的截图文件名）、`setBookmarkThumb`、`listBookmarkThumbs`，并让 `getItem` 带上按时间升序的 `bookmarks`（含片源状态）；单测覆盖删除返回文件名、删视频源后级联消失、片源缺失时保留、多片源合并排序
- [x] 2.4 在 `docs/tech-plan.md` 的数据模型一节补上 `bookmark` 表，验证文档里的字段与 `schema.ts` 一致

## 3. 接口层：两端实现与文件管理

- [x] 3.1 在 `service.ts`、`src/api/library-api.ts`、`src/api/client.web.ts` 补上四个方法的转发与类型，验证 `pnpm typecheck` 通过，且 dev-server 不改一行就能在浏览器里经 RPC 打出一个点
- [x] 3.2 在 `src/api/client.native.ts` 实现直调：删行之后删文件、启动时清理 `marks/` 下无人引用的文件；「算出该删哪些文件」写成纯函数并单测，验证 `pnpm test` 通过

## 4. 取帧模块与播放页按钮

- [x] 4.1 新建 `src/services/frame-capture.ts`：`captureWithPlayer`、`recapture`、`thumbUri`，模块级同一时间只允许一个取帧，临时播放器在 `finally` 里 `release()`；验证 `pnpm typecheck` 通过
- [x] 4.2 播放页加左中常驻半透明按钮（压在手势层之上，离开系统返回区），接入打点流程与三种提示（已标记 / 已有打点 / 截图失败）；取帧中转圈且不接新打点，播放失败时不显示
- [x] 4.3 播放页支持 `startAt` 路由参数，验证带参数时落在「时间 − 10 秒」、小于 0 时从 0 开始、不带参数时续播行为不变
- [x] 4.4 在 `docs/ui-spec.md` 的播放器一节补上打点按钮，验证描述与实际位置一致
- [ ] 4.5 **真机关口**：构建 APK 装机，对一条真实片源点按钮，验证 `marks/<id>.jpg` 生成且能显示、播放不中断、点按钮不会切换 OSD 或暂停、连点不产生第二条。若 ImageManipulator 不接受 expo-video 的图片引用，按 `design.md` 的退路处理后再继续

## 5. 详情页打点条

- [x] 5.1 在播放 / 收藏按钮下方实现横向单行卡片（16:9、高 64dp、左下角时间徽标），没有打点整块不渲染；验证浏览器里无打点的作品不出现该区块
- [x] 5.2 实现点击卡主体起播（用该打点自己的片源）与右上角 `×` 直接删除，验证浏览器里起播的路由参数正确、删除后列表即时更新
- [x] 5.3 实现无图卡的状态：片源可用显示 `↻`、片源缺失显示「片源已失效」、重试中转圈且其余 `↻` 不可点、Web 端不显示 `↻`；重试成功后显示截图，失败弹出原因提示
- [x] 5.4 在 `docs/ui-spec.md` 的详情页一节补上打点条，并记一句 Android 自动备份已关闭
- [ ] 5.5 真机验证：打点后返回详情页看到新卡与截图；删除后文件一并消失；断网时打点留下无图卡，联网后点 `↻` 补出截图

## 6. 集成检查

- [x] 6.1 e2e 脚本补三项检查（打点条渲染、删除、从打点起播的路由参数），验证全流程通过且浏览器控制台无报错
- [x] 6.2 跑 `pnpm lint`、`pnpm typecheck`、`pnpm test`，验证三者全部通过

## Workflow follow-up

- 真机验收通过、随发版带出后归档本变更。
