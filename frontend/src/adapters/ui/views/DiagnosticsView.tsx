import type { AppState, TriviaAppController } from '../TriviaAppController';

interface Props {
  controller: TriviaAppController;
  state: AppState;
}

export function DiagnosticsView({ controller, state }: Props) {
  const nodes = controller.getNodes();
  const failovers = controller.getFailoverLog();
  const pending = state.outbox.filter((item) => item.status === 'PENDING');
  const acked = state.outbox.filter((item) => item.status === 'ACK');
  const runtime = state.runtime;
  const busyFailover = state.pendingAction === 'failover';

  return (
    <div className="diagnostics">
      <section className="card">
        <h3>Clúster activo-pasivo</h3>
        <dl className="kv">
          <dt>Nodo activo</dt>
          <dd>{runtime.activeNodeId}</dd>
          <dt>Rol</dt>
          <dd>{runtime.role}</dd>
          <dt>Término</dt>
          <dd>{runtime.term}</dd>
          <dt>Última secuencia</dt>
          <dd>{runtime.lastSeq}</dd>
          <dt>Online</dt>
          <dd>{runtime.online ? 'sí' : 'no'}</dd>
          <dt>WebSocket</dt>
          <dd>{state.wsConnected ? 'conectado' : 'desconectado'}</dd>
          <dt>Failovers</dt>
          <dd>{runtime.failovers}</dd>
        </dl>
        <div className="row wrap">
          <button
            className="secondary"
            disabled={busyFailover}
            onClick={() => void controller.forceFailover()}
          >
            {busyFailover ? 'Conmutando…' : 'Forzar failover'}
          </button>
          <button className="secondary" onClick={() => void controller.refreshAll()}>
            Refrescar
          </button>
          <button
            className="danger"
            disabled={busyFailover}
            onClick={() => void controller.resetClient()}
          >
            Reiniciar cliente
          </button>
        </div>
      </section>

      <section className="card">
        <h3>Nodos</h3>
        <table className="table">
          <thead>
            <tr>
              <th>Nodo</th>
              <th>Endpoint</th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>
            {nodes.map((node) => (
              <tr key={node.id} className={node.active ? 'me' : ''}>
                <td>{node.id}</td>
                <td className="mono">{node.baseUrl}</td>
                <td>{node.active ? 'activo (cliente)' : 'disponible'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card wide">
        <h3>
          Outbox IndexedDB{' '}
          <span className="muted">
            ({pending.length} PENDING · {acked.length} ACK)
          </span>
        </h3>
        {state.outbox.length === 0 ? (
          <p className="muted">Sin respuestas en cola.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>eventId</th>
                <th>Pregunta</th>
                <th>Opción</th>
                <th>Estado</th>
                <th>Creado</th>
              </tr>
            </thead>
            <tbody>
              {state.outbox
                .slice()
                .sort((a, b) => b.createdAt - a.createdAt)
                .map((item) => (
                  <tr key={item.eventId}>
                    <td className="mono">{item.eventId.slice(0, 8)}…</td>
                    <td>{item.questionIndex + 1}</td>
                    <td>{item.optionIndex + 1}</td>
                    <td>
                      <span className={item.status === 'ACK' ? 'badge ok' : 'badge warn'}>
                        {item.status}
                      </span>
                    </td>
                    <td>{new Date(item.createdAt).toLocaleTimeString()}</td>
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
