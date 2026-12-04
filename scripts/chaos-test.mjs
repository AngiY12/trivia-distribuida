import { execSync } from 'node:child_process';

const NODE1 = process.env.NODE1_URL ?? 'http://localhost:4001';
const NODE2 = process.env.NODE2_URL ?? 'http://localhost:4002';
const MANAGE_DOCKER = process.env.MANAGE_DOCKER !== 'false';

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

async function main() {
  console.log('=== CHAOS TEST: failover activo-pasivo de 2 nodos ===\n');

  const health1 = await api(NODE1, '/health');
  const health2 = await api(NODE2, '/health');
  console.log(`node1: role=${health1.role} term=${health1.term} seq=${health1.lastSeq}`);
  console.log(`node2: role=${health2.role} term=${health2.term} seq=${health2.lastSeq}\n`);

  const quiz = (
    await api(NODE1, '/api/quizzes', {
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

  const session = await api(NODE1, '/api/sessions', {
    method: 'POST',
    body: JSON.stringify({ quizId: quiz.id }),
  });
  console.log(`Sesión creada en node1. PIN=${session.pin}`);

  const player = await api(NODE1, '/api/sessions/join', {
    method: 'POST',
    body: JSON.stringify({ pin: session.pin, name: 'Chaos Tester' }),
  });

  await api(NODE1, `/api/sessions/${session.sessionId}/start`, {
    method: 'POST',
    body: JSON.stringify({ index: 0 }),
  });

  await api(NODE1, `/api/sessions/${session.sessionId}/answers`, {
    method: 'POST',
    body: JSON.stringify({
      playerId: player.playerId,
      questionIndex: 0,
      optionIndex: 1,
      eventId: crypto.randomUUID(),
      submittedAt: Date.now(),
    }),
  });

  const before = await api(NODE1, `/api/sessions/${session.sessionId}/resume?since=0`);
  console.log(`Estado antes del fallo: lastSeq=${before.lastSeq} answers=${before.state.answers.length}`);

  console.log('\nEsperando replicación asíncrona al nodo pasivo…');
  await waitFor(
    'node2 replicó la respuesta',
    async () => {
      const replica = await api(NODE2, `/api/sessions/${session.sessionId}/resume?since=0`);
      return replica.state.answers.length >= 1 && replica.lastSeq >= before.lastSeq;
    },
    10000,
  );

  if (MANAGE_DOCKER) {
    console.log('\nDeteniendo node1 (docker compose stop node1)…');
    execSync('docker compose stop node1', { stdio: 'inherit' });
  } else {
    console.log('\nMANAGE_DOCKER=false: detén node1 manualmente ahora. Esperando…');
  }

  const promoted = await waitFor(
    'node2 se promovió a activo (< 1.5 s + margen)',
    async () => {
      const health = await api(NODE2, '/health');
      return health.role === 'active' ? health : false;
    },
    12000,
  );
  console.log(`  node2 role=${promoted.role} term=${promoted.term}`);

  const resumed = await api(
    NODE2,
    `/api/sessions/${session.sessionId}/resume?since=${before.lastSeq}`,
  );
  if (resumed.state.answers.length < 1) {
    throw new Error('El nodo promovido no tiene las respuestas replicadas');
  }
  if (resumed.role !== 'active') {
    throw new Error(`Se esperaba role=active, se obtuvo ${resumed.role}`);
  }
  console.log(
    `  RESUME_SESSION OK: node2 seq=${resumed.lastSeq} answers=${resumed.state.answers.length} eventosNuevos=${resumed.events.length}`,
  );

  if (MANAGE_DOCKER) {
    console.log('\nReiniciando node1 (docker compose start node1)…');
    execSync('docker compose start node1', { stdio: 'inherit' });
    await waitFor(
      'node1 vuelve a estar online',
      async () => {
        const health = await api(NODE1, '/health');
        return health.status === 'ok' ? health : false;
      },
      15000,
    );
    await sleep(2000);
    const final1 = await api(NODE1, '/health');
    const final2 = await api(NODE2, '/health');
    console.log(`  node1: role=${final1.role} term=${final1.term}`);
    console.log(`  node2: role=${final2.role} term=${final2.term}`);
    if (final2.role !== 'active') {
      throw new Error('node2 debería seguir siendo el líder tras el rejoin');
    }
  }

  console.log('\nCHAOS TEST OK: failover transparente verificado.');
}

main().catch((error) => {
  console.error('\nCHAOS TEST FAILED:', error.message);
  process.exit(1);
});
