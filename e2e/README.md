# 端到端测试（真实视频）

用公开测试视频搭一个 Kodi 风格的片库目录，交给 [dufs](https://github.com/sigoden/dufs) 当 WebDAV 服务器，再用本机 Chrome 跑完整流程。

测试跑在**独立实例**上（dev-server 8100 + `data-e2e/` + expo web 8082），不碰平时用的 `data/`。

## 准备（一次）

```powershell
cd e2e
npm install                                   # 只装 playwright-core，用本机 Chrome
pwsh ./fetch-media.ps1 -Dir D:\vp-media       # 下载约 70MB 测试视频
node make-library.mjs                         # 生成 D:\vp-library：番号目录、NFO、从视频截帧的海报
```

dufs 从 GitHub Releases 下单个 exe 即可，放到 `D:\vp-tools\dufs.exe`。

## 运行

```powershell
# 终端 1：常驻的测试片库
D:\vp-tools\dufs.exe D:\vp-library -p 8091 --enable-cors -a 'dev:dev@/:rw' -a '@/:ro'

# 终端 2：一套独立实例跑检查，结束后自动清理
cd e2e; pwsh ./run.ps1
```

## 覆盖的检查

| 检查 | 片库里的对应样本 |
|---|---|
| 测试连接、保存并扫描 | dufs 的真实 PROPFIND 响应 |
| 番号识别 | `ssis00102.mp4`、`[ThZu.Cc]ssis-103 4K.mp4`、`midv202 中文字幕.mp4`、`heyzo_2201.mp4`、`FC2-PPV-3012345.mp4` |
| 识别不了的不建档 | `家庭录像 2020.mp4` |
| 分段合并成一个作品、两个片源 | `CAWD-501-cd1.mp4` + `CAWD-501-cd2.mp4` |
| 修饰词 | `ABF-301-UC.mp4` → 无码 · 中字 |
| 播放时间前进 | H.264 MP4（17MB）、MKV、WebM、HEVC MP4 |
| 横滑：拖动中不 seek，抬手跳转 | ABF-301 |
| 进度保存、继续观看行 | 播放后回详情页与首页 |
| 长按归档、撤销提示条、归档页恢复 | ABF-301 |
| 打点：按钮位置、不打断播放、详情页打点条、起播提前量、上 / 下一个打点跳转、删除 | ABF-301（浏览器不取帧，验的是无图状态） |
| 设置二级页 | 播放设置改动后首页摘要更新 |

浏览器里能播 HEVC 与 MKV 取决于本机 Chrome 的解码能力；真机上走 ExoPlayer，编码兼容性要另外测。