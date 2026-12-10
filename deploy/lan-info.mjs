import { networkInterfaces } from 'node:os';
import { pathToFileURL } from 'node:url';

const VIRTUAL_INTERFACE =
  /vEthernet|vethernet|hyper-v|hyperv|wsl|docker|vmware|virtualbox|vbox|virtual adapter|wi-fi direct|loopback|pseudo|isatap|teredo|vpn|tailscale|zerotier|hamachi|openvpn|wireguard|tap-windows|npcap|bluetooth|network bridge|default switch|local area connection\*|^br-|^veth|^virbr|^podman|^cni|^flannel|^cali/i;

const APIPA = /^169\.254\./;
const LOOPBACK = /^127\./;

function scoreInterface(interfaceName, address) {
  let score = 0;
  if (/Wi-?Fi|Wireless|WLAN|^wl/i.test(interfaceName)) score += 8;
  else if (/Ethernet|LAN|^en|^eth/i.test(interfaceName)) score += 6;

  if (address.startsWith('192.168.')) score += 4;
  else if (address.startsWith('10.')) score += 3;
  else if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) score += 2;

  if (/^192\.168\.(56|99)\./.test(address)) score -= 10;
  return score;
}

export function detectLanCandidates() {
  const candidates = new Map();

  for (const [interfaceName, addresses] of Object.entries(networkInterfaces())) {
    if (!addresses || VIRTUAL_INTERFACE.test(interfaceName)) continue;

    for (const address of addresses) {
      if (address.internal) continue;

      const family = String(address.family);
      if (family !== 'IPv4' && family !== '4') continue;

      const ip = address.address;
      if (!ip || ip === '0.0.0.0' || LOOPBACK.test(ip) || APIPA.test(ip)) continue;

      const candidate = {
        address: ip,
        interfaceName,
        score: scoreInterface(interfaceName, ip),
      };
      const previous = candidates.get(ip);
      if (!previous || candidate.score > previous.score) {
        candidates.set(ip, candidate);
      }
    }
  }

  return [...candidates.values()].sort(
    (left, right) =>
      right.score - left.score || left.address.localeCompare(right.address),
  );
}

export function normalizeJoinHost(value) {
  const normalized = String(value ?? '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  return normalized.length > 0 ? normalized : null;
}

export function parseJoinHosts(value) {
  return [
    ...new Set(
      String(value ?? '')
        .split(/[,;]/)
        .map((item) => normalizeJoinHost(item))
        .filter((item) => item !== null),
    ),
  ];
}

export function buildJoinHostList(
  configuredHosts,
  detectedCandidates,
  preferredHost,
) {
  const hosts =
    configuredHosts.length > 0
      ? configuredHosts.map((address) => ({
          address,
          interfaceName: 'LAN',
          score: 999,
        }))
      : detectedCandidates;

  const result = [...hosts];
  const preferred = normalizeJoinHost(preferredHost);
  if (preferred && !result.some((host) => host.address === preferred)) {
    result.unshift({ address: preferred, interfaceName: 'configurada', score: 1000 });
  }

  const index = result.findIndex((host) => host.address === preferred);
  if (index > 0) result.unshift(result.splice(index, 1)[0]);
  return result;
}

const isCli =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCli) {
  const candidates = detectLanCandidates();
  if (process.argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify(candidates, null, 2)}\n`);
  } else {
    for (const candidate of candidates) {
      process.stdout.write(`${candidate.address}\n`);
    }
  }
}
