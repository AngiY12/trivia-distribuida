const BASE_URL = process.env.BASE_URL ?? 'http://localhost:4001';

async function api(path, options = {}) {
  const response = await fetch(`${BASE_URL}${path}`, {
    headers: { 'content-type': 'application/json' },
    ...options,
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new Error(`${path} -> HTTP ${response.status}: ${text}`);
  }
  return body;
}

function log(step, detail) {
  console.log(`\n[${step}] ${detail ?? ''}`);
}

async function main() {
  log('health', JSON.stringify(await api('/health')));

  const quiz = (
    await api('/api/quizzes', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Smoke Test Quiz',
        questions: [
          {
            text: '¿Cuál es la capital de Francia?',
            options: ['Madrid', 'París', 'Roma', 'Berlín'],
            correctOptionIndex: 1,
            timeLimitMs: 20000,
          },
          {
            text: '¿2 + 2 = ?',
            options: ['3', '4', '5', '6'],
            correctOptionIndex: 1,
            timeLimitMs: 10000,
          },
        ],
      }),
    })
  ).quiz;
  log('quiz', `${quiz.title} (${quiz.id})`);

  const session = await api('/api/sessions', {
    method: 'POST',
    body: JSON.stringify({ quizId: quiz.id }),
  });
  log('session', `PIN ${session.pin} · id ${session.sessionId}`);

  const playerA = await api('/api/sessions/join', {
    method: 'POST',
    body: JSON.stringify({ pin: session.pin, name: 'Ada' }),
  });
  const playerB = await api('/api/sessions/join', {
    method: 'POST',
    body: JSON.stringify({ pin: session.pin, name: 'Linus' }),
  });
  log('join', `Ada=${playerA.playerId.slice(0, 8)} Linus=${playerB.playerId.slice(0, 8)}`);

  await api(`/api/sessions/${session.sessionId}/start`, {
    method: 'POST',
    body: JSON.stringify({ index: 0 }),
  });
  log('start', 'pregunta 0 iniciada');

  const answerA = await api(`/api/sessions/${session.sessionId}/answers`, {
    method: 'POST',
    body: JSON.stringify({
      playerId: playerA.playerId,
      questionIndex: 0,
      optionIndex: 1,
      eventId: crypto.randomUUID(),
      submittedAt: Date.now(),
    }),
  });
  const answerB = await api(`/api/sessions/${session.sessionId}/answers`, {
    method: 'POST',
    body: JSON.stringify({
      playerId: playerB.playerId,
      questionIndex: 0,
      optionIndex: 0,
      eventId: crypto.randomUUID(),
      submittedAt: Date.now(),
    }),
  });
  log('answers', `Ada=${answerA.points}pts Linus=${answerB.points}pts`);

  const duplicate = await api(`/api/sessions/${session.sessionId}/answers`, {
    method: 'POST',
    body: JSON.stringify({
      playerId: playerA.playerId,
      questionIndex: 0,
      optionIndex: 1,
      eventId: answerA.eventId,
      submittedAt: Date.now(),
    }),
  });
  log('idempotencia', `duplicate=${duplicate.duplicate} points=${duplicate.points}`);

  await api(`/api/sessions/${session.sessionId}/reveal`, {
    method: 'POST',
    body: '{}',
  });

  const scoreboard = await api(`/api/sessions/${session.sessionId}/scoreboard`);
  log('scoreboard', JSON.stringify(scoreboard.scoreboard));

  const resume = await api(`/api/sessions/${session.sessionId}/resume?since=0`);
  log('resume', `lastSeq=${resume.lastSeq} events=${resume.events.length} role=${resume.role}`);

  console.log('\nSMOKE OK');
}

main().catch((error) => {
  console.error('\nSMOKE FAILED:', error.message);
  process.exit(1);
});
