import { useEffect, useState } from 'react';
import type { AppState, TriviaAppController } from '../TriviaAppController';
import { currentQuestion } from '../../../domain/scoreboard';
import { JoinPanel } from './JoinPanel';
import { ResultsView } from './ResultsView';

interface Props {
  controller: TriviaAppController;
  state: AppState;
}

function readPinFromUrl(): string {
  try {
    const raw = new URLSearchParams(window.location.search).get('pin') ?? '';
    return raw.replace(/\D/g, '').slice(0, 6);
  } catch {
    return '';
  }
}

export function PlayView({ controller, state }: Props) {
  const [pin] = useState(readPinFromUrl);
  const [now, setNow] = useState(() => Date.now());
  const [selection, setSelection] = useState<{
    questionIndex: number;
    optionIndex: number;
  } | null>(null);

  const { player, session, lastAnswer, scoreboard } = state;

  useEffect(() => {
    if (session?.phase !== 'QUESTION') return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, [session?.phase, session?.currentQuestionIndex]);

  const myAnswer =
    session && player
      ? session.answers.find(
          (answer) =>
            answer.playerId === player.playerId &&
            answer.questionIndex === session.currentQuestionIndex,
        )
      : undefined;

  useEffect(() => {
    if (myAnswer) {
      setSelection({
        questionIndex: myAnswer.questionIndex,
        optionIndex: myAnswer.optionIndex,
      });
    }
  }, [myAnswer?.eventId]);

  if (!player) {
    return (
      <JoinPanel
        controller={controller}
        initialPin={pin}
        pending={state.pendingAction === 'join'}
      />
    );
  }

  if (session?.phase === 'ENDED') {
    return <ResultsView scoreboard={scoreboard} player={player} />;
  }

  const currentIndex = session?.currentQuestionIndex ?? -1;
  const me = scoreboard.find((entry) => entry.playerId === player.playerId);
  const immediateAnswer =
    lastAnswer && lastAnswer.questionIndex === currentIndex ? lastAnswer : null;
  const feedback = immediateAnswer
    ? {
        isCorrect: immediateAnswer.isCorrect,
        points: immediateAnswer.points,
        totalScore: immediateAnswer.totalScore,
      }
    : myAnswer
      ? {
          isCorrect: myAnswer.isCorrect,
          points: myAnswer.points,
          totalScore:
            me?.score ?? session?.players[player.playerId]?.score ?? myAnswer.points,
        }
      : null;
  const answered = feedback !== null;
  const selectedIndex =
    myAnswer?.optionIndex ??
    (selection && selection.questionIndex === currentIndex ? selection.optionIndex : null) ??
    null;
  const totalScore =
    feedback?.totalScore ?? me?.score ?? session?.players[player.playerId]?.score ?? 0;

  const serverNow = now + state.serverTimeOffset;
  const question = currentQuestion(session);
  const remaining =
    session?.phase === 'QUESTION' && state.questionDeadlineLocal !== null
      ? Math.max(0, state.questionDeadlineLocal - now)
      : session?.questionEndsAt
        ? Math.max(0, session.questionEndsAt - serverNow)
        : 0;
  const duration =
    state.questionDurationMs ??
    (session?.questionStartedAt && session?.questionEndsAt
      ? Math.max(1, session.questionEndsAt - session.questionStartedAt)
      : 1);
  const percent = Math.min(100, Math.max(0, Math.round((remaining / duration) * 100)));
  const selectedForCurrent =
    selection !== null && selection.questionIndex === currentIndex;
  const canAnswer =
    session?.phase === 'QUESTION' &&
    remaining > 0 &&
    !answered &&
    state.pendingAction !== 'answer' &&
    !selectedForCurrent;
  const sending = state.pendingAction === 'answer';

  return (
    <div className="play-layout">
      <section className="card player-card">
        <div className="row wrap between">
          <div>
            <span className="label">Jugador</span>
            <h2>{player.name}</h2>
          </div>
          <div className="right">
            <span className="label">PIN</span>
            <div className="pin small">{player.pin}</div>
          </div>
        </div>
        <div className="row wrap">
          <span className="badge">{session?.phase ?? 'CARGANDO'}</span>
          {me && <span className="badge">puesto #{me.rank}</span>}
          <span className="badge">{totalScore} pts</span>
        </div>
      </section>

      {scoreboard.length > 0 && (
        <section className="card live-board">
          <div className="row between">
            <span className="label">Marcador en vivo</span>
            <span className="muted">Top 3</span>
          </div>
          <ol className="live-board-list">
            {scoreboard.slice(0, 3).map((entry) => (
              <li
                key={entry.playerId}
                className={entry.playerId === player.playerId ? 'me' : ''}
              >
                <span className="live-rank">#{entry.rank}</span>
                <span className="live-name">{entry.name}</span>
                <span className="live-score">{entry.score} pts</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {!session && <section className="card">Conectando con la sesión…</section>}

      {session && session.phase === 'LOBBY' && (
        <section className="card lobby-card">
          <span className="lobby-dot" />
          <div>
            <h2>Estás dentro</h2>
            <p className="muted">Esperando a que el host inicie la partida…</p>
            <p className="muted">Quiz: {session.quiz.title}</p>
          </div>
        </section>
      )}

      {session && question && (session.phase === 'QUESTION' || session.phase === 'REVEAL') && (
        <section className="card">
          <div className="row between">
            <span className="muted">
              Pregunta {session.currentQuestionIndex + 1} / {session.quiz.questions.length}
            </span>
            <span className="strong">
              {session.phase === 'QUESTION'
                ? `${Math.ceil(remaining / 1000)} s`
                : 'Tiempo terminado'}
            </span>
          </div>
          {session.phase === 'QUESTION' && (
            <div className="timer">
              <div style={{ width: `${percent}%` }} />
            </div>
          )}
          <h2 className="question-text">{question.text}</h2>
          <div className="answer-grid">
            {question.options.map((option, index) => {
              const isRevealedCorrect =
                session.phase === 'REVEAL' && index === question.correctOptionIndex;
              const isSelected = selectedIndex === index;
              const isChosenCorrect = isSelected && feedback?.isCorrect === true;
              const isChosenWrong = isSelected && feedback?.isCorrect === false;
              const className = [
                'answer',
                isRevealedCorrect || isChosenCorrect ? 'correct' : '',
                isChosenWrong ? 'wrong' : '',
                isSelected && !feedback ? 'selected' : '',
              ]
                .filter(Boolean)
                .join(' ');

              return (
                <button
                  key={index}
                  className={className}
                  disabled={!canAnswer}
                  onClick={() => {
                    if (!canAnswer) return;
                    setSelection({ questionIndex: currentIndex, optionIndex: index });
                    void controller.submitAnswer(index);
                  }}
                >
                  <span className="answer-index">{String.fromCharCode(65 + index)}</span>
                  {option}
                </button>
              );
            })}
          </div>

          {feedback && (
            <div
              className={feedback.isCorrect ? 'feedback-card correct' : 'feedback-card wrong'}
            >
              <span className="feedback-mark">{feedback.isCorrect ? 'OK' : 'X'}</span>
              <div>
                <strong className="feedback-title">
                  {feedback.isCorrect ? '¡Correcto!' : 'Incorrecto'}
                </strong>
                <p className="feedback-points">
                  {feedback.isCorrect ? `+${feedback.points} pts` : '0 pts'} · Total:{' '}
                  {feedback.totalScore} pts
                </p>
              </div>
            </div>
          )}

          {session.phase === 'QUESTION' && !feedback && selectedIndex !== null && (
            <p className={sending ? 'notice' : 'notice warn'}>
              {sending
                ? 'Enviando respuesta…'
                : 'Respuesta en cola; se confirmará al reconectar.'}
            </p>
          )}

          {session.phase === 'QUESTION' &&
            !feedback &&
            selectedIndex === null &&
            remaining <= 0 && (
              <p className="notice warn">Se acabó el tiempo para responder.</p>
            )}
        </section>
      )}
    </div>
  );
}
