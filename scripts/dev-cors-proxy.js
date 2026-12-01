#!/usr/bin/env node
/**
 * Proxy CORS chỉ dùng khi chạy app trên web (localhost:8081) với backend local.
 * Backend chưa bật CORS nên trình duyệt chặn request; proxy này chuyển tiếp mọi request (kể cả WebSocket
 * của Socket.IO) sang backend và thêm header CORS. Android/iOS không cần proxy.
 *
 *   npm run proxy:web                       # mặc định :3002 → http://localhost:3001
 *   PROXY_PORT=3002 PROXY_TARGET=http://localhost:3001 node scripts/dev-cors-proxy.js
 *
 * Trong .env: EXPO_PUBLIC_WEB_API_URL=http://localhost:3002/api/v1
 */
const http = require('http');
const net = require('net');

const PORT = Number(process.env.PROXY_PORT) || 3002;
const TARGET = new URL(process.env.PROXY_TARGET || 'http://localhost:3001');

function corsHeaders(req) {
  const origin = req.headers.origin;
  return {
    'access-control-allow-origin': origin || '*',
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'access-control-allow-headers': req.headers['access-control-request-headers'] || 'authorization,content-type',
    'access-control-expose-headers': 'content-disposition,retry-after',
    'access-control-max-age': '600',
    vary: 'Origin',
  };
}

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders(req));
    res.end();
    return;
  }

  const upstream = http.request(
    {
      hostname: TARGET.hostname,
      port: TARGET.port,
      method: req.method,
      path: req.url,
      headers: { ...req.headers, host: TARGET.host },
    },
    (upRes) => {
      const headers = { ...upRes.headers };
      // Bỏ header CORS của backend (nếu có) để không bị trùng
      for (const key of Object.keys(headers)) if (key.startsWith('access-control-')) delete headers[key];
      res.writeHead(upRes.statusCode || 502, { ...headers, ...corsHeaders(req) });
      upRes.pipe(res);
    },
  );
  upstream.on('error', (err) => {
    res.writeHead(502, { 'content-type': 'application/json', ...corsHeaders(req) });
    res.end(JSON.stringify({ statusCode: 502, code: 'PROXY_ERROR', message: err.message }));
  });
  req.pipe(upstream);
});

// WebSocket (Socket.IO): chuyển tiếp nguyên kết nối TCP
server.on('upgrade', (req, socket, head) => {
  const upstream = net.connect(Number(TARGET.port) || 80, TARGET.hostname, () => {
    const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const name = req.rawHeaders[i];
      lines.push(`${name}: ${name.toLowerCase() === 'host' ? TARGET.host : req.rawHeaders[i + 1]}`);
    }
    upstream.write(lines.join('\r\n') + '\r\n\r\n');
    if (head.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  const close = () => {
    socket.destroy();
    upstream.destroy();
  };
  upstream.on('error', close);
  socket.on('error', close);
});

server.listen(PORT, () => {
  console.log(`[dev-cors-proxy] http://localhost:${PORT} → ${TARGET.origin}`);
});
