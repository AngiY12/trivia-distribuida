import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { AppState, TriviaAppController } from '../TriviaAppController';

interface Props {
  controller: TriviaAppController;
  state: AppState;
  onNavigate: (tab: 'create') => void;
}

interface JoinHostOption {
  address: string;
  interface?: string;
  label?: string;
}

interface JoinInfoResponse {
  host?: string;
  port?: number;
  hosts?: JoinHostOption[];
}

const JOIN_HOST_STORAGE_KEY = 'trivia.joinHost';

interface FrontendLocation {
  host: string;
  port: string;
  protocol: string;
}

function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '[::1]' ||
    normalized === '0.0.0.0'
  );
}

function sanitizeJoinHost(value: string): string {
  return value
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '');
}

function storedJoinHost(): string | null {
  try {
    const value = localStorage.getItem(JOIN_HOST_STORAGE_KEY);
    return value ? sanitizeJoinHost(value) || null : null;
  } catch {
    return null;
  }
}

function parseFrontendLocation(baseUrl: string): FrontendLocation {
  try {
    const parsed = new URL(baseUrl);
    return {
      host: parsed.hostname,
      port:
        parsed.port ||
        (parsed.protocol === 'https:' ? '443' : '80'),
      protocol: parsed.protocol,
    };
  } catch {
    return {
      host: window.location.hostname,
      port: window.location.port || (window.location.protocol === 'https:' ? '443' : '80'),
      protocol: window.location.protocol,
    };
  }
}

export function HostView({ controller, state, onNavigate }: Props) {
  const activeFrontendUrl = controller.getActiveFrontendUrl();
  const initialLocation = parseFrontendLocation(activeFrontendUrl);
  const [quizId, setQuizId] = useState('');
  const [joinHost, setJoinHost] = useState(
    () => storedJoinHost() ?? initialLocation.host,
  );
  const [joinPort, setJoinPort] = useState(() => initialLocation.port);
  const [joinProtocol, setJoinProtocol] = useState(() => initialLocation.protocol);
  const [joinHosts, setJoinHosts] = useState<JoinHostOption[]>([]);
  const [customHostInput, setCustomHostInput] = useState(
    () => storedJoinHost() ?? (isLoopbackHost(initialLocation.host) ? '' : initialLocation.host),
  );
  const [now, setNow] = useState(() => Date.now());
  const { host, session, pendingAction } = state;

  useEffect(() => {
    let active = true;
    const fallback = parseFrontendLocation(activeFrontendUrl);

    const applyFallback = (): void => {
      if (!active) return;
      setJoinHosts([]);
      setJoinHost(fallback.host);
      setJoinPort(fallback.port);
      setJoinProtocol(fallback.protocol);
    };

    fetch(`${activeFrontendUrl}/join-info`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data: JoinInfoResponse | null) => {
        if (!active) return;
        if (!data) {
          applyFallback();
          return;
        }

        const options = Array.isArray(data.hosts)
          ? data.hosts.filter((item) => item?.address && !isLoopbackHost(item.address))
          : [];
        setJoinHosts(options);

        const stored = storedJoinHost();
        const serverHost = data.host && !isLoopbackHost(data.host) ? data.host : null;
        const browserHost = !isLoopbackHost(fallback.host) ? fallback.host : null;
        const preferred =
          (stored && !isLoopbackHost(stored) ? stored : null) ??
          serverHost ??
          browserHost ??
          data.host ??
          fallback.host;
        setJoinHost(preferred);
        setCustomHostInput(isLoopbackHost(preferred) ? '' : preferred);
        setJoinPort(String(data.port || fallback.port));
        setJoinProtocol(fallback.protocol);
      })
      .catch(() => {
        // Si el frontend del nodo activo no responde, se usa su URL conocida.
        applyFallback();
      });
    return () => {
      active = false;
    };
  }, [activeFrontendUrl]);

  const chooseJoinHost = (address: string): void => {
    const cleaned = sanitizeJoinHost(address);
    if (!cleaned) return;
    setJoinHost(cleaned);
    setCustomHostInput(isLoopbackHost(cleaned) ? '' : cleaned);
    try {
      localStorage.setItem(JOIN_HOST_STORAGE_KEY, cleaned);
    } catch {
      // localStorage no disponible.
    }
  };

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
  const portPart = joinPort ? `:${joinPort}` : '';
  const joinUrl = `${joinProtocol}//${joinHost}${portPart}/?${qrParams.toString()}`;
  const qrKey = `${session?.id ?? host.pin}:${qrSection}:${joinHost}:${joinPort}`;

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
        {joinHosts.length > 1 ? (
          <label className="join-host-picker">
            <span className="label">IP LAN para el QR</span>
            <select
              value={joinHost}
              onChange={(event) => chooseJoinHost(event.target.value)}
            >
              {joinHosts.map((item) => (
                <option key={item.address} value={item.address}>
                  {item.address}
                  {item.interface ? ` · ${item.interface}` : ''}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <form
            className="join-host-picker"
            onSubmit={(event) => {
              event.preventDefault();
              chooseJoinHost(customHostInput);
            }}
          >
            <span className="label">IP LAN para el QR</span>
            <div className="row">
              <input
                type="text"
                placeholder="Ej: 192.168.1.50"
                value={customHostInput}
                onChange={(event) => setCustomHostInput(event.target.value)}
              />
              <button type="submit" className="ghost small">
                Aplicar
              </button>
            </div>
            {isLoopbackHost(joinHost) && (
              <p className="muted qr-caption">
                El QR apunta a {joinHost}. Ingresa tu IP LAN o inicia con{' '}
                <span className="mono">npm run docker:up</span> para escanear desde un celular.
              </p>
            )}
          </form>
        )}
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
