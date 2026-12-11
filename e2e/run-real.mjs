// 对着 dufs 托管的真实视频片库跑一遍：扫描 → 校验识别结果 → 真实播放（时间要前进）→ 横滑 seek → 打点 → 归档往返 → 设置二级页
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const OUT = process.argv[2];
const BASE = process.env.VP_BASE ?? 'http://localhost:8081';
const API = process.env.VP_API ?? 'http://localhost:8100';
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

/** 某张海报上的一个点：先把卡片滚进视口，再取番号标签上方 70px（落在海报里） */
const posterPoint = async (code) => {
  const label = page.getByText(code, { exact: true }).filter({ visible: true }).last();

  await label.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);

  const box = await label.boundingBox();

  return { x: Math.min(400, Math.max(12, Math.round(box.x + box.width / 2))), y: Math.round(box.y - 70) };
};

/** 长按 */
const longPress = async ({ x, y }) => {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await page.waitForTimeout(400);
};
const visible = (text, exact = true) => page.getByText(text, { exact }).filter({ visible: true }).first();
// 扫描在后台跑、界面不阻塞：直接问 dev-server，等出现一轮已结束的扫描
const waitScanDone = async () => {
  for (let i = 0; i < 150; i += 1) {
    const response = await page.request.post(`${API}/api/rpc`, { data: { op: 'scanPoll', args: [] } });
    const state = (await response.json()).result;

    if (state?.done && state.progress) {
      return state;
    }

    await page.waitForTimeout(1000);
  }

  return null;
};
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
  const scanned = await waitScanDone();
  check('扫描结束', !!scanned && !scanned.error, scanned ? scanned.error ?? `新增 ${scanned.result?.added ?? '?'} 部、未识别 ${scanned.result?.unmatched?.length ?? '?'}` : '等不到扫描结束');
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

  // ---- 打点 ----
  // 这部片还没打过点：整块不渲染
  check('打点条：没有打点时不渲染', !(await page.locator('body').innerText()).includes('打点 ·'));

  // 进播放页。先跳到 15 秒再打点（样片只有 28 秒），这样「时间 − 10 秒」的提前量才有得验
  await page.getByRole('button', { name: /^继续 / }).first().click();
  await page.locator('video').waitFor({ timeout: 20000 });
  const markButton = page.getByLabel('打点', { exact: true });
  await markButton.waitFor({ timeout: 15000 });
  await page.evaluate(() => { const video = document.querySelector('video'); video.currentTime = 15; video.play(); });
  await page.waitForTimeout(2500);
  const markBox = await markButton.boundingBox();
  check('打点按钮常驻于左侧正中', !!markBox && markBox.x < 60 && Math.abs(markBox.y + markBox.height / 2 - 450) < 40, JSON.stringify(markBox));
  const beforeMark = (await videoState()).time;
  await markButton.click();
  await page.getByText(/^已标记 /).waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);
  const afterMark = await videoState();
  check('打点不打断播放', !afterMark.paused && afterMark.time > beforeMark, `before=${beforeMark.toFixed(1)} after=${afterMark.time.toFixed(1)}`);
  await shot('r12-player-marked');

  // 回详情页：一张无图的卡；浏览器不取帧，所以也没有重试按钮
  const backToDetail = async () => {
    await page.mouse.click(206, 300);
    await page.waitForTimeout(300);
    if (!(await page.getByLabel('返回').isVisible())) await page.mouse.click(206, 300);
    await page.getByLabel('返回').click();
  };
  await backToDetail();
  await visible('打点 · 1').waitFor({ timeout: 10000 });
  const markCard = page.getByLabel(/^从 .* 播放/).first();
  const cardText = (await markCard.innerText()).replace(/\s+/g, ' ');
  check('打点后详情页出现打点条', /无截图/.test(cardText) && /\d+:\d{2}/.test(cardText), cardText);
  check('浏览器：打点无重试按钮', (await page.getByLabel('重试取帧').count()) === 0);
  await shot('r13-detail-marks');

  // 点卡起播：路由带 startAt = 时间 − 10 秒，播放器落在那附近
  await markCard.click();
  await page.locator('video').waitFor({ timeout: 20000 });
  const startAt = Number(new URL(page.url()).searchParams.get('startAt'));
  // 打点时间取自点击那一刻，和 beforeMark 只差一两帧
  const wantStart = Math.max(0, beforeMark - 10);
  await page.waitForTimeout(1500);
  const jumped = await videoState();
  check('点打点卡从「时间 − 10 秒」起播', Math.abs(startAt - wantStart) < 1 && Math.abs(jumped.time - wantStart) < 4, `startAt=${startAt.toFixed(1)} 期望≈${wantStart.toFixed(1)} 实际=${jumped.time.toFixed(1)}`);

  // 上 / 下一个打点：在 3 秒处再打一个，同一片源上就有 3 秒和 beforeMark 两个点
  const prevJump = page.getByLabel('上一个打点', { exact: true });
  const nextJump = page.getByLabel('下一个打点', { exact: true });
  await prevJump.waitFor({ timeout: 10000 });
  const prevBox = await prevJump.boundingBox();
  const nextBox = await nextJump.boundingBox();
  const markBox2 = await page.getByLabel('打点', { exact: true }).boundingBox();
  check(
    '跳转按钮在打点按钮上下',
    !!prevBox && !!nextBox && !!markBox2 && prevBox.y + prevBox.height <= markBox2.y && nextBox.y >= markBox2.y + markBox2.height && Math.abs(prevBox.x + prevBox.width / 2 - (markBox2.x + markBox2.width / 2)) < 2,
    JSON.stringify({ prevBox, markBox2, nextBox }),
  );
  await page.evaluate(() => { const video = document.querySelector('video'); video.currentTime = 3; video.pause(); });
  await page.waitForTimeout(800);
  await page.getByLabel('打点', { exact: true }).click();
  await page.getByText(/^已标记 /).waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);
  await nextJump.click();
  await page.waitForTimeout(1200);
  const atNext = (await videoState()).time;
  check('「下一个」跳到后面的打点', Math.abs(atNext - beforeMark) < 1.5, `期望≈${beforeMark.toFixed(1)} 实际=${atNext.toFixed(1)}`);
  check('最后一个打点处「下一个」不可点', await nextJump.isDisabled());
  await prevJump.click();
  await page.waitForTimeout(1200);
  const atPrev = (await videoState()).time;
  check('「上一个」跳回前面的打点', Math.abs(atPrev - 3) < 1.5, `期望≈3 实际=${atPrev.toFixed(1)}`);
  check('第一个打点处「上一个」不可点', await prevJump.isDisabled());
  await shot('r14-player-mark-jump');

  // 回去删掉：直接删，没有确认框，列表随之消失
  await backToDetail();
  await visible('打点 · 2').waitFor({ timeout: 10000 });
  await page.getByLabel('删除打点').first().click();
  await visible('打点 · 1').waitFor({ timeout: 10000 });
  await page.getByLabel('删除打点').first().click();
  await page.getByText('打点 · 1').waitFor({ state: 'detached', timeout: 10000 });
  check('删除打点后打点条消失', !(await page.locator('body').innerText()).includes('打点 ·'));
  await shot('r15-detail-marks-removed');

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

  // 归档往返：长按归档 → 提示条 → 全部作品里消失 → 归档页长按恢复 → 回到全部作品
  await page.waitForTimeout(5200);
  await longPress(await posterPoint('ABF-301'));
  check('长按海报弹出菜单', (await page.getByText('归档', { exact: true }).filter({ visible: true }).count()) === 1);
  await page.getByText('归档', { exact: true }).filter({ visible: true }).last().click();
  await page.getByText('已归档 · ABF-301', { exact: true }).waitFor({ timeout: 8000 }).then(
    () => check('归档后出现可撤销的提示条', true),
    () => check('归档后出现可撤销的提示条', false),
  );
  await shot('r12-archive-toast');
  await page.goto(`${BASE}/browse/all`, { waitUntil: 'load' });
  await visible('SSIS-101').waitFor({ timeout: 20000 });
  check('归档的作品不在全部作品里', !(await page.locator('body').innerText()).includes('ABF-301'));
  await page.goto(`${BASE}/browse/archived`, { waitUntil: 'load' });
  await visible('ABF-301').waitFor({ timeout: 20000 });
  check('归档页列出它，标题带总数', /已归档 · 1/.test(await page.locator('body').innerText()));
  await shot('r13-archive-page');
  await longPress(await posterPoint('ABF-301'));
  await page.getByText('取消归档', { exact: true }).filter({ visible: true }).last().click();
  await visible('没有已归档的作品').waitFor({ timeout: 10000 }).then(
    () => check('归档页长按恢复，页面变空', true),
    () => check('归档页长按恢复，页面变空', false),
  );
  await page.goto(`${BASE}/browse/all`, { waitUntil: 'load' });
  await visible('ABF-301').waitFor({ timeout: 20000 }).then(
    () => check('恢复后回到全部作品', true),
    () => check('恢复后回到全部作品', false),
  );

  // 设置二级页
  await page.goto(`${BASE}/settings`, { waitUntil: 'load' });
  await visible('关于').waitFor();
  await shot('r09-settings');
  await visible('播放').click();
  await visible('横滑一整屏跳过').waitFor();
  await visible('5 分钟').click();
  await shot('r10-settings-player');
  await page.goBack();
  await page.waitForTimeout(500);
  const hint = await page.locator('body').innerText();
  check('设置首页摘要随设置变化', hint.includes('横滑 5 分钟'));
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
