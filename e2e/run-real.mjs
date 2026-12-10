// 对着 dufs 托管的真实视频片库跑一遍：扫描 → 校验识别结果 → 真实播放（时间要前进）→ 横滑 seek → 设置二级页
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const OUT = process.argv[2];
const BASE = process.env.VP_BASE ?? 'http://localhost:8081';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required'],
});
const context = await browser.newContext({ viewport: { width: 412, height: 900 }, deviceScaleFactor: 2 });
const page = await context.newPage();
const errors = [];
const results = [];
page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
page.on('console', (message) => message.type() === 'error' && errors.push(`console: ${message.text()}`));

const shot = async (name) => {
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${name}.png` });
};
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(ok ? 'PASS' : 'FAIL', name, detail);
};
const visible = (text, exact = true) => page.getByText(text, { exact }).filter({ visible: true }).first();
const videoState = () =>
  page.evaluate(() => {
    const video = document.querySelector('video');
    return video ? { time: video.currentTime, duration: video.duration, paused: video.paused, ready: video.readyState, error: video.error?.code ?? null } : null;
  });

try {
  await page.goto(BASE, { waitUntil: 'load', timeout: 120000 });
  await visible('视频').waitFor({ timeout: 60000 });

  // 添加 dufs 视频源
  await visible('添加视频源').click();
  await visible('扫描根目录').waitFor();
  const inputs = page.locator('input, textarea');
  await inputs.nth(0).fill('dufs 本地');
  await inputs.nth(1).fill('http://localhost:8091');
  await inputs.nth(2).fill('dev');
  await inputs.nth(3).fill('dev');
  await inputs.nth(4).fill('/影片');
  await visible('测试连接').click();
  const test = await page.getByText(/连接成功|失败|拦截|错误/).filter({ visible: true }).first();
  await test.waitFor({ timeout: 20000 });
  check('测试连接', /连接成功/.test(await test.innerText()), await test.innerText());
  await visible('保存并扫描').click();
  await visible('全部作品').waitFor({ timeout: 90000 });
  await page.getByText('正在扫描').waitFor({ state: 'detached', timeout: 120000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await shot('r01-home');

  // 视频源页的统计
  await page.goto(`${BASE}/sources`, { waitUntil: 'load' });
  await visible('dufs 本地').waitFor();
  const card = await page.locator('text=作品').first().locator('..').innerText();
  check('作品数 = 11（家庭录像不识别、CAWD 两段合一）', /\b11\b/.test(card), card.replace(/\s+/g, ' '));
  await shot('r02-sources');

  // 全部作品
  await page.goto(`${BASE}/browse/all`, { waitUntil: 'load' });
  await visible('SSIS-101').waitFor({ timeout: 20000 });
  const codes = await page.evaluate(() => [...document.body.innerText.matchAll(/\b([A-Z0-9]+(?:-PPV)?-\d{3,7})\b/g)].map((m) => m[1]));
  const expected = ['ABF-301', 'ABF-302', 'CAWD-501', 'FC2-PPV-3012345', 'HEYZO-2201', 'IPZZ-401', 'MIDV-201', 'MIDV-202', 'SSIS-101', 'SSIS-102', 'SSIS-103'];
  const unique = [...new Set(codes)].sort();
  check('识别出的番号', JSON.stringify(unique) === JSON.stringify(expected), unique.join(','));
  await shot('r03-all');

  // 分段作品：两个片源
  await visible('CAWD-501').click();
  await visible('片源 · 2').waitFor({ timeout: 15000 }).then(
    () => check('CAWD-501 两段成两个片源', true),
    () => check('CAWD-501 两段成两个片源', false),
  );
  const cawd = await page.locator('body').innerText();
  check('分段标注', cawd.includes('第 1 段') && cawd.includes('第 2 段'));
  await shot('r04-cawd');
  await page.goBack();

  // 修饰词：ABF-301-UC → 无码 + 中字
  await visible('ABF-301').click();
  await visible('片源').waitFor();
  const abf = await page.locator('body').innerText();
  check('ABF-301-UC 修饰词', abf.includes('无码') && abf.includes('中字'));
  await shot('r05-abf-detail');

  // 真实播放：时间要前进
  await visible('播放').click();
  await page.locator('video').waitFor({ timeout: 20000 });
  await page.waitForTimeout(5000);
  const first = await videoState();
  await page.waitForTimeout(3000);
  const second = await videoState();
  check('ABF-301 播放（MP4/H.264，17MB）', second && second.time > first.time && second.time > 1, JSON.stringify(second));
  await page.mouse.click(206, 450);
  await shot('r06-player');

  // 横滑 seek：拖动中不 seek，抬手后跳转
  await page.waitForTimeout(4000);
  await page.evaluate(() => document.querySelector('video').pause());
  const before = (await videoState()).time;
  await page.mouse.move(100, 260);
  await page.mouse.down();
  for (let x = 100; x <= 140; x += 5) { await page.mouse.move(x, 262); await page.waitForTimeout(16); }
  await page.waitForTimeout(200);
  const during = (await videoState()).time;
  await shot('r07-scrub');
  await page.mouse.up();
  await page.waitForTimeout(1500);
  const after = (await videoState()).time;
  check('横滑 seek 抬手才跳', Math.abs(during - before) < 2 && after - before > 10, `before=${before.toFixed(1)} during=${during.toFixed(1)} after=${after.toFixed(1)}`);

  // 返回
  await page.mouse.click(206, 300);
  await page.waitForTimeout(300);
  if (!(await page.getByLabel('返回').isVisible())) await page.mouse.click(206, 300);
  await page.getByLabel('返回').click();
  await visible('片源').waitFor();
  const resumed = await page.locator('body').innerText();
  check('进度保存（出现「继续」）', /继续 \d+:\d{2}/.test(resumed));

  // 其他格式
  for (const [code, label] of [
    ['MIDV-201', 'MKV'],
    ['ABF-302', 'WebM'],
    ['IPZZ-401', 'HEVC'],
  ]) {
    await page.goto(`${BASE}/browse/all`, { waitUntil: 'load' });
    await visible(code).click();
    await visible('播放').click();
    await page.locator('video').waitFor({ timeout: 20000 });
    await page.waitForTimeout(6000);
    const state = await videoState();
    check(`${code} 播放（${label}）`, state && state.time > 1, JSON.stringify(state));
  }

  // 继续观看行
  await page.goto(BASE, { waitUntil: 'load' });
  await visible('继续观看').waitFor({ timeout: 15000 }).then(
    () => check('首页出现继续观看', true),
    () => check('首页出现继续观看', false),
  );
  await shot('r08-home-continue');

  // 设置二级页
  await page.goto(`${BASE}/settings`, { waitUntil: 'load' });
  await visible('关于').waitFor();
  await shot('r09-settings');
  await visible('播放').click();
  await visible('快进 / 快退步长').waitFor();
  await visible('30 秒').click();
  await shot('r10-settings-player');
  await page.goBack();
  await page.waitForTimeout(500);
  const hint = await page.locator('body').innerText();
  check('设置首页摘要随设置变化', hint.includes('快进 30 秒'));
  await visible('关于').click();
  await visible('检查更新').waitFor();
  await shot('r11-settings-about');
} catch (error) {
  console.log('ABORT', error.message.split('\n')[0]);
  await page.screenshot({ path: `${OUT}/r-abort.png` }).catch(() => {});
} finally {
  const failed = results.filter((result) => !result.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed, console errors: ${errors.length}`);
  for (const error of [...new Set(errors)].slice(0, 15)) console.log('  ', error.slice(0, 300));
  await browser.close();
}
