/**
 * 本地测试服务器：仅开发用，不参与 APK 打包。
 *
 * 跑同一份 backend/service，数据库用 node:sqlite，凭据落本地文件。
 * 提供两个端点：
 *   POST /api/rpc        { op, args } → { result } | { error }
 *   GET  /api/media/:id  ?u=<远端地址> 代理视频与图片（补鉴权头、透传 Range）
 *
 * 用法：pnpm dev:server  （默认 8099，可用 PORT 覆盖）
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { openNodeDriver } from './src/backend/db.node';
import { createService, type CredentialStore } from './src/backend/service';

const PORT = Number(process.env.PORT ?? 8099);
const DATA_DIR = process.env.DATA_DIR ?? path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'library.db');
const SECRETS_FILE = path.join(DATA_DIR, 'account-secrets.json');

mkdirSync(DATA_DIR, { recursive: true });

/**
 * 凭据存本地 JSON（仅本机开发服务器用，权限靠文件系统）。
 */
const credentials: CredentialStore = {
  async load(accountId) {
    return readSecrets()[String(accountId)] ?? '';
  },
  async save(accountId, secret) {
    const all = readSecrets();

    // 空串表示删除
    if (!secret) {
      delete all[String(accountId)];
    } else {
      all[String(accountId)] = secret;
    }

    writeFileSync(SECRETS_FILE, JSON.stringify(all, null, 2), { mode: 0o600 });
  },
};

function readSecrets(): Record<string, string> {
  try {
    return JSON.parse(readFileSync(SECRETS_FILE, 'utf8')) as Record<string, string>;
  } catch {
    // 首次运行还没有文件
    return {};
  }
}

const service = createService({ driver: openNodeDriver(DB_FILE), credentials });

const ALLOWED_OPS = new Set(Object.keys(service).filter((key) => key !== 'parseCode' && key !== 'authHeader'));

/**
 * 读请求体。
 */
function readBody(request: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = '';

    request.on('data', (chunk) => {
      body += chunk;
    });
    request.on('end', () => resolve(body));
    request.on('error', reject);
  });
}

/**
 * 只允许转发到 http / https。
 */
function parseTarget(raw: string | null): URL | null {
  // 缺参数
  if (!raw) {
    return null;
  }

  try {
    const url = new URL(raw);

    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    // 非法地址
    return null;
  }
}

async function handleRpc(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
  const body = JSON.parse((await readBody(request)) || '{}') as { op?: string; args?: unknown[] };
  const op = body.op ?? '';
  const args = body.args ?? [];

  // 不在白名单里的方法
  if (!ALLOWED_OPS.has(op)) {
    response.writeHead(400, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: `未知方法：${op}` }));

    return;
  }

  try {
    const fn = (service as unknown as Record<string, (...params: unknown[]) => Promise<unknown>>)[op];
    const result = await fn(...args);

    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ result }));
  } catch (error) {
    response.writeHead(500, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: (error as Error).message }));
  }
}

/**
 * 媒体代理：补鉴权头、透传 Range，视频拖进度与图片都靠它。
 */
async function handleMedia(request: http.IncomingMessage, response: http.ServerResponse, url: URL): Promise<void> {
  const accountId = Number(url.pathname.split('/').pop());
  const target = parseTarget(url.searchParams.get('u'));

  // 地址非法
  if (!Number.isFinite(accountId) || !target) {
    response.writeHead(400, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: '缺少或非法的参数' }));

    return;
  }

  const headers = new Headers(await service.authHeader(accountId));
  const range = request.headers.range;

  if (range) {
    headers.set('range', range);
  }

  const upstream = await fetch(target, { method: request.method === 'HEAD' ? 'HEAD' : 'GET', headers, redirect: 'follow' });
  const passBack = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified'];
  const responseHeaders: Record<string, string> = {};

  for (const name of passBack) {
    const value = upstream.headers.get(name);

    if (value) {
      responseHeaders[name] = value;
    }
  }

  response.writeHead(upstream.status, responseHeaders);

  // HEAD 不带 body
  if (request.method === 'HEAD' || !upstream.body) {
    response.end();

    return;
  }

  const reader = upstream.body.getReader();

  while (true) {
    const { done, value } = await reader.read();

    // 读完或客户端断开
    if (done) {
      break;
    }

    response.write(Buffer.from(value));
  }

  response.end();
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${PORT}`);

  // 允许浏览器直连（默认走 Metro 转发，这里只是方便调试）
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
  response.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS');
  response.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');

  // 预检
  if (request.method === 'OPTIONS') {
    response.writeHead(204).end();

    return;
  }

  // 健康检查
  if (url.pathname === '/healthz') {
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ ok: true }));

    return;
  }

  // 方法分派
  const route = url.pathname === '/api/rpc' ? (request.method === 'POST' ? handleRpc(request, response) : null) : url.pathname.startsWith('/api/media/') ? handleMedia(request, response, url) : null;

  // 没有匹配的路由
  if (!route) {
    response.writeHead(404, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: `未知路径：${url.pathname}` }));

    return;
  }

  route.catch((error: Error) => {
    // 已经在响应中，无法再写头
    if (response.headersSent) {
      response.end();

      return;
    }

    response.writeHead(500, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: error.message }));
  });
});

server.listen(PORT, () => {
  console.log(`dev-server: http://localhost:${PORT}  db=${DB_FILE}`);
  console.log('端点：POST /api/rpc，GET /api/media/:accountId?u=<远端地址>');
});