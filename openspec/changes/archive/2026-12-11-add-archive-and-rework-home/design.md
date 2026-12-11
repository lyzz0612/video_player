# Design

## Context

动机见 proposal.md。下面只列决定做法的现状，都是读代码和开发库得到的：

- **可见性条件没有收敛。** `library.ts` 里的 `VISIBLE`（至少一个可用片源）只用在 `listItems`、`countItems`、`listFacets`、`listStudioFacets` 四处；`countFacets`、`findFacetCover`、`findStudioCover` 没有它。后者是现存的缺陷：演员只出现在已丢失的作品里时，演员总数会比列表里的人数多。
- **版本号不可信。** `schema.ts` 的 `SCHEMA_VERSION = 3` 只被写进 `setting`，从不比较；开发库里记的值是 `1`。`CREATE TABLE IF NOT EXISTS` 不会给已存在的表加列，所以给 `item` 加列必须自己探测。
- **首页的结构。** `HomeView` 一次查出各行数据；`最近新增` 行的「查看全部」跳到 `/browse/all`，而那里实际查的是 `recent`（最新入库的 12 部），页面标题却叫「全部作品」。
- **同一次扫描入库的作品 `created_at` 完全相同**，都等于那次扫描的开始时间（`scanAccount` 的 `startedAt` 一路作为 `now` 传进 `importMedia`），入库后不再变。
- **任何库变更都会让首页整体重查**（`notifyLibraryChanged`）。收藏、存进度都会触发，所以随机抽样必须带一个在浏览期间稳定的 seed，否则牌面会被洗掉。
- **组件现状。** `components/ui.tsx` 没有底部菜单和提示条；详情页的全屏看图已经用 `Modal`，浏览器里可用。`ItemCard` 没有「是否归档」「是否有可用片源」这两个信息。
- **约束。** `src/backend` 同时跑在 Node（单测、dev-server）和 APK 里，必须保持不依赖 Expo 模块；界面逻辑要能在浏览器里测试。

## Goals / Non-Goals

**Goals:**

- 所有浏览查询共用同一个可见性条件，归档与「文件丢失」在一处定义。
- 归档只写一个字段，不引入迁移框架。
- 首页的改动不新增路由文件，落地页沿用 `/browse/[kind]`。
- 货架的随机只影响首页两条货架，不影响任何点开后的列表。

**Non-Goals:**

- 不做按版本号迁移，也不补读 `setting.schema_version`。
- 不把归档同步到远端，不删除远端文件。
- 不做全量列表的随机排序。
- 不做归档页内的搜索、批量操作。

## Decisions

### D1. 归档标记放在 `item.archived_at`

时间戳，`NULL` 表示未归档。

| 候选 | 结论 | 原因 |
|---|---|---|
| `item.archived_at` | 采用 | `item i` 这个别名在每条浏览查询里都在，加条件最直接；时间戳让归档页天然能按归档时间排序 |
| `user_state.archived` | 不用 | 语义上更贴切，但 `listFacets` 一族没有连接 `user_state`，要多处加子查询 |
| 单独的「已归档番号」表 | 不用 | 只在「删除视频源后归档仍保留」这个场景下有价值，为此多一张表不值 |
| `setting` 里存番号列表 | 不用 | 每次操作重写整段 JSON，查询要绕 `json_each` |

「文件丢失后回来仍是归档」不需要额外代码：`markMissing` 只改片源状态，`importMedia` 按番号找到同一个作品，`fillItem` 全是只填空的 `COALESCE`，都不会碰这一列。删除视频源时只属于它的作品会被整行删除，归档记录随之消失，与「删源连收藏、进度一起清」是同一口径。

### D2. 加列用幂等探测，不用版本号

`Library.open` 在建表之后执行 `PRAGMA table_info(item)`，没有 `archived_at` 就 `ALTER TABLE item ADD COLUMN archived_at INTEGER`。两次启动、新旧库都走同一条路，不读也不依赖那个已经失真的版本号。顺手把 `setting.schema_version` 写成真实值，仅作记录。

### D3. 可见性收敛成一个条件

```
HAS_MEDIA   至少有一个状态为 ok 的片源
ACTIVE      HAS_MEDIA AND i.archived_at IS NULL     ← 所有浏览查询
ARCHIVED    i.archived_at IS NOT NULL               ← 只有归档页用，不要求有片源
```

- 列表与计数：除归档页外一律用 `ACTIVE`。
- 分面：`listFacets`、`listStudioFacets`、`findFacetCover`、`findStudioCover`、`countFacets` 全部加 `ACTIVE`，一并修掉计数与列表口径不一致的老问题。
- 视频源页的作品数同样不计已归档。
- 不过滤的：`getItem`（归档页要点进详情）、`getMedia`、`resolveMedia`、扫描用的 `listKnownMedia`。扫描照常处理已归档作品，否则 `seen_at` 不刷新会被判成丢失。

### D4. 菜单和提示条做成全局组件

底部菜单和提示条各用一个模块级的 store（与扫描进度 `publishScanState` / `useScanState` 同一种写法），宿主挂在根布局 `src/app/_layout.tsx`。海报卡直接调 `openItemActions(item)`，不用在六个用到网格的页面里层层传回调。

不用 `ActionSheetIOS`：浏览器里没有它。菜单用 `Modal` 实现，和详情页看图一样。

菜单内容随作品状态变化：

```
未归档   [收藏 / 取消收藏] [归档]
已归档   [取消归档]
```

提示条单槽位，后一条替换前一条并重置计时，默认停留 5 秒，动作是「撤销」。撤销就是用操作之前的状态再调一次 `setArchived`，没有别的状态需要回滚。

### D5. 归档页和「最近新增」落地页复用 `/browse/[kind]`

`toFilter` 增加两种 `kind`：`archived`（已归档）、`lastScan`（上次扫描新增）。不新建路由文件，长按、分页、标题带总数这些都是现成的。

### D6. 「上次扫描」的批次标识复用 `created_at`

`scanAccount` 接受外部传入的 `startedAt`（缺省自己取），`service.scanStart` 在启动扫描时先记下它，并在扫描结束时（成功、失败、取消都算）写入 `setting.last_scan = { accountId, startedAt }`。

```
最近新增的列表   WHERE ACTIVE AND i.created_at = startedAt
最近新增的数量   同上计数
```

不新增列，也不存新增作品的 id 列表。前提是 `importMedia` 建作品时继续用扫描开始时间当 `created_at`，在代码里注明并用单测钉住。

「上次扫描」取全局最后一次：同一时间只有一个扫描槽，定义没有歧义。

### D7. 货架抽样用带 seed 的过滤，不用 `ORDER BY RANDOM()`

新增过滤 `{ kind: 'sample', seed, batch? }`，不分页：

```sql
WHERE <ACTIVE> [AND i.created_at = ?]        -- batch 给定时只在上次扫描那批里抽
ORDER BY (CAST(i.id * ? AS INTEGER) % 4294967296) / 256, i.id
LIMIT ?
```

第二个参数是乘数 `A`，由 seed 在 TypeScript 里算出：`A = ((seed * 1103515245 + 12345) % 2147483648) | 1`。

- 不用 `ORDER BY RANDOM()`：每次查询重新掷骰子，收藏一下牌面就换了。
- seed 在进入「全部」分段时抽一次，存在 ref 里。收藏、存进度引起的重查用同一个 seed，顺序不变；切走再回来、重开应用才换。从详情页返回不换，和「返回回到原位置」一致。
- 乘数决定排列。在开发库（32 部）上实测：8 个 seed 得到 8 种不同的顺序。注意 seed 不能只是加到结果上——`(id * K + seed) % P` 只做平移，实测不同 seed 的顺序完全相同。
- 乘积先 `CAST` 成整数再取模：node:sqlite 把 JS 数字绑成 REAL，不 `CAST` 的话整数运算会变成浮点运算；`CAST` 之后无论驱动怎么绑定都是同一种顺序（已在开发库上对照验证）。
- 每条货架取 12 部（与现在一致）。

### D8. 固定排序在 `buildFilter` 一处统一加

每个维度的 `ORDER BY` 前面加 `us.favorite DESC`。没有收藏记录时 `us.favorite` 是 `NULL`，降序时自然排在最后，不用额外处理（已在开发库上验证）。继续观看、收藏页、归档页、抽样不加。

### D9. `ItemCard` 增加两个字段

`archived`（是否已归档，菜单据此决定显示哪一项）和 `available`（是否有可用片源，归档页据此直接画番号占位，不去请求已经不存在的图片）。`accountId` 改为优先取可用的片源。

### D10. 详情页的归档按钮

放在导航栏右侧，图标在归档与取消归档之间切换。操作之后留在当前页，提示条照常出现。

## Risks / Trade-offs

- [长按与滚动冲突] → `Pressable` 的长按默认 500 毫秒，手指移动把响应交给滚动后长按会被取消（已对照 `Pressability.js` 确认）。这是系统列表的常规行为，真机上如果觉得难触发，调小 `delayLongPress`。
- [抽样要扫描全部候选作品] → 每次进入首页对全部未归档作品做一次算术排序。万级以内是毫秒级；库更大时改成先抽 id 再查。
- [提示条被底部 tab 栏挡住] → 宿主在根布局，底部偏移取安全区加 tab 栏高度。它也会盖在全屏播放器上，但归档操作不会在播放页发生。
- [收藏后作品跳位] → 在全量网格里长按收藏，那张牌会移到前面。这是「收藏的排前面」的直接后果，规格里已写明。
- [`last_scan` 与 `created_at` 的耦合] → 以后如果有人改了建作品时的时间来源，「最近新增」会变空。靠注释和单测守住。
- [扫描中途进程被杀] → 结束时的记录不会写，「最近新增」停留在上一次扫描。可接受。
- [回滚] → 旧版本不认识 `archived_at`，但读写都是按列名，多一列不影响启动；`setting.last_scan` 是多余的键。回滚后唯一的可见变化是已归档作品重新出现在列表里。

## Migration Plan

没有专门的迁移步骤。覆盖安装后第一次启动，`Library.open` 探测并补列；新装的库由建表语句直接带上。开发库 `data/library.db` 走同一条路。

## Open Questions

- 提示条停留时长先定 5 秒，真机上看手感再调。
- 货架取 12 部是按手机宽度定的，平板和宽屏下是否要多取，等看到实际效果再说。
