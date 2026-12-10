// expo-sqlite 在 Web 上用 wasm，需要 SharedArrayBuffer（COOP / COEP）。
// 另外把 /api/* 转发到本地测试服务器（dev-server.ts），让浏览器版与页面同源：
// 不用给 dev-server 配跨域，client.web.ts 直接用相对路径。
const { getDefaultConfig } = require('expo/metro-config');

const DEV_SERVER = process.env.DEV_SERVER_URL ?? 'http://localhost:8099';

const config = getDefaultConfig(__dirname);

config.resolver.assetExts.push('wasm');

config.server.enhanceMiddleware = (middleware) => {
  return (req, res, next) => {
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');

    // 只有浏览器版的 API 调用会走到这里
    if (req.url?.startsWith('/api/')) {
      proxy(req, res, next);

      return;
    }

    middleware(req, res, next);
  };
};

/**
 * 把请求转发给本地测试服务器，响应原样回传（含流式视频）。
 */
function proxy(req, res, next) {
  const target = new URL(req.url, DEV_SERVER);

  const upstream = require('node:http').request(
    { hostname: target.hostname, port: target.port, path: target.pathname + target.search, method: req.method, headers: req.headers },
    (response) => {
      res.writeHead(response.statusCode ?? 502, response.headers);
      response.pipe(res);
    },
  );

  upstream.on('error', (error) => {
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: `连不上本地测试服务器（${DEV_SERVER}）：${error.message}。先运行 pnpm dev:server` }));
  });

  req.pipe(upstream);
}

module.exports = config;