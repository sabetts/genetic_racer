'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function startServer(options = {}) {
  const root = path.resolve(options.root || path.join(__dirname, '..'));
  const host = options.host || '127.0.0.1';
  const port = Number(options.port ?? process.env.PORT ?? 4173);

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let urlPath;
      try {
        urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      } catch {
        res.writeHead(400);
        res.end('bad request');
        return;
      }
      if (urlPath === '/') urlPath = '/dist/racer.html';
      if (urlPath === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }

      const filePath = path.resolve(root, '.' + urlPath);
      if (filePath !== root && !filePath.startsWith(root + path.sep)) {
        res.writeHead(403);
        res.end('forbidden');
        return;
      }

      fs.readFile(filePath, (err, data) => {
        if (err) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('not found');
          return;
        }
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
          'Cache-Control': 'no-store'
        });
        res.end(data);
      });
    });

    server.on('error', reject);
    server.listen(port, host, () => {
      const address = server.address();
      resolve({
        server,
        port: address.port,
        url: `http://${host}:${address.port}`
      });
    });
  });
}

module.exports = { startServer, MIME };

if (require.main === module) {
  const argPort = process.argv[2] ? Number(process.argv[2]) : undefined;
  startServer({ port: argPort })
    .then(({ url }) => console.log(`Serving on ${url}`))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
