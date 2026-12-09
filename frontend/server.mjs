import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildJoinHostList,
  detectLanCandidates,
  normalizeJoinHost,
  parseJoinHosts,
} from '../deploy/lan-info.mjs';

const root = join(fileURLToPath(new URL('.', import.meta.url)), 'dist');
const port = Number(process.env.PORT ?? 8080);
const publicPort = Number(
  process.env.PUBLIC_FRONTEND_PORT ?? process.env.JOIN_PORT ?? port,
);
const inContainer = existsSync('/.dockerenv');

/**
 * Host/IP que se publica en /join-info para el QR.
 * En Docker debe ser la IP LAN del host, no la IP interna del contenedor.
 * JOIN_HOSTS permite pasar varias IPs detectadas desde el host.
 */
function joinInfo(searchParams = new URLSearchParams()) {
  const configuredHosts = parseJoinHosts(process.env.JOIN_HOSTS);
  // Dentro del contenedor solo son válidas las IPs que inyecta el host;
  // detectar aquí devolvería la IP interna de Docker (172.x).
  const detected = inContainer ? [] : detectLanCandidates();
  const envHost = normalizeJoinHost(process.env.JOIN_HOST);
  const queryHost = normalizeJoinHost(searchParams.get('host'));
  const preferred =
    queryHost ?? envHost ?? configuredHosts[0] ?? detected[0]?.address ?? 'localhost';
  const hosts = buildJoinHostList(configuredHosts, detected, preferred).map(
    (host) => ({
      address: host.address,
      interface: host.interfaceName,
      label: `${host.address} - ${host.interfaceName}`,
    }),
  );

  return { host: preferred, port: publicPort, frontendPort: port, hosts };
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
        'access-control-allow-origin': '*',
      });
      res.end(JSON.stringify(joinInfo(url.searchParams)));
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
  const info = joinInfo();
  console.log(
    `Smart Client estático escuchando en 0.0.0.0:${port} (LAN: http://${info.host}:${publicPort})`,
  );
});
