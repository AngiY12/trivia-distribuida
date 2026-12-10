import { spawnSync } from 'node:child_process';
import { detectLanCandidates } from '../deploy/lan-info.mjs';

const env = { ...process.env };

if (!env.JOIN_HOST) {
  const candidates = detectLanCandidates();
  if (candidates.length > 0) {
    env.JOIN_HOST = candidates[0].address;
    if (!env.JOIN_HOSTS) {
      env.JOIN_HOSTS = candidates.map((c) => c.address).join(',');
    }
    console.log(`[docker:up] IP LAN detectada para el QR: ${env.JOIN_HOST}`);
  } else {
    console.log(
      '[docker:up] No se detectó IP LAN automáticamente. Puedes pasar JOIN_HOST=<TU_IP> npm run docker:up',
    );
  }
} else {
  console.log(`[docker:up] Usando JOIN_HOST=${env.JOIN_HOST}`);
}

const extraArgs = process.argv.slice(2);
const args = ['compose', 'up', '-d', '--build', '--remove-orphans', ...extraArgs];

const result = spawnSync('docker', args, {
  stdio: 'inherit',
  env,
});

process.exit(result.status ?? 1);
