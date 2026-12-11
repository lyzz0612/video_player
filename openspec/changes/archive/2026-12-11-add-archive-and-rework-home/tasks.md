# Tasks

## 1. 数据层：归档标记与旧库补列

- [x] 1.1 在 `src/backend/schema.ts` 的 `item` 建表语句里加 `archived_at INTEGER`，`SCHEMA_VERSION` 改为 4；验证：单测新开一个内存库，`PRAGMA table_info(item)` 含 `archived_at`
- [x] 1.2 在 `Library.open` 里用 `PRAGMA table_info(item)` 探测，缺列则 `ALTER TABLE item ADD COLUMN archived_at INTEGER`；验证：单测先建一张没有该列的旧 `item` 表再 `open`，列被补上，再 `open` 一次不报错；用 `data/library.db` 的副本起 dev-server 不报 `no such column`
- [x] 1.3 `Library.setArchived(itemId, archived)`：归档写当前时间，取消置回 `NULL`；验证：单测归档后 `getItem` 的 `archived` 为真，取消后为假

## 2. 数据层：可见性、排序与抽样

- [x] 2.1 把可见性收敛成 `ACTIVE` / `ARCHIVED` 两个条件，`listItems`、`countItems` 按维度选用（归档页用 `ARCHIVED`）；验证：单测归档一部作品后，全部、收藏、继续观看、搜索的计数都不含它，归档列表包含它，`getItem` 仍能取到
- [x] 2.2 给 `listFacets`、`listStudioFacets`、`findFacetCover`、`findStudioCover`、`countFacets` 和视频源的作品数补上 `ACTIVE`；验证：单测里让某演员只剩已归档或已丢失的作品，`countFacets('person')` 与 `listFacets('person')` 的人数一致；标签封面不取已归档作品
- [x] 2.3 `ItemFilter` 新增 `lastScan`、`archived`、`sample`（带 `seed`，可选 `batch`）；`recent` 留到首页改完再删；验证：`pnpm typecheck` 通过
- [x] 2.4 在 `buildFilter` 里统一加 `us.favorite DESC`（继续观看、收藏、归档、抽样除外），`lastScan` 组内按番号；验证：单测收藏两部后全部列表的前两部是它们、其余按番号；演员列表收藏在前、组内发行日期从新到旧；`listItems(all, 2, 0)` 与 `listItems(all, 2, 2)` 没有重复
- [x] 2.5 `ItemCard` 加 `archived` 与 `available`，`accountId` 优先取可用片源；验证：单测里片源全部丢失的作品 `available` 为假
- [x] 2.6 实现抽样查询（design D7 的 SQL，乘数在 TypeScript 里算）；验证：单测里同一个 seed 两次查询顺序相同，换 seed 顺序不同，`batch` 只在上次扫描那批里抽

## 3. 数据层：记录上次扫描

- [x] 3.1 `ScanOptions` 增加 `startedAt`（缺省取当前时间），`scanAccount` 里建作品与标记丢失都用它，并在 `importMedia` 注明作品的 `created_at` 就是扫描开始时间；验证：`src/backend/scanner.test.ts` 现有用例全过
- [x] 3.2 `Library.setLastScan` / `getLastScan`，存 `setting.last_scan`；验证：单测写入后读回一致
- [x] 3.3 `service.scanStart` 启动时取 `startedAt` 传入，结束时不论成功、失败、取消都写 `setLastScan`；验证：`scanner.test.ts` 新增用例——扫描后记下批次，`countItems({ kind: 'lastScan' })` 等于本次新增数，再扫一次无新增后为 0；dev-server 上取消一次扫描后 `getLastScan` 仍有值

## 4. 接口层

- [x] 4.1 `library-api.ts`、`service.ts` 增加 `setArchived`、`getLastScan` 并导出新的类型；验证：`pnpm typecheck` 通过
- [x] 4.2 `client.native.ts`、`client.web.ts` 转发两个新方法；验证：`pnpm typecheck`、`pnpm lint` 通过；浏览器里经 dev-server 调用 `getLastScan` 有返回

## 5. 界面：底部菜单与提示条

- [x] 5.1 新增 `src/components/sheet.tsx`（模块级 store 与宿主，`Modal` 实现，点遮罩或按返回关闭）和 `src/components/item-actions.ts`（`openItemActions(item)`、`archiveWithUndo`）；验证：浏览器里长按海报能弹出菜单，点遮罩关闭，控制台无报错
- [x] 5.2 新增 `src/components/toast.tsx`：模块级 store、`showToast` 与宿主，单槽位、5 秒、可带「撤销」；验证：浏览器里出现提示条、5 秒后消失、点「撤销」触发回调
- [x] 5.3 在 `src/app/_layout.tsx` 挂载两个宿主，提示条避开底部 tab 栏与安全区；验证：三个 tab 和详情页里提示条都不被遮挡
- [x] 5.4 `PosterCard` 加长按：按 `archived` 决定菜单里是「归档」还是「取消归档」，动作后刷新库并弹提示条；`available` 为假时画番号占位；验证：浏览器里归档后卡片从列表消失并出现「已归档 · 番号 撤销」，点撤销后回到原位

## 6. 界面：详情页与落地页

- [x] 6.1 详情页导航栏右侧加归档 / 取消归档按钮，操作后留在当前页；验证：点归档后图标切换并出现提示条，返回列表时该作品已不在
- [x] 6.2 `/browse/[kind]` 的 `all` 改为查全部作品（固定排序），并支持 `archived` 与 `lastScan`；验证：`/browse/archived` 按归档时间从新到旧列出、标题带总数，长按取消归档后从页面消失；`/browse/lastScan` 恰好是上次扫描新增的作品

## 7. 首页重排与文档

- [x] 7.1 `HomeView` 按新顺序排列六行（全部作品、继续观看、厂商、标签、最近新增、已归档），seed 在进入分段时抽一次并存在 ref 里，同时删掉不再使用的 `recent`；验证：浏览器里六行顺序正确，库为空时不显示任何行，`pnpm typecheck` 通过
- [x] 7.2 全部作品行：显示总数、随机货架、「查看全部」到 `/browse/all`；验证：切换分段再回来货架换了，收藏后货架不变，从详情页返回货架不变
- [x] 7.3 最近新增行（标数量、随机货架、「查看全部」到 `/browse/lastScan`）与已归档入口行（数量大于 0 才出现）；验证：上次扫描没有新增时最近新增行消失；归档一部后出现「已归档 · 1」，全部恢复后消失
- [x] 7.4 同步 `docs/ui-spec.md`（§1 结构、§3 页面清单）与 `docs/tech-plan.md`（已定决策表）；验证：文档里的行顺序、归档规则与实现一致，只有用户拍板的条目标「已定」

## 8. 集成检查

- [x] 8.1 `e2e/run-real.mjs` 补一项归档往返检查（长按归档 → 首页出现已归档入口 → 进归档页取消归档）；验证：按 `e2e/README.md` 跑 `run.ps1`（这台机器只有 Windows PowerShell 5.1，用 `powershell -NoProfile -ExecutionPolicy Bypass -File .\run.ps1`），28 项全部 PASS 且 console errors 为 0
- [x] 8.2 自动化校验：`pnpm test`、`pnpm typecheck`、`pnpm lint` 全过，浏览器里实测归档往返、撤销、首页各行与排序
- [ ] 8.3 真机验收（需要用户）：Android 开发包上长按菜单能弹出、提示条不被 tab 栏遮挡、覆盖安装后原有的作品、收藏、进度都在

## Workflow follow-up

- 真机验收通过后归档本变更。
