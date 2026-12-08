import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ScoreCalculator } = require('../backend/dist/services/game-service/domain/ScoreCalculator.js');
const { IdempotencyGuard } = require('../backend/dist/services/game-service/domain/IdempotencyGuard.js');
const { StateReconciler } = require('../backend/dist/services/game-service/domain/StateReconciler.js');

function section(name) {
  console.log(`\n[${name}]`);
}

function main() {
  section('ScoreCalculator: cálculo justo por tiempo');
  const startedAt = 1000;
  const endsAt = 21000;
  const fast = ScoreCalculator.calculate({
    isCorrect: true,
    questionStartedAt: startedAt,
    questionEndsAt: endsAt,
    receivedAt: startedAt + 1000,
  });
  const slow = ScoreCalculator.calculate({
    isCorrect: true,
    questionStartedAt: startedAt,
    questionEndsAt: endsAt,
    receivedAt: endsAt - 1000,
  });
  const wrong = ScoreCalculator.calculate({
    isCorrect: false,
    questionStartedAt: startedAt,
    questionEndsAt: endsAt,
    receivedAt: startedAt + 100,
  });
  assert.equal(wrong.points, 0, 'respuesta incorrecta debe valer 0');
  assert.ok(fast.points > slow.points, 'responder antes debe dar más puntos');
  assert.ok(fast.points <= 1000 && fast.points >= 500, 'puntos dentro del rango base+bonus');
  console.log(`  rapida=${fast.points}pts lenta=${slow.points}pts incorrecta=${wrong.points}pts OK`);

  section('IdempotencyGuard: deduplicación por eventId');
  const guard = new IdempotencyGuard();
  assert.equal(guard.mark('evt-1'), true);
  assert.equal(guard.mark('evt-1'), false);
  assert.equal(guard.has('evt-1'), true);
  assert.equal(guard.mark('evt-2'), true);
  assert.equal(guard.size(), 2);
  console.log('  primer mark=true, segundo mark=false OK');

  section('StateReconciler: replay determinista y deduplicación');
  const quiz = {
    id: 'q1',
    title: 'Test',
    createdAt: 0,
    questions: [
      {
        id: 'qq1',
        text: '¿2 + 2?',
        options: ['3', '4'],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
    ],
  };
  const base = { origin: 'domain-test', timestamp: 0 };
  const events = [
    {
      ...base,
      eventId: 'e1',
      seq: 1,
      type: 'SESSION_CREATED',
      sessionId: 's1',
      payload: { sessionId: 's1', pin: '123456', quiz, createdAt: 0 },
    },
    {
      ...base,
      eventId: 'e2',
      seq: 2,
      type: 'PLAYER_JOINED',
      sessionId: 's1',
      payload: { playerId: 'p1', name: 'Ada', joinedAt: 0 },
    },
    {
      ...base,
      eventId: 'e3',
      seq: 3,
      type: 'QUESTION_STARTED',
      sessionId: 's1',
      payload: { questionIndex: 0, startedAt: 1000, endsAt: 21000 },
    },
    {
      ...base,
      eventId: 'e4',
      seq: 4,
      type: 'ANSWER_SUBMITTED',
      sessionId: 's1',
      payload: {
        answer: {
          eventId: 'a1',
          sessionId: 's1',
          playerId: 'p1',
          questionIndex: 0,
          optionIndex: 1,
          submittedAt: 2000,
          receivedAt: 2000,
          latencyMs: 0,
          isCorrect: true,
          points: 975,
        },
      },
    },
    {
      ...base,
      eventId: 'e5',
      seq: 5,
      type: 'QUESTION_REVEALED',
      sessionId: 's1',
      payload: { questionIndex: 0 },
    },
  ];

  const state = StateReconciler.replay(events);
  assert.equal(state.phase, 'REVEAL');
  assert.equal(state.players.p1.score, 975);
  assert.equal(state.answers.length, 1);
  console.log(`  fase=${state.phase} score=${state.players.p1.score} answers=${state.answers.length} OK`);

  const replayedDuplicate = StateReconciler.apply(state, {
    ...base,
    eventId: 'e4',
    seq: 6,
    type: 'ANSWER_SUBMITTED',
    sessionId: 's1',
    payload: events[3].payload,
  });
  assert.equal(replayedDuplicate.answers.length, 1, 'eventId duplicado no debe duplicar respuesta');
  assert.equal(replayedDuplicate.players.p1.score, 975, 'eventId duplicado no debe sumar puntos');
  console.log('  evento duplicado ignorado por eventId OK');

  console.log('\nDOMAIN TEST OK');
}

main();

