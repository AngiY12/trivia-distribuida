import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const backendDir = join(appRoot, 'backend');
const frontendDir = join(appRoot, 'frontend');
const frontendPort = process.env.FRONTEND_PORT ?? '8080';

const children = new Map();
let stopping = false;
let exitCode = 0;

function startChild(name, script, cwd, env) {
  const child = spawn(process.execPath, [script], {
    cwd,
    env,
    stdio: 'inherit',
  });
  children.set(name, child);

  child.on('error', (error) => {
    console.error(`[nodo] ${name} no pudo iniciar: ${String(error)}`);
    requestStop(1);
  });

  child.on('exit', (code, signal) => {
    console.log(
      `[nodo] ${name} termino (code=${code ?? 'null'}, signal=${signal ?? 'null'})`,
    );
    if (!stopping) requestStop(code ?? 1);
    maybeExit();
  });
}

function requestStop(code) {
  if (stopping) return;
  stopping = true;
  exitCode = code;

  for (const child of children.values()) {
    if (child.exitCode === null && child.signalCode === null) {
      try {
        child.kill('SIGTERM');
      } catch {
        // El proceso ya no existe.
      }
    }
  }

  const force = setTimeout(() => {
    for (const child of children.values()) {
      if (child.exitCode === null && child.signalCode === null) {
        try {
          child.kill('SIGKILL');
        } catch {
          // El proceso ya no existe.
        }
      }
    }
    process.exit(exitCode);
  }, 5000);
  force.unref();
}

function maybeExit() {
  if (!stopping) return;
  for (const child of children.values()) {
    if (child.exitCode === null && child.signalCode === null) return;
  }
  process.exit(exitCode);
}

console.log(
  `[nodo] backend :${process.env.PORT} | frontend :${frontendPort} | JOIN_HOST=${process.env.JOIN_HOST ?? 'auto'}`,
);

startChild(
  'backend',
  join(backendDir, 'dist', 'main.js'),
  backendDir,
  process.env,
);

startChild(
  'frontend',
  join(frontendDir, 'server.mjs'),
  frontendDir,
  { ...process.env, PORT: frontendPort },
);

process.on('SIGINT', () => requestStop(0));
process.on('SIGTERM', () => requestStop(0));
