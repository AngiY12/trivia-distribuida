import { execSync } from 'node:child_process';

const NODES = [
  { name: 'node1', container: 'node1', url: process.env.NODE1_URL ?? 'http://localhost:4001' },
  { name: 'node2', container: 'node2', url: process.env.NODE2_URL ?? 'http://localhost:4002' },
];
const MANAGE_DOCKER = process.env.MANAGE_DOCKER !== 'false';
const PROMOTION_LIMIT_MS = Number(process.env.PROMOTION_LIMIT_MS ?? 6000);

async function api(baseUrl, path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: { 'content-type': 'application/json' },
    ...options,
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new Error(`${baseUrl}${path} -> HTTP ${response.status}: ${text}`);
  }
  return body;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(label, predicate, timeoutMs = 15000) {
  const started = Date.now();
  let lastError = null;
  while (Date.now() - started < timeoutMs) {
    try {
      const result = await predicate();
      if (result) {
        console.log(`  ok  ${label} (${Date.now() - started} ms)`);
        return result;
      }
    } catch (error) {
      lastError = error;
    }
    await sleep(300);
  }
  throw new Error(`Timeout esperando: ${label}${lastError ? ` (${lastError.message})` : ''}`);
}

async function readHealth(node) {
  try {
    return await api(node.url, '/health');
  } catch {
    return null;
  }
}

async function findClusterRoles() {
  const health = await Promise.all(NODES.map((node) => readHealth(node)));
  const activeIndex = health.findIndex((item) => item?.role === 'active');
  const passiveIndex = health.findIndex((item) => item?.role === 'passive');
  if (activeIndex < 0 || passiveIndex < 0 || activeIndex === passiveIndex) {
    return null;
  }
  return {
    active: { ...NODES[activeIndex], health: health[activeIndex] },
    passive: { ...NODES[passiveIndex], health: health[passiveIndex] },
  };
}

async function main() {
  console.log('=== CHAOS TEST: failover activo-pasivo de 2 nodos ===\n');

  if (MANAGE_DOCKER) {
    console.log('Asegurando ambos contenedores…');
    execSync('docker compose up -d node1 node2', { stdio: 'inherit' });
  }

  await waitFor(
    'ambos nodos responden y hay un único activo',
    async () => findClusterRoles(),
    20000,
  );

  const cluster = await findClusterRoles();
  if (!cluster) throw new Error('No se pudo identificar nodo activo y pasivo');

  const { active, passive } = cluster;
  console.log(
    `activo=${active.name} (term=${active.health.term}) pasivo=${passive.name} (term=${passive.health.term})\n`,
  );

  const quiz = (
    await api(active.url, '/api/quizzes', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Chaos Quiz',
        questions: [
          {
            text: '¿Cuál es la capital de Japón?',
            options: ['Seúl', 'Tokio', 'Pekín', 'Bangkok'],
            correctOptionIndex: 1,
            timeLimitMs: 60000,
          },
        ],
      }),
    })
  ).quiz;

  const session = await api(active.url, '/api/sessions', {
    method: 'POST',
    body: JSON.stringify({ quizId: quiz.id }),
  });
  console.log(`Sesión creada en ${active.name}. PIN=${session.pin}`);

  const player = await api(active.url, '/api/sessions/join', {
    method: 'POST',
    body: JSON.stringify({ pin: session.pin, name: 'Chaos Tester' }),
  });

  await api(active.url, `/api/sessions/${session.sessionId}/start`, {
    method: 'POST',
    body: JSON.stringify({ index: 0 }),
  });

  await api(active.url, `/api/sessions/${session.sessionId}/answers`, {
    method: 'POST',
    body: JSON.stringify({
      playerId: player.playerId,
      questionIndex: 0,
      optionIndex: 1,
      eventId: crypto.randomUUID(),
      submittedAt: Date.now(),
    }),
  });

  const before = await api(active.url, `/api/sessions/${session.sessionId}/resume?since=0`);
  console.log(
    `Estado antes del fallo: lastSeq=${before.lastSeq} answers=${before.state.answers.length}`,
  );

  console.log('\nEsperando replicación asíncrona al nodo pasivo…');
  await waitFor(
    `${passive.name} replicó la respuesta`,
    async () => {
      const replica = await api(
        passive.url,
        `/api/sessions/${session.sessionId}/resume?since=0`,
      );
      return (
        replica.state.answers.length >= 1 && replica.lastSeq >= before.lastSeq
      );
    },
    10000,
  );

  if (MANAGE_DOCKER) {
    console.log(`\nDeteniendo nodo activo ${active.name} (docker compose stop ${active.container})…`);
    execSync(`docker compose stop ${active.container}`, { stdio: 'inherit' });
  } else {
    console.log(
      `\nMANAGE_DOCKER=false: detén ${active.name} manualmente ahora. Esperando…`,
    );
  }

  const promotionStartedAt = Date.now();
  const promoted = await waitFor(
    `${passive.name} se promovió a activo (< ${PROMOTION_LIMIT_MS / 1000} s)`,
    async () => {
      const health = await api(passive.url, '/health');
      return health.role === 'active' ? health : false;
    },
    PROMOTION_LIMIT_MS,
  );
  const promotionMs = Date.now() - promotionStartedAt;
  console.log(
    `  ${passive.name} role=${promoted.role} term=${promoted.term} promoción=${promotionMs} ms`,
  );

  const resumed = await api(
    passive.url,
    `/api/sessions/${session.sessionId}/resume?since=${before.lastSeq}`,
  );
  if (resumed.state.answers.length < 1) {
    throw new Error('El nodo promovido no tiene las respuestas replicadas');
  }
  if (resumed.role !== 'active') {
    throw new Error(`Se esperaba role=active, se obtuvo ${resumed.role}`);
  }
  console.log(
    `  RESUME_SESSION OK: ${passive.name} seq=${resumed.lastSeq} answers=${resumed.state.answers.length} eventosNuevos=${resumed.events.length}`,
  );

  if (MANAGE_DOCKER) {
    console.log(`\nReiniciando ${active.name} (docker compose start ${active.container})…`);
    execSync(`docker compose start ${active.container}`, { stdio: 'inherit' });
    await waitFor(
      `${active.name} vuelve a estar online`,
      async () => {
        const health = await api(active.url, '/health');
        return health.status === 'ok' ? health : false;
      },
      15000,
    );
    await sleep(2000);
    const finalActive = await api(active.url, '/health');
    const finalPassive = await api(passive.url, '/health');
    console.log(
      `  ${active.name}: role=${finalActive.role} term=${finalActive.term}`,
    );
    console.log(
      `  ${passive.name}: role=${finalPassive.role} term=${finalPassive.term}`,
    );
    if (finalPassive.role !== 'active') {
      throw new Error(`${passive.name} debería seguir siendo el líder tras el rejoin`);
    }
  }

  console.log('\nCHAOS TEST OK: failover transparente verificado.');
}

main().catch((error) => {
  console.error('\nCHAOS TEST FAILED:', error.message);
  process.exit(1);
});
