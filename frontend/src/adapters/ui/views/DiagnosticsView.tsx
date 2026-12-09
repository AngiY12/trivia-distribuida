import { useEffect, useState } from 'react';
import type { AppState, TriviaAppController } from '../TriviaAppController';

interface Props {
  controller: TriviaAppController;
  state: AppState;
}

function formatAge(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function formatUptime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours > 0) return `${hours} h ${minutes % 60} min`;
  if (minutes > 0) return `${minutes} min ${seconds % 60} s`;
  return `${seconds} s`;
}

function formatClock(at: number): string {
  return new Date(at).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function outboxChangedAt(item: AppState['outbox'][number]): number {
  return item.ackedAt ?? item.lastAttemptAt ?? item.createdAt;
}

function shortEventId(eventId: string): string {
  return `${eventId.slice(0, 8)}…`;
}

type FeedbackTone = 'ok' | 'warn' | 'error';
type BusyAction = 'failover' | 'refresh' | 'reset' | null;

interface ActionFeedback {
  tone: FeedbackTone;
  message: string;
}

export function DiagnosticsView({ controller, state }: Props) {
  const [now, setNow] = useState(() => Date.now());
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);
  const nodes = controller.getNodes();
  const failovers = controller.getFailoverLog();
  const pending = state.outbox.filter((item) => item.status === 'PENDING');
  const acked = state.outbox.filter((item) => item.status === 'ACK');
  const outboxByActivity = state.outbox
    .slice()
    .sort((a, b) => outboxChangedAt(b) - outboxChangedAt(a));
  const lastOutboxActivity = outboxByActivity[0] ?? null;
  const lastConfirmed =
    outboxByActivity.find((item) => item.status === 'ACK') ?? null;
  const lastPending =
    outboxByActivity.find((item) => item.status === 'PENDING') ?? null;
  const lastOutboxError =
    outboxByActivity.find((item) => item.lastError)?.lastError ?? null;
  const lastOutboxChangeAt = lastOutboxActivity
    ? outboxChangedAt(lastOutboxActivity)
    : null;
  const runtime = state.runtime;
  const busyFailover = busyAction === 'failover' || state.pendingAction === 'failover';
  const anyPending = busyAction !== null || state.pendingAction !== null;
  const activeNode = nodes.find((node) => node.active);
  const pingAge = runtime.lastPingAt > 0 ? Math.max(0, now - runtime.lastPingAt) : null;
  const healthCheckAge =
    runtime.lastHealthCheckAt > 0
      ? Math.max(0, now - runtime.lastHealthCheckAt)
      : null;
  const refreshAge =
    runtime.lastRefreshAt > 0 ? Math.max(0, now - runtime.lastRefreshAt) : null;
  const peerHealthy =
    runtime.peerMsSinceHeartbeat !== null && runtime.peerMsSinceHeartbeat <= 3000;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);

  async function handleForceFailover(): Promise<void> {
    if (busyAction !== null) return;
    setBusyAction('failover');
    setFeedback(null);
    try {
      const result = await controller.forceFailover();
      if (result.switched) {
        const role =
          result.targetRole === 'active'
            ? 'activo'
            : result.targetRole === 'passive'
              ? 'pasivo'
              : 'desconocido';
        setFeedback({
          tone: result.targetRole === 'active' ? 'ok' : 'warn',
          message: `${result.message} · ${result.toBaseUrl ?? '—'} · rol ${role} · ${formatClock(result.at)}`,
        });
      } else {
        setFeedback({ tone: 'error', message: result.message });
      }
    } catch (error) {
      setFeedback({
        tone: 'error',
        message: `No se pudo forzar el failover: ${
          error instanceof Error ? error.message : String(error)
        }`,
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRefresh(): Promise<void> {
    if (busyAction !== null) return;
    setBusyAction('refresh');
    setFeedback(null);
    try {
      const result = await controller.refreshAll();
      setFeedback({
        tone: result.online === result.total ? 'ok' : 'warn',
        message: `Actualizado a las ${formatClock(result.at)} · ${result.online}/${result.total} nodos en línea`,
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        message: `No se pudo refrescar: ${
          error instanceof Error ? error.message : String(error)
        }`,
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleResetClient(): Promise<void> {
    if (busyAction !== null) return;
    setBusyAction('reset');
    setFeedback(null);
    try {
      const result = await controller.resetClient();
      setFeedback({
        tone: 'ok',
        message: result.sessionPreserved
          ? `Cliente reiniciado a las ${formatClock(result.at)} · sesión y puntajes conservados`
          : `Cliente reiniciado a las ${formatClock(result.at)} · sin sesión activa`,
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        message: `No se pudo reiniciar el cliente: ${
          error instanceof Error ? error.message : String(error)
        }`,
      });
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="diagnostics">
      <section className="card">
        <h3>Clúster activo-pasivo</h3>
        <p className="muted">
          Actualización automática cada {(runtime.healthCheckIntervalMs / 1000).toFixed(1)} s;
          failover tras {runtime.healthFailureThreshold} fallos consecutivos de salud.
        </p>
        <dl className="kv">
          <dt>Nodo conectado</dt>
          <dd>{runtime.nodeId || '—'}</dd>
          <dt>Endpoint activo</dt>
          <dd className="mono">{activeNode?.baseUrl ?? '—'}</dd>
          <dt>Rol</dt>
          <dd>{runtime.role}</dd>
          <dt>Término</dt>
          <dd>{runtime.term}</dd>
          <dt>Última secuencia</dt>
          <dd>{runtime.lastSeq}</dd>
          <dt>Online</dt>
          <dd>{runtime.online ? 'sí' : 'no'}</dd>
          <dt>Salud</dt>
          <dd>
            <span
              className={
                runtime.online
                  ? 'badge ok'
                  : runtime.healthFailures > 0
                    ? 'badge warn'
                    : 'badge'
              }
            >
              {runtime.online
                ? 'OK'
                : runtime.healthFailures > 0
                  ? `degradada ${runtime.healthFailures}/${runtime.healthFailureThreshold}`
                  : 'esperando'}
            </span>
          </dd>
          <dt>WebSocket</dt>
          <dd>{state.wsConnected ? 'conectado' : 'desconectado'}</dd>
          <dt>Último ping OK</dt>
          <dd>
            {runtime.lastPingAt > 0
              ? `${new Date(runtime.lastPingAt).toLocaleTimeString()} (${formatAge(pingAge)})`
              : 'esperando…'}
          </dd>
          <dt>Último health-check</dt>
          <dd>
            {runtime.lastHealthCheckAt > 0
              ? `${new Date(runtime.lastHealthCheckAt).toLocaleTimeString()} (${formatAge(healthCheckAge)})`
              : 'esperando…'}
          </dd>
          <dt>Último error de salud</dt>
          <dd className="mono diagnostics-health-error">
            {runtime.lastHealthError ?? '—'}
          </dd>
          <dt>Journal</dt>
          <dd>{runtime.journalMode ?? '—'}</dd>
          <dt>Uptime</dt>
          <dd>{formatUptime(runtime.uptimeMs)}</dd>
          <dt>Eventos</dt>
          <dd>{runtime.events ?? '—'}</dd>
          <dt>Failovers</dt>
          <dd>{runtime.failovers}</dd>
        </dl>
        <div className="row wrap">
          <button
            className="secondary"
            disabled={anyPending || busyFailover}
            onClick={() => void handleForceFailover()}
          >
            {busyFailover ? 'Conmutando…' : 'Forzar failover'}
          </button>
          <button
            className="secondary"
            disabled={anyPending}
            onClick={() => void handleRefresh()}
          >
            {busyAction === 'refresh' ? 'Actualizando…' : 'Refrescar'}
          </button>
          <button
            className="danger"
            disabled={anyPending}
            onClick={() => void handleResetClient()}
          >
            {busyAction === 'reset' ? 'Reiniciando…' : 'Reiniciar cliente'}
          </button>
        </div>
        {feedback && (
          <p className={`diagnostics-feedback ${feedback.tone}`} role="status">
            {feedback.message}
          </p>
        )}
        <p className="muted diagnostics-refresh-time">
          {runtime.lastRefreshAt > 0
            ? `Actualizado a las ${formatClock(runtime.lastRefreshAt)} (${formatAge(refreshAge)})`
            : 'Sin refresco manual todavía'}
        </p>
      </section>

      <section className="card">
        <h3>Peer / keep-alive</h3>
        {runtime.peerId ? (
          <dl className="kv">
            <dt>Peer</dt>
            <dd>{runtime.peerId}</dd>
            <dt>URL P2P</dt>
            <dd className="mono">{runtime.peerUrl ?? '—'}</dd>
            <dt>Rol peer</dt>
            <dd>{runtime.peerRole ?? '—'}</dd>
            <dt>Término peer</dt>
            <dd>{runtime.peerTerm ?? '—'}</dd>
            <dt>Última secuencia peer</dt>
            <dd>{runtime.peerLastSeq ?? '—'}</dd>
            <dt>Latido</dt>
            <dd>{formatAge(runtime.peerMsSinceHeartbeat)}</dd>
            <dt>Estado peer</dt>
            <dd>
              <span className={peerHealthy ? 'badge ok' : 'badge warn'}>
                {peerHealthy ? 'latido reciente' : 'sin latido reciente'}
              </span>
            </dd>
          </dl>
        ) : (
          <p className="muted">Sin datos del peer todavía.</p>
        )}
      </section>

      <section className="card">
        <h3>Nodos</h3>
        <table className="table">
          <thead>
            <tr>
              <th>Nodo</th>
              <th>Endpoint</th>
              <th>Salud</th>
              <th>Rol</th>
              <th>Término</th>
              <th>Seq</th>
            </tr>
          </thead>
          <tbody>
            {runtime.nodes.map((node) => (
              <tr
                key={node.id}
                className={node.index === runtime.activeNodeIndex ? 'me' : ''}
              >
                <td>
                  {node.id}
                  {node.index === runtime.activeNodeIndex ? ' (cliente)' : ''}
                </td>
                <td className="mono">{node.baseUrl}</td>
                <td>
                  <span
                    className={node.online ? 'badge ok' : 'badge danger'}
                    title={node.error ?? undefined}
                  >
                    {node.online ? 'en línea' : 'sin respuesta'}
                  </span>
                </td>
                <td>{node.role}</td>
                <td>{node.term ?? '—'}</td>
                <td>{node.lastSeq ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card wide">
        <div className="row between">
          <h3>
            Outbox IndexedDB{' '}
            <span className="muted">
              ({pending.length} PENDING · {acked.length} ACK)
            </span>
          </h3>
          <span
            className={
              pending.length > 0
                ? 'badge warn'
                : acked.length > 0
                  ? 'badge ok'
                  : 'badge'
            }
          >
            {pending.length > 0
              ? 'reintento pendiente'
              : acked.length > 0
                ? 'cola al día'
                : 'sin actividad'}
          </span>
        </div>
        <dl className="kv">
          <dt>Nodo destino actual</dt>
          <dd className="mono">
            {activeNode ? `${activeNode.id} · ${activeNode.baseUrl}` : '—'}
          </dd>
          <dt>Último cambio</dt>
          <dd>
            {lastOutboxChangeAt !== null
              ? `${formatClock(lastOutboxChangeAt)} (${formatAge(
                  Math.max(0, now - lastOutboxChangeAt),
                )})`
              : '—'}
          </dd>
          <dt>Último confirmado</dt>
          <dd className="mono">
            {lastConfirmed
              ? `${shortEventId(lastConfirmed.eventId)} · Q${
                  lastConfirmed.questionIndex + 1
                } · ${formatClock(outboxChangedAt(lastConfirmed))}`
              : '—'}
          </dd>
          <dt>Último pendiente/reintento</dt>
          <dd className="mono">
            {lastPending
              ? `${shortEventId(lastPending.eventId)} · Q${
                  lastPending.questionIndex + 1
                } · ${lastPending.attempts ?? 0} intento(s) · ${formatClock(
                  outboxChangedAt(lastPending),
                )}`
              : '—'}
          </dd>
          <dt>Último error</dt>
          <dd className="mono diagnostics-health-error">
            {lastOutboxError ?? '—'}
          </dd>
        </dl>
        {state.outbox.length === 0 ? (
          <p className="muted">
            La cola está vacía. Al responder verás aquí el eventId, estado
            PENDING/ACK, reintentos y errores de red; se conservan los últimos
            20 ACK para diagnóstico.
          </p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>eventId</th>
                <th>Pregunta</th>
                <th>Opción</th>
                <th>Estado</th>
                <th>Intentos</th>
                <th>Nodo</th>
                <th>Último cambio</th>
                <th>Error</th>
              </tr>
            </thead>
            <tbody>
              {outboxByActivity.map((item) => (
                <tr key={item.eventId}>
                  <td className="mono">{shortEventId(item.eventId)}</td>
                  <td>{item.questionIndex + 1}</td>
                  <td>{item.optionIndex + 1}</td>
                  <td>
                    <span
                      className={item.status === 'ACK' ? 'badge ok' : 'badge warn'}
                    >
                      {item.status}
                    </span>
                  </td>
                  <td>{item.attempts ?? 0}</td>
                  <td className="mono">{item.lastNodeId ?? '—'}</td>
                  <td>
                    {formatClock(outboxChangedAt(item))}
                    <span className="muted">
                      {' '}
                      ({formatAge(Math.max(0, now - outboxChangedAt(item)))})
                    </span>
                  </td>
                  <td className="mono">{item.lastError ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h3>Historial de failover</h3>
        {failovers.length === 0 ? (
          <p className="muted">Sin failovers registrados.</p>
        ) : (
          <ul className="log-list">
            {failovers
              .slice()
              .reverse()
              .map((entry, index) => (
                <li key={`${entry.at}-${index}`}>
                  <span className="mono">{new Date(entry.at).toLocaleTimeString()}</span>{' '}
                  {entry.from} → {entry.to} · {entry.reason}
                </li>
              ))}
          </ul>
        )}
      </section>

      <section className="card wide">
        <h3>Log del Smart Client</h3>
        <ul className="log-list">
          {state.logs.map((line, index) => (
            <li key={`${line}-${index}`} className="mono">
              {line}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
