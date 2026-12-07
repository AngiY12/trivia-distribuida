import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';

const root = join(fileURLToPath(new URL('.', import.meta.url)), 'dist');
const port = Number(process.env.PORT ?? 8080);

/**
 * Host/IP que se publica en /join-info para el QR.
 * En Docker debe ser la IP LAN del host, no la IP interna del contenedor.
 */
function lanHost() {
  const configured = process.env.JOIN_HOST?.trim();
  if (configured) {
    return configured.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  }

  const isVirtual = (name) =>
    /vEthernet|VirtualBox|VMware|WSL|Docker|Tailscale|Hyper-V|Loopback/i.test(name);
  const isExcludedIp = (ip) =>
    ip.startsWith('169.254.') || ip.startsWith('192.168.56.') || ip.startsWith('192.168.99.');

  const collect = (allowVirtual) => {
    const candidates = [];
    for (const [name, addresses] of Object.entries(networkInterfaces())) {
      if (!allowVirtual && isVirtual(name)) continue;
      for (const address of addresses ?? []) {
        if (address.family !== 'IPv4' || address.internal) continue;
        const ip = address.address;
        if (isExcludedIp(ip) && !allowVirtual) continue;
        let score = 0;
        if (/Wi-?Fi|Wireless|WLAN/i.test(name)) score += 2;
        if (ip.startsWith('192.168.')) score += 3;
        else if (ip.startsWith('10.')) score += 2;
        else if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) score += 1;
        candidates.push({ ip, score });
      }
    }
    return candidates.sort((a, b) => b.score - a.score);
  };

  const preferred = collect(false);
  const fallback = preferred.length > 0 ? preferred : collect(true);
  return fallback[0]?.ip ?? 'localhost';
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let pathname = decodeURIComponent(url.pathname);

    if (pathname === '/join-info') {
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-cache',
      });
      res.end(JSON.stringify({ host: lanHost(), port }));
      return;
    }

    if (pathname === '/') pathname = '/index.html';

    let filePath = normalize(join(root, pathname));
    if (!filePath.startsWith(root)) {
      res.writeHead(403).end('Forbidden');
      return;
    }

    let data;
    try {
      const info = await stat(filePath);
      if (info.isDirectory()) throw new Error('directory');
      data = await readFile(filePath);
    } catch {
      filePath = join(root, 'index.html');
      data = await readFile(filePath);
    }

    res.writeHead(200, {
      'content-type': MIME[extname(filePath)] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    res.end(data);
  } catch {
    res.writeHead(500).end('Internal error');
  }
});

server.listen(port, '0.0.0.0', () => {
  console.log(
    `Smart Client estático escuchando en 0.0.0.0:${port} (LAN: http://${lanHost()}:${port})`,
  );
});
