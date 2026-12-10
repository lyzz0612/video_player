// 本地调试用 WebDAV 服务器：在内存里造一个带 NFO 与海报的片库，并允许跨域，
// 让浏览器里的界面能跑完整的「添加视频源 → 扫描 → 浏览 → 播放」流程。
//
//   node scripts/dev-webdav.mjs [端口，默认 8090]
//
// 地址 http://localhost:8090/dav  用户名 dev  密码 dev  扫描根 /dav/影片
// 视频文件指向一段公开的测试片，海报是现画的 SVG。仅供本机开发，不要暴露到网络上。
import fs from 'node:fs';
import http from 'node:http';

// 这个脚本用内存样例做界面压测（约 40 部）；要用真实视频测扫描与播放，
// 见 README「用真实视频测试」，那条路线用 dufs 托管本地片库目录。
const PORT = Number(process.argv[2] ?? 8090);
const USER = 'dev';
const PASS = 'dev';
// 本地视频文件优先（环境变量 DEV_VIDEO 指向一个 mp4 / webm），否则跳转到公开测试片
const LOCAL_VIDEO = process.env.DEV_VIDEO && fs.existsSync(process.env.DEV_VIDEO) ? process.env.DEV_VIDEO : null;
const SAMPLE_VIDEO = 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4';

const actors = ['三上悠亜', '河北彩花', '楓カレン', '小湊よつ葉', '新ありな', '桃乃木かな', '架乃ゆら', '伊藤舞雪'];
const genres = ['剧情', '单体作品', '高画质', '偶像', '中文字幕', '恋爱', '制服', '独占'];
const studios = ['S1', 'MOODYZ', 'PRESTIGE', 'IDEA POCKET', 'kawaii'];
const sets = ['夏日回忆', '偶像特辑', '温泉旅行'];
const prefixes = ['SSIS', 'MIDV', 'ABF', 'IPZZ', 'CAWD', 'STARS'];
const palette = ['#3b2a1a', '#1f3340', '#3a1f2b', '#203a2a', '#33301c', '#2a2440'];

/** 文件树：路径 → { content | redirect, size, etag } */
const files = new Map();

function addFile(path, file) {
  files.set(path, { etag: `"${path.length}-${(file.content ?? '').length}"`, size: file.size ?? Buffer.byteLength(file.content ?? ''), ...file });
}

function posterSvg(code, color) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 400 600">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}"/><stop offset="1" stop-color="#0e0d0b"/></linearGradient></defs>
<rect width="400" height="600" fill="url(#g)"/>
<circle cx="300" cy="140" r="90" fill="#f2a33a" opacity="0.18"/>
<rect x="28" y="440" width="344" height="2" fill="#f2a33a" opacity="0.6"/>
<text x="30" y="500" font-family="Arial Narrow, Arial" font-weight="700" font-size="64" fill="#f2ecdf">${code}</text>
<text x="30" y="540" font-family="Arial" font-size="20" fill="#a39b8a">SAMPLE FIXTURE</text>
</svg>`;
}

let index = 0;

for (const prefix of prefixes) {
  for (let n = 1; n <= 7; n += 1) {
    index += 1;
    const code = `${prefix}-${String(100 + n * 7).padStart(3, '0')}`;
    const dir = `/dav/影片/${prefix}/${code}`;
    const cast = [actors[index % actors.length], ...(index % 3 === 0 ? [actors[(index + 3) % actors.length]] : [])];
    const tags = [genres[index % genres.length], genres[(index + 2) % genres.length]];
    const set = index % 4 === 0 ? sets[index % sets.length] : null;
    const chinese = index % 5 === 0 ? '-C' : '';
    const nfo = `<?xml version="1.0" encoding="UTF-8"?>
<movie>
  <title>${code} ${['夏日的约定', '雨夜车站', '屋顶上的风', '第二颗纽扣', '海边的信', '放学后的教室', '最后一班电车'][n - 1]}</title>
  <num>${code}</num>
  <plot>这是本地调试用的样例作品简介。用于检查详情页的排版、折叠与换行效果，内容没有实际意义。第 ${index} 部。</plot>
  <premiered>2024-${String((index % 12) + 1).padStart(2, '0')}-${String((index % 27) + 1).padStart(2, '0')}</premiered>
  <runtime>${110 + (index % 40)}</runtime>
  <studio>${studios[index % studios.length]}</studio>
  ${tags.map((tag) => `<genre>${tag}</genre>`).join('')}
  ${set ? `<set><name>${set}</name></set>` : ''}
  ${cast.map((name, order) => `<actor><name>${name}</name><order>${order}</order></actor>`).join('')}
  <thumb aspect="poster">${code}${chinese}-poster.svg</thumb>
</movie>`;

    addFile(`${dir}/${code}${chinese}.mp4`, { redirect: SAMPLE_VIDEO, size: 158008374 });
    addFile(`${dir}/${code}${chinese}.nfo`, { content: nfo });

    // 少数几部故意不给海报，检查占位
    if (index % 9 !== 0) {
      addFile(`${dir}/${code}${chinese}-poster.svg`, { content: posterSvg(code, palette[index % palette.length]), type: 'image/svg+xml' });
    }
  }
}

// 没有 NFO、只能靠文件名识别番号的散片，和一个识别不了的文件
addFile('/dav/影片/散片/FC2-PPV-3012345.mp4', { redirect: SAMPLE_VIDEO, size: 158008374 });
addFile('/dav/影片/散片/HEYZO-2201.mp4', { redirect: SAMPLE_VIDEO, size: 158008374 });
addFile('/dav/影片/散片/家庭录像.mp4', { redirect: SAMPLE_VIDEO, size: 158008374 });

function listChildren(dir) {
  const prefix = dir.endsWith('/') ? dir : `${dir}/`;
  const children = new Map();

  for (const path of files.keys()) {
    // 只取直接子项
    if (path.startsWith(prefix)) {
      const rest = path.slice(prefix.length);
      const head = rest.split('/')[0];

      children.set(head, rest.includes('/'));
    }
  }

  return children;
}

function encodePath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

function propEntry(path, isDir) {
  const file = files.get(path);

  return `<d:response><d:href>${encodePath(path)}${isDir ? '/' : ''}</d:href><d:propstat><d:prop>${
    isDir
      ? '<d:resourcetype><d:collection/></d:resourcetype>'
      : `<d:resourcetype/><d:getcontentlength>${file.size}</d:getcontentlength><d:getetag>${file.etag}</d:getetag>`
  }<d:getlastmodified>Mon, 02 Dec 2024 10:00:00 GMT</d:getlastmodified></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`;
}

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin ?? '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS, PROPFIND');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Depth, Content-Type, Range');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

  // 预检
  if (req.method === 'OPTIONS') {
    res.writeHead(204).end();

    return;
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);
  const expected = `Basic ${Buffer.from(`${USER}:${PASS}`).toString('base64')}`;
  // 图片请求可以带 ?auth= 方便浏览器 <img>；正常客户端用 Authorization 头
  const authorized = req.headers.authorization === expected || url.searchParams.get('auth') === `${USER}:${PASS}`;

  // 浏览器的 <video> / <img> 不能带 Authorization 头，调试服务器对 GET 放行，
  // 让网页版也能播放和显示封面；PROPFIND 仍然要求鉴权。
  const anonymousRead = req.method === 'GET' || req.method === 'HEAD';

  if (!authorized && !anonymousRead) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="dev"' }).end('unauthorized');

    return;
  }

  const path = decodeURIComponent(url.pathname).replace(/\/+$/, '') || '/';

  if (req.method === 'PROPFIND') {
    const isDir = !files.has(path);
    const children = isDir ? listChildren(path) : new Map();

    // 不存在的目录
    if (isDir && children.size === 0 && path !== '/dav') {
      res.writeHead(404).end();

      return;
    }

    const body = [propEntry(path, isDir), ...[...children].map(([name, childIsDir]) => propEntry(`${path === '/' ? '' : path}/${name}`, childIsDir))].join('');

    res.writeHead(207, { 'Content-Type': 'application/xml; charset=utf-8' });
    res.end(`<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:">${body}</d:multistatus>`);

    return;
  }

  const file = files.get(path);

  // 文件不存在
  if (!file) {
    res.writeHead(404).end();

    return;
  }

  // 视频：有本地文件就按 Range 直接给，否则跳到公开测试片
  if (file.redirect) {
    if (LOCAL_VIDEO) {
      sendRange(req, res, LOCAL_VIDEO);
    } else {
      res.writeHead(302, { Location: file.redirect }).end();
    }

    return;
  }

  res.writeHead(200, { 'Content-Type': file.type ?? 'text/xml; charset=utf-8', ETag: file.etag });
  res.end(file.content);
});

function sendRange(req, res, path) {
  const size = fs.statSync(path).size;
  const type = path.endsWith('.webm') ? 'video/webm' : 'video/mp4';
  const match = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '');

  // 整文件
  if (!match) {
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes' });
    fs.createReadStream(path).pipe(res);

    return;
  }

  const start = match[1] ? Number(match[1]) : 0;
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;

  res.writeHead(206, {
    'Content-Type': type,
    'Content-Length': end - start + 1,
    'Content-Range': `bytes ${start}-${end}/${size}`,
    'Accept-Ranges': 'bytes',
  });
  fs.createReadStream(path, { start, end }).pipe(res);
}

server.listen(PORT, () => {
  console.log(`dev webdav: http://localhost:${PORT}/dav  user=${USER} pass=${PASS}  root=/dav/影片  files=${files.size}`);
});
