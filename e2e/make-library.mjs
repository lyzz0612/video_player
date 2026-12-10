// 用真实视频文件搭一个 Kodi 风格的片库目录，交给真正的 WebDAV 服务器（dufs）托管。
// 海报 / 背景图：在 Chrome 里加载视频、截取一帧画到 canvas 上，再叠番号排版。
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const MEDIA = process.env.VP_MEDIA ?? 'D:/vp-media';
const ROOT = process.env.VP_LIBRARY ?? 'D:/vp-library';

const clips = fs.readdirSync(MEDIA).filter((name) => /\.(mp4|mkv|webm)$/.test(name));
const actors = ['三上悠亜', '河北彩花', '楓カレン', '小湊よつ葉', '新ありな', '桃乃木かな'];
const genres = ['剧情', '单体作品', '高画质', '偶像', '中文字幕', '恋爱'];
const studios = ['S1', 'MOODYZ', 'PRESTIGE', 'IDEA POCKET'];
const titles = ['夏日的约定', '雨夜车站', '屋顶上的风', '第二颗纽扣', '海边的信', '放学后的教室', '最后一班电车', '十月的花', '遥远的回声'];

// 每条：番号、目录、视频文件名（故意混杂真实世界里的命名）、对应素材、是否有 NFO / 海报
const plan = [
  { code: 'SSIS-101', dir: 'SSIS/SSIS-101', file: 'SSIS-101-C.mp4', clip: 'bbb-h264-720.mp4', nfo: true, set: '夏日回忆' },
  { code: 'SSIS-102', dir: 'SSIS/SSIS-102', file: 'ssis00102.mp4', clip: 'jellyfish-h264-720.mp4', nfo: true, set: '夏日回忆' },
  { code: 'SSIS-103', dir: 'SSIS/SSIS-103', file: '[ThZu.Cc]ssis-103 4K.mp4', clip: 'sintel-h264-720.mp4', nfo: true },
  { code: 'MIDV-201', dir: 'MIDV/MIDV-201', file: 'MIDV-201.mkv', clip: 'bbb-720.mkv', nfo: true, set: '偶像特辑' },
  { code: 'MIDV-202', dir: 'MIDV/MIDV-202', file: 'midv202 中文字幕.mp4', clip: 'sample-30s.mp4', nfo: true, set: '偶像特辑' },
  { code: 'ABF-301', dir: 'ABF/ABF-301', file: 'ABF-301-UC.mp4', clip: 'sample-1280x720.mp4', nfo: true },
  { code: 'ABF-302', dir: 'ABF/ABF-302', file: 'ABF-302.webm', clip: 'flower.webm', nfo: true },
  { code: 'IPZZ-401', dir: 'IPZZ/IPZZ-401', file: 'IPZZ-401.mp4', clip: 'bbb-h265-720.mp4', nfo: true },
  // 分段：同一番号两个文件
  { code: 'CAWD-501', dir: 'CAWD/CAWD-501', file: 'CAWD-501-cd1.mp4', clip: 'flower.mp4', nfo: true, nfoName: 'CAWD-501.nfo' },
  { code: 'CAWD-501', dir: 'CAWD/CAWD-501', file: 'CAWD-501-cd2.mp4', clip: 'jellyfish-h264-720.mp4', nfo: false },
  // 散片：只有文件名
  { code: 'FC2-PPV-3012345', dir: '散片', file: 'FC2-PPV-3012345.mp4', clip: 'sintel-h264-720.mp4', nfo: false },
  { code: 'HEYZO-2201', dir: '散片', file: 'heyzo_2201.mp4', clip: 'bbb-h264-720.mp4', nfo: false },
  { code: null, dir: '散片', file: '家庭录像 2020.mp4', clip: 'flower.mp4', nfo: false },
];

fs.rmSync(ROOT, { recursive: true, force: true });

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const page = await browser.newPage();
await page.goto('about:blank');

/**
 * 截一帧并排版成图片（poster 2:3 竖版，fanart 16:9 横版），返回 JPEG 字节。
 */
async function renderArt(clipPath, code, kind, seed) {
  const bytes = fs.readFileSync(clipPath).toString('base64');
  const mime = clipPath.endsWith('.webm') ? 'video/webm' : 'video/mp4';
  const dataUrl = await page.evaluate(
    async ({ bytes, mime, code, kind, seed }) => {
      const blob = new Blob([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], { type: mime });
      const video = document.createElement('video');
      video.muted = true;
      video.src = URL.createObjectURL(blob);
      await new Promise((resolve) => (video.onloadeddata = resolve));
      video.currentTime = Math.min(video.duration * 0.4, 4 + seed);
      await new Promise((resolve) => (video.onseeked = resolve));
      const [w, h] = kind === 'poster' ? [600, 900] : [1280, 720];
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const ctx = canvas.getContext('2d');
      // 按覆盖方式裁切
      const scale = Math.max(w / video.videoWidth, h / video.videoHeight);
      const dw = video.videoWidth * scale;
      const dh = video.videoHeight * scale;
      ctx.drawImage(video, (w - dw) / 2, (h - dh) / 2, dw, dh);
      if (kind === 'poster') {
        const fade = ctx.createLinearGradient(0, h * 0.55, 0, h);
        fade.addColorStop(0, 'rgba(14,13,11,0)');
        fade.addColorStop(1, 'rgba(14,13,11,0.92)');
        ctx.fillStyle = fade;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#f2a33a';
        ctx.fillRect(40, h - 150, 120, 4);
        ctx.fillStyle = '#f2ecdf';
        ctx.font = 'bold 76px "Arial Narrow", Arial';
        ctx.fillText(code, 40, h - 70);
      }
      return canvas.toDataURL('image/jpeg', 0.85);
    },
    { bytes, mime, code, kind, seed },
  );
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}

for (const [index, entry] of plan.entries()) {
  const dir = path.join(ROOT, '影片', entry.dir);
  fs.mkdirSync(dir, { recursive: true });
  const clip = path.join(MEDIA, entry.clip);
  const stem = entry.file.replace(/\.[^.]+$/, '');

  fs.copyFileSync(clip, path.join(dir, entry.file));

  // 第 6 部故意不给海报，检查占位
  if (entry.code && entry.nfo && index !== 6) {
    fs.writeFileSync(path.join(dir, `${stem}-poster.jpg`), await renderArt(clip, entry.code, 'poster', index));
    fs.writeFileSync(path.join(dir, `${stem}-fanart.jpg`), await renderArt(clip, entry.code, 'fanart', index));
  }

  if (entry.nfo) {
    const cast = [actors[index % actors.length], ...(index % 2 === 0 ? [actors[(index + 2) % actors.length]] : [])];
    const tags = [genres[index % genres.length], genres[(index + 3) % genres.length]];
    const nfo = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<movie>
  <title>${entry.code} ${titles[index % titles.length]}</title>
  <originaltitle>${titles[index % titles.length]}</originaltitle>
  <num>${entry.code}</num>
  <plot><![CDATA[真实视频片段做的测试条目（素材：${entry.clip}）。用来检查扫描、NFO 解析、海报配对、片源选择与播放。]]></plot>
  <premiered>2025-${String((index % 12) + 1).padStart(2, '0')}-${String((index * 3) % 27 + 1).padStart(2, '0')}</premiered>
  <runtime>${100 + index * 7}</runtime>
  <studio>${studios[index % studios.length]}</studio>
  ${tags.map((tag) => `<genre>${tag}</genre>`).join('\n  ')}
  ${entry.set ? `<set><name>${entry.set}</name></set>` : ''}
  ${cast.map((name, order) => `<actor><name>${name}</name><order>${order}</order></actor>`).join('\n  ')}
  <thumb aspect="poster">${stem}-poster.jpg</thumb>
  <fanart><thumb>${stem}-fanart.jpg</thumb></fanart>
</movie>
`;
    fs.writeFileSync(path.join(dir, entry.nfoName ?? `${stem}.nfo`), nfo);
  }

  console.log('built', entry.dir, entry.file);
}

await browser.close();
