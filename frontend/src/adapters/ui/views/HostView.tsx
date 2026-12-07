import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { AppState, TriviaAppController } from '../TriviaAppController';

interface Props {
  controller: TriviaAppController;
  state: AppState;
  onNavigate: (tab: 'create') => void;
}

export function HostView({ controller, state, onNavigate }: Props) {
  const [quizId, setQuizId] = useState('');
  const [joinHost, setJoinHost] = useState(() => window.location.hostname);
  const [now, setNow] = useState(() => Date.now());
  const { host, session, pendingAction } = state;

  useEffect(() => {
    let active = true;
    fetch('/join-info')
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { host?: string } | null) => {
        if (active && data?.host) setJoinHost(data.host);
      })
      .catch(() => {
        // Sin endpoint (p. ej. vite dev): se usa el hostname actual.
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!session || session.phase !== 'QUESTION') return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, [session?.phase, session?.currentQuestionIndex]);

  if (!host) {
    return (
      <section className="card narrow">
        <h2>Host de trivia</h2>
        {state.quizzes.length === 0 ? (
          <p className="muted">
            Aún no hay quizzes.{' '}
            <button type="button" className="link" onClick={() => onNavigate('create')}>
              Crea el primero
            </button>
            .
          </p>
        ) : (
          <div className="row wrap">
            <select value={quizId} onChange={(event) => setQuizId(event.target.value)}>
              <option value="">Selecciona un quiz…</option>
              {state.quizzes.map((quiz) => (
                <option key={quiz.id} value={quiz.id}>
                  {quiz.title} ({quiz.questions.length} preguntas)
                </option>
              ))}
            </select>
            <button
              className="big"
              disabled={!quizId || pendingAction === 'host'}
              onClick={() => void controller.hostQuiz(quizId)}
            >
              {pendingAction === 'host' ? 'Creando…' : 'Crear sesión'}
            </button>
          </div>
        )}
      </section>
    );
  }

  const phase = session?.phase ?? 'LOBBY';
  const currentIndex = session?.currentQuestionIndex ?? -1;
  const totalQuestions = session?.quiz.questions.length ?? 0;
  const questionNumber = currentIndex + 1;
  const playersCount = session ? Object.keys(session.players).length : 0;
  const answeredCount =
    session && currentIndex >= 0
      ? session.answers.filter((answer) => answer.questionIndex === currentIndex).length
      : 0;
  const ended = phase === 'ENDED';
  const isLastQuestion =
    session !== null && currentIndex >= totalQuestions - 1 && currentIndex >= 0;
  const answeredPercent = ended
    ? 100
    : playersCount > 0
      ? Math.round((answeredCount / playersCount) * 100)
      : 0;

  const serverNow = now + state.serverTimeOffset;
  const remainingMs =
    session?.phase === 'QUESTION' && state.questionDeadlineLocal !== null
      ? Math.max(0, state.questionDeadlineLocal - now)
      : session?.questionEndsAt
        ? Math.max(0, session.questionEndsAt - serverNow)
        : 0;
  const durationMs = state.questionDurationMs ?? 1;
  const timerPercent =
    phase === 'QUESTION'
      ? Math.min(100, Math.max(0, Math.round((remainingMs / durationMs) * 100)))
      : 0;
  const scoreboard = state.scoreboard;

  const canStart = session !== null && phase === 'LOBBY';
  const canNext =
    session !== null &&
    (phase === 'QUESTION' || phase === 'REVEAL') &&
    !isLastQuestion;
  const canEnd = session !== null && !ended;
  const busyHost = pendingAction === 'start' || pendingAction === 'end';

  const phaseLabel = ended
    ? 'FINALIZADA'
    : phase === 'LOBBY'
      ? 'SALA'
      : phase === 'QUESTION'
        ? 'EN JUEGO'
        : 'REVELADA';
  const phaseBadgeClass =
    ended ? 'badge' : phase === 'QUESTION' ? 'badge ok' : 'badge warn';
  const statusTitle = ended
    ? 'Partida finalizada'
    : phase === 'LOBBY'
      ? 'Sala en espera'
      : `Pregunta ${questionNumber} en curso`;

  const qrSection = ended
    ? 'ENDED'
    : phase === 'LOBBY'
      ? 'LOBBY'
      : phase === 'QUESTION'
        ? `Q${Math.max(1, questionNumber)}`
        : `R${Math.max(1, questionNumber)}`;
  const qrParams = new URLSearchParams({ pin: host.pin });
  if (session?.id) qrParams.set('session', session.id);
  qrParams.set('section', qrSection);
  const portPart = window.location.port ? `:${window.location.port}` : ':8080';
  const joinUrl = `${window.location.protocol}//${joinHost}${portPart}/?${qrParams.toString()}`;
  const qrKey = `${session?.id ?? host.pin}:${qrSection}`;

  return (
    <>
      <div className="host-stage">
        <section className="card host-join-panel">
        <span className="label">PIN de la sesión</span>
        <div className="pin pin-hero">{host.pin}</div>
        <p className="muted host-quiz-title">{host.quizTitle}</p>
        <div className="row wrap center">
          <span className="badge">{playersCount} jugadores</span>
        </div>

        <div className="qr-box">
          <QRCodeSVG
            key={qrKey}
            value={joinUrl}
            size={200}
            level="M"
            marginSize={2}
            bgColor="#ffffff"
            fgColor="#0b1020"
            title={`Unirse a la sala ${host.pin} (${qrSection})`}
          />
        </div>
        <p className="muted qr-caption">
          Escanea desde un celular en la misma red Wi-Fi · QR {qrSection}
        </p>
        <p className="mono qr-url">{joinUrl}</p>
        <a className="qr-link" href={joinUrl} target="_blank" rel="noreferrer">
          Abrir enlace de unión
        </a>
      </section>

      <section className="card host-control-panel">
        <div className="host-status-head">
          <div>
            <span className="label">Estado</span>
            <h2>{statusTitle}</h2>
          </div>
          <span className={phaseBadgeClass}>{phaseLabel}</span>
        </div>

        <div className="host-metrics">
          <div>
            <span className="metric-value">
              {phase === 'LOBBY' ? playersCount : `${answeredCount}/${playersCount}`}
            </span>
            <span className="metric-label">
              {phase === 'LOBBY' ? 'jugadores conectados' : 'jugadores han respondido'}
            </span>
          </div>
          <div>
            <span className="metric-value">
              {Math.max(0, questionNumber)}/{totalQuestions}
            </span>
            <span className="metric-label">pregunta</span>
          </div>
          <div>
            <span className="metric-value">
              {phase === 'QUESTION' ? `${Math.ceil(remainingMs / 1000)} s` : '—'}
            </span>
            <span className="metric-label">tiempo restante</span>
          </div>
        </div>

        <div className="answer-progress">
          <div style={{ width: `${answeredPercent}%` }} />
        </div>

        {phase === 'QUESTION' && (
          <div className="timer host-timer">
            <div style={{ width: `${timerPercent}%` }} />
          </div>
        )}

        <p className="muted host-scoring-note">
          Acierto: 500 pts base + hasta 500 por rapidez.
        </p>

        <div className="host-actions">
          <button
            className="big"
            disabled={!canStart || busyHost}
            onClick={() => void controller.startQuestion()}
          >
            {pendingAction === 'start' && phase === 'LOBBY'
              ? 'Iniciando…'
              : 'Iniciar Partida'}
          </button>
          <button
            className="big secondary"
            disabled={!canNext || busyHost}
            onClick={() => void controller.startQuestion()}
          >
            {pendingAction === 'start' && phase !== 'LOBBY'
              ? 'Avanzando…'
              : 'Siguiente Pregunta'}
          </button>
          <button
            className="big danger"
            disabled={!canEnd || busyHost}
            onClick={() => void controller.endSession()}
          >
            {pendingAction === 'end' ? 'Finalizando…' : 'Finalizar'}
          </button>
        </div>

        {ended ? (
          <p className="muted">Crea una nueva sala para jugar otra partida.</p>
        ) : phase === 'LOBBY' ? (
          <p className="muted">
            Comparte el PIN o el QR. Al iniciar, cada pregunta avanza sola cuando
            termina el tiempo.
          </p>
        ) : isLastQuestion ? (
          <p className="muted">
            Última pregunta: al terminar el tiempo se muestran los resultados
            automáticamente. También puedes finalizar ahora.
          </p>
        ) : (
          <p className="muted">
            La siguiente pregunta avanza automáticamente al terminar el tiempo;
            también puedes avanzar antes.
          </p>
        )}

        <button
          type="button"
          className="ghost small"
          disabled={busyHost}
          onClick={() => controller.newSession()}
        >
          Nueva Sala / Elegir Quiz
        </button>
        </section>
      </div>

      <section className="card host-leaderboard">
        <div className="row between">
          <h3>Marcador en vivo</h3>
          <span className="muted">{scoreboard.length} jugadores</span>
        </div>
        {scoreboard.length === 0 ? (
          <p className="muted">Aún no hay jugadores en la sala.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Jugador</th>
                <th>Aciertos</th>
                <th>Puntos</th>
              </tr>
            </thead>
            <tbody>
              {scoreboard.slice(0, 8).map((entry) => (
                <tr key={entry.playerId}>
                  <td>{entry.rank}</td>
                  <td>{entry.name}</td>
                  <td>{entry.correctAnswers}</td>
                  <td className="strong">{entry.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {scoreboard.length > 8 && (
          <p className="muted">Mostrando el top 8 de {scoreboard.length} jugadores.</p>
        )}
      </section>
    </>
  );
}
